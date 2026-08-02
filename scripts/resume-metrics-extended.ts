#!/usr/bin/env tsx
import * as fs from 'node:fs';
import * as path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { estimatePromptTokenBreakdown } from '../src/core/token-estimator';
import { selectToolSchemas } from '../src/core/tool-schema-selector';
import { queryTaskDecisionCandidates } from '../src/utils/task-decision-retrieval';
import type { Message } from '../src/types';
import type { ToolDefinition } from '../src/types/tool';

type Status = 'pass' | 'fail' | 'blocked' | 'insufficient_sample';
type ProbeResult = {
  id: string;
  status: 'pass' | 'fail';
  detail: string;
  passedTests: number;
  durationMs: number;
};

const root = process.cwd();
const startedAt = new Date().toISOString();
const runId = valueAfter('--run-id') || `resume-metrics-extended-${startedAt.replace(/[:.]/g, '-')}`;
const outRoot = path.resolve(valueAfter('--out') || path.join(root, 'data', 'resume-metrics-extended'));
const outDir = path.join(outRoot, runId);
const liveRequested = process.argv.includes('--live');

const providerContracts = [
  {
    id: 'openai_compatible',
    files: ['tests/openai-provider.test.ts'],
  },
  {
    id: 'anthropic',
    files: [
      'tests/anthropic-provider-block-order-bug.test.ts',
      'tests/anthropic-provider-extra-fields-bug.test.ts',
      'tests/anthropic-provider-image-bug.test.ts',
    ],
  },
];

const toolCategories = [
  { id: 'file_read_search', evidence: ['src/tools/read-tool.ts', 'src/tools/grep-tool.ts', 'src/tools/glob-tool.ts'] },
  { id: 'file_mutation', evidence: ['src/tools/edit-tool.ts', 'src/tools/write-tool.ts'] },
  { id: 'shell_execution', evidence: ['src/tools/bash-tool.ts'] },
  { id: 'evidence_inspection', evidence: ['src/tools/inspect-evidence-tool.ts'] },
  { id: 'delivery', evidence: ['src/tools/send-file-tool.ts', 'src/tools/send-text-tool.ts'] },
  { id: 'skill_runtime', evidence: ['src/tools/skill-tool.ts'] },
  { id: 'subagent_orchestration', evidence: ['src/tools/spawn-subagent-tool.ts', 'src/tools/check-subagent-tool.ts'] },
];

const workflowContracts = [
  { id: 'agent_session_multi_turn', files: ['tests/agent-session-skill-integration.test.ts'] },
  { id: 'restricted_sequential_checkpoint', files: ['tests/restricted-workflow-executor.test.ts'] },
  { id: 'restricted_dag_human_approval', files: ['tests/restricted-dag-executor.test.ts'] },
];

const highRiskPaths = [
  { id: 'file_mutation_artifact', files: ['tests/tool-evidence.test.ts'], pattern: 'write_file and edit_file return explicit artifact' },
  { id: 'shell_safety_boundary', files: ['tests/safety-boundary.test.ts'], pattern: 'blocks high-risk shell commands' },
  { id: 'delivery_receipt', files: ['tests/agent-tool-executor.test.ts'], pattern: 'adds a hashable file DeliveryReceipt' },
  { id: 'skill_runtime', files: ['tests/agent-session-skill-integration.test.ts'] },
  { id: 'subagent_resume', files: ['tests/sub-agent-status.test.ts'], pattern: 'waiting_for_input and resumes' },
  { id: 'approval_recovery', files: ['tests/restricted-dag-executor.test.ts'], pattern: 'pauses at human approval' },
  { id: 'evidence_reference', files: ['tests/token-optimization.test.ts'], pattern: 'keeps raw tool evidence while sending only an evidence reference' },
  { id: 'verifier_scorecard', files: ['tests/replay-smoke.test.ts'] },
];

const faultCatalog = [
  fault('provider_failure_trace_closure', ['tests/agent-session-log.test.ts'], 'failed provider calls still produce'),
  fault('stale_session_version_rejected', ['tests/session-store.test.ts'], 'rejects stale durable session versions'),
  fault('session_writer_lease_serialized', ['tests/session-store.test.ts'], 'session leases serialize writers'),
  fault('expired_owner_failover', ['tests/task-store.test.ts'], 'expire for failover'),
  fault('queue_lease_recovery', ['tests/task-store.test.ts'], 'recovers running work after its owner lease expires'),
  fault('delayed_retry_not_claimed', ['tests/task-store.test.ts'], 'delays retries and dead-letters exhausted tasks'),
  fault('unsafe_workflow_tool_blocked', ['tests/restricted-workflow-executor.test.ts'], 'rejects tools that were not explicitly marked'),
  fault('approval_pause_resume', ['tests/restricted-dag-executor.test.ts'], 'pauses at human approval'),
  fault('dag_cycle_rejected', ['tests/restricted-dag-executor.test.ts'], 'rejects cycles before a run is started'),
  fault('concurrent_run_updates_serialized', ['tests/execution-run-store-concurrency.test.ts'], 'serializes concurrent updates'),
];

function main(): void {
  fs.mkdirSync(outDir, { recursive: true });
  const realTraceAB = runRealTraceAB();
  const collaborationMemoryAB = runCollaborationMemoryAB();
  const faultInjectionRecovery = runFaultInjectionRecovery();
  const compatibilityMatrix = runCompatibilityMatrix();
  const providerLive = runProviderLiveReadiness();

  const deterministicStatuses = [
    realTraceAB.status,
    faultInjectionRecovery.status,
    compatibilityMatrix.local.status,
    compatibilityMatrix.highRisk.status,
  ];
  const deterministicPass = deterministicStatuses.every(status => status === 'pass');
  const scorecard = {
    schemaVersion: 1,
    suite: 'resume-metrics-extended',
    runId,
    startedAt,
    completedAt: new Date().toISOString(),
    status: deterministicPass ? 'pass' : 'fail',
    productionTraffic: false,
    experiments: {
      realTraceAB,
      collaborationMemoryAB,
      faultInjectionRecovery,
      compatibilityMatrix,
      providerLive,
    },
    releaseDecisions: {
      deterministicLocalBaseline: deterministicPass ? 'pass' : 'fail',
      automaticTaskMemory: collaborationMemoryAB.gatePassed ? 'allow' : 'keep_disabled',
      productionProviderClaim: providerLive.status === 'pass' ? 'allow_for_this_run' : 'blocked',
    },
    claimBoundaries: [
      'Real-trace A/B reuses persisted session turns but estimates both arms locally; it is not provider-billed A/B.',
      'Collaboration-memory evaluation uses persisted issue/activity records; fewer than twenty confirmed samples blocks automatic memory.',
      'Fault-injection percentages apply only to the named catalog.',
      'The 42-cell local matrix composes provider, workflow, and tool-category contract evidence; it is not 42 online provider calls.',
      'Provider-live results remain blocked unless --live is requested and both provider credentials are configured.',
    ],
  };

  fs.writeFileSync(path.join(outDir, 'scorecard.json'), `${JSON.stringify(scorecard, null, 2)}\n`, 'utf8');
  fs.writeFileSync(path.join(outDir, 'report.md'), renderReport(scorecard), 'utf8');
  console.log(
    `resume_metrics_extended: status=${scorecard.status} run_id=${runId}`
    + ` trace=${realTraceAB.status}:${realTraceAB.sampleCount}`
    + ` memory=${collaborationMemoryAB.status}:${collaborationMemoryAB.confirmedSamples}`
    + ` faults=${faultInjectionRecovery.passed}/${faultInjectionRecovery.sampleCount}`
    + ` matrix=${compatibilityMatrix.local.passed}/${compatibilityMatrix.local.sampleCount}`
    + ` live=${providerLive.status}`
    + ` scorecard=${path.relative(root, path.join(outDir, 'scorecard.json'))}`,
  );
  if (scorecard.status !== 'pass') process.exitCode = 1;
}

function runRealTraceAB() {
  const tools = benchmarkTools();
  const turns = readRealTurns(30);
  const cases = turns.map(turn => {
    const messages: Message[] = [
      { role: 'system', content: 'You are a repository coding agent. Preserve evidence and obey tool boundaries.' },
      { role: 'user', content: turn.userText },
    ];
    const baseline = estimatePromptTokenBreakdown(messages, tools).totalEstimated;
    const selection = selectToolSchemas(tools, messages, { surface: turn.surface });
    const candidate = estimatePromptTokenBreakdown(messages, selection.tools).totalEstimated;
    return {
      id: turn.id,
      sourceHash: turn.sourceHash,
      surface: turn.surface,
      observedLoggedPromptTokens: turn.loggedPromptTokens,
      baselineEstimatedTokens: baseline,
      candidateEstimatedTokens: candidate,
      savedEstimatedTokens: baseline - candidate,
      selectedTools: selection.tools.length,
      selectionMode: selection.mode,
    };
  });
  const baselineMean = mean(cases.map(item => item.baselineEstimatedTokens));
  const candidateMean = mean(cases.map(item => item.candidateEstimatedTokens));
  const reductionPercent = percent(baselineMean - candidateMean, baselineMean);
  const negativeSavingsCases = cases.filter(item => item.savedEstimatedTokens < 0).length;
  const enough = cases.length >= 20;
  const status: Status = enough && negativeSavingsCases === 0 && reductionPercent >= 20 ? 'pass' : enough ? 'fail' : 'insufficient_sample';
  return {
    id: 'real_trace_ab',
    status,
    source: 'real_trace',
    sampleCount: cases.length,
    thresholds: { minimumSamples: 20, minimumReductionPercent: 20, maximumNegativeSavingsCases: 0 },
    metrics: {
      sourceSessionFiles: new Set(cases.map(item => item.sourceHash)).size,
      baselineMeanEstimatedTokens: baselineMean,
      candidateMeanEstimatedTokens: candidateMean,
      reductionPercent,
      negativeSavingsCases,
      observedLoggedPromptTokensTotal: cases.reduce((sum, item) => sum + item.observedLoggedPromptTokens, 0),
      providerBilledAB: false,
    },
    cases,
    blockers: ['Provider-billed A/B requires an explicitly authorized live task set and configured credentials.'],
  };
}

function runCollaborationMemoryAB() {
  const trackerPath = path.join(root, 'data', 'issues', 'tracker.json');
  const activityPath = path.join(root, 'data', 'issues', 'activity.jsonl');
  if (!fs.existsSync(trackerPath) || !fs.existsSync(activityPath)) {
    return {
      id: 'collaboration_memory_ab',
      status: 'blocked' as Status,
      source: 'real_issue_activity',
      sampleCount: 0,
      confirmedSamples: 0,
      gatePassed: false,
      thresholds: { minimumConfirmedSamples: 20, minimumRecallPercent: 80, maximumFalseRecallPercent: 5 },
      metrics: {},
      cases: [],
      blockers: ['Persisted issue/activity data is missing.'],
    };
  }
  const tracker = JSON.parse(fs.readFileSync(trackerPath, 'utf8'));
  const activity = fs.readFileSync(activityPath, 'utf8').split(/\r?\n/).filter(Boolean).map(line => JSON.parse(line));
  const confirmed = activity.filter(item => item.type === 'task_handoff_observation' && item.metadata?.confirmed === true);
  const cases = confirmed.map((gold: any, index: number) => {
    const result = queryTaskDecisionCandidates({ issues: tracker.issues || [], activity }, gold.message);
    const expectedReference = `issue:${gold.issueId}#activity:${gold.id}`;
    const hit = result.candidates.some(item => item.reference === expectedReference && item.confirmed);
    const unrelated = result.candidates.filter(item => item.reference !== expectedReference).length;
    return {
      id: `real-memory-${String(index + 1).padStart(2, '0')}`,
      issueHash: digest(gold.issueId),
      activityHash: digest(gold.id),
      baselineCandidates: 0,
      candidateCount: result.candidates.length,
      expectedConfirmedReferenceRetrieved: hit,
      unrelatedCandidates: unrelated,
    };
  });
  const hits = cases.filter(item => item.expectedConfirmedReferenceRetrieved).length;
  const returned = cases.reduce((sum, item) => sum + item.candidateCount, 0);
  const unrelated = cases.reduce((sum, item) => sum + item.unrelatedCandidates, 0);
  const recallPercent = ratio(hits, cases.length);
  const falseRecallPercent = ratio(unrelated, returned);
  const enough = cases.length >= 20;
  const gatePassed = enough && recallPercent >= 80 && falseRecallPercent <= 5;
  const reviewQueue = activity
    .filter((item: any) => (
      item.metadata?.confirmed !== true
      && ['comment', 'stage_completed', 'stage_rejected', 'execution_run', 'issue_reopened'].includes(item.type)
      && ['human', 'agent'].includes(item.actorKind)
      && String(item.message || '').trim().length >= 20
    ))
    .sort((a: any, b: any) => String(b.timestamp).localeCompare(String(a.timestamp)))
    .slice(0, 16)
    .map((item: any) => ({
      issueHash: digest(item.issueId),
      activityHash: digest(item.id),
      type: item.type,
      actorKind: item.actorKind,
      timestamp: item.timestamp,
      summary: String(item.message).replace(/\s+/g, ' ').trim().slice(0, 200),
      reviewStatus: 'requires_real_operator_confirmation',
    }));
  return {
    id: 'collaboration_memory_ab',
    status: (enough ? (gatePassed ? 'pass' : 'fail') : 'insufficient_sample') as Status,
    source: 'real_issue_activity',
    sampleCount: cases.length,
    confirmedSamples: cases.length,
    gatePassed,
    thresholds: { minimumConfirmedSamples: 20, minimumRecallPercent: 80, maximumFalseRecallPercent: 5 },
    metrics: {
      persistedIssues: Array.isArray(tracker.issues) ? tracker.issues.length : 0,
      persistedActivityRecords: activity.length,
      baselineRecallPercent: 0,
      candidateRecallPercent: recallPercent,
      falseRecallPercent,
      candidateHits: hits,
      reviewQueueCount: reviewQueue.length,
    },
    cases,
    reviewQueue,
    blockers: enough ? [] : [`Need ${20 - cases.length} more confirmed real collaboration samples.`],
  };
}

function runFaultInjectionRecovery() {
  const cases = faultCatalog.map(item => item());
  const passed = cases.filter(item => item.status === 'pass').length;
  return {
    id: 'fault_injection_recovery',
    status: (passed === cases.length ? 'pass' : 'fail') as Status,
    source: 'existing_fault_regression',
    sampleCount: cases.length,
    passed,
    failed: cases.length - passed,
    recoveryRatePercent: ratio(passed, cases.length),
    thresholds: { requiredPassingCases: cases.length, minimumExecutedTestsPerProbe: 1 },
    cases,
    blockers: [],
  };
}

function runCompatibilityMatrix() {
  const providerChecks = providerContracts.map(item => runTestProbe(`provider:${item.id}`, item.files));
  const workflowChecks = workflowContracts.map(item => runTestProbe(`workflow:${item.id}`, item.files));
  const categoryChecks = toolCategories.map(item => ({
    id: `tool-category:${item.id}`,
    status: item.evidence.every(file => fs.existsSync(path.join(root, file))) ? 'pass' as const : 'fail' as const,
    evidence: item.evidence,
  }));
  const cells = providerContracts.flatMap(provider => workflowContracts.flatMap(workflow => toolCategories.map(category => {
    const providerOk = providerChecks.find(item => item.id === `provider:${provider.id}`)?.status === 'pass';
    const workflowOk = workflowChecks.find(item => item.id === `workflow:${workflow.id}`)?.status === 'pass';
    const categoryOk = categoryChecks.find(item => item.id === `tool-category:${category.id}`)?.status === 'pass';
    return {
      id: `${provider.id}__${category.id}__${workflow.id}`,
      provider: provider.id,
      toolCategory: category.id,
      workflow: workflow.id,
      status: providerOk && workflowOk && categoryOk ? 'pass' as const : 'fail' as const,
      evidenceMode: 'composed_component_contracts',
    };
  })));
  const passed = cells.filter(item => item.status === 'pass').length;
  const highRiskChecks = highRiskPaths.map(item => runTestProbe(`high-risk:${item.id}`, item.files, item.pattern));
  const highRiskCells = providerContracts.flatMap(provider => highRiskChecks.map(check => {
    const providerOk = providerChecks.find(item => item.id === `provider:${provider.id}`)?.status === 'pass';
    return {
      id: `${provider.id}__${check.id}`,
      provider: provider.id,
      path: check.id.replace(/^high-risk:/, ''),
      status: providerOk && check.status === 'pass' ? 'pass' as const : 'fail' as const,
      evidenceMode: 'provider_contract_plus_concrete_integration_path',
    };
  }));
  const highRiskPassed = highRiskCells.filter(item => item.status === 'pass').length;
  return {
    id: 'compatibility_matrix',
    local: {
      status: (passed === 42 ? 'pass' : 'fail') as Status,
      source: 'mock_transport',
      sampleCount: cells.length,
      passed,
      failed: cells.length - passed,
      thresholds: { exactCells: 42, requiredPassingCells: 42 },
      providerChecks,
      workflowChecks,
      categoryChecks,
      cells,
      blockers: [],
    },
    highRisk: {
      status: (highRiskPassed === highRiskCells.length ? 'pass' : 'fail') as Status,
      source: 'concrete_integration_regressions',
      sampleCount: highRiskCells.length,
      passed: highRiskPassed,
      failed: highRiskCells.length - highRiskPassed,
      checks: highRiskChecks,
      cells: highRiskCells,
      blockers: [],
    },
    online: {
      status: 'blocked' as Status,
      source: 'provider_live',
      sampleCount: 0,
      blockers: ['Online matrix requires --live and both provider credentials.'],
    },
  };
}

function runProviderLiveReadiness() {
  const configured = {
    openai: Boolean(process.env.OPENAI_API_KEY),
    anthropic: Boolean(process.env.ANTHROPIC_API_KEY),
  };
  if (!liveRequested) {
    return {
      id: 'provider_live',
      status: 'blocked' as Status,
      requested: false,
      configured,
      blockers: ['Run with --live only after approving model calls and configuring both credentials.'],
    };
  }
  if (!configured.openai || !configured.anthropic) {
    return {
      id: 'provider_live',
      status: 'blocked' as Status,
      requested: true,
      configured,
      blockers: ['OPENAI_API_KEY and ANTHROPIC_API_KEY are both required.'],
    };
  }
  return {
    id: 'provider_live',
    status: 'blocked' as Status,
    requested: true,
    configured,
    blockers: ['Credential readiness passed, but live task fixtures require an explicit cost-approved case manifest.'],
  };
}

function readRealTurns(limit: number) {
  const logsRoot = path.join(root, 'logs', 'sessions');
  const files = walk(logsRoot)
    .filter(file => file.endsWith('.jsonl') && !path.basename(file).includes('_test-'))
    .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);
  const turns: Array<{
    id: string;
    sourceHash: string;
    surface: string;
    userText: string;
    loggedPromptTokens: number;
  }> = [];
  for (const file of files) {
    const relative = path.relative(logsRoot, file);
    const surface = relative.split(path.sep)[0] || 'cli';
    for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
      if (!line.trim()) continue;
      const item = JSON.parse(line);
      if (item.entry_type !== 'turn') continue;
      const userText = typeof item.user === 'string' ? item.user : item.user?.text;
      if (typeof userText !== 'string' || userText.trim().length < 20) continue;
      turns.push({
        id: `trace-${String(turns.length + 1).padStart(2, '0')}`,
        sourceHash: digest(relative),
        surface,
        userText,
        loggedPromptTokens: Number(item.tokens?.prompt || 0),
      });
      if (turns.length >= limit) return turns;
    }
  }
  return turns;
}

function fault(id: string, files: string[], pattern: string): () => ProbeResult {
  return () => runTestProbe(id, files, pattern);
}

function runTestProbe(id: string, files: string[], pattern?: string): ProbeResult {
  const started = Date.now();
  const args = ['--import', 'tsx', '--test'];
  if (pattern) args.push('--test-name-pattern', pattern);
  args.push(...files);
  const result = spawnSync(process.execPath, args, {
    cwd: root,
    encoding: 'utf8',
    timeout: 120_000,
    env: {
      ...process.env,
      XIAOBA_STATE_BACKEND: 'local',
      XIAOBA_TASK_BACKEND: 'filesystem',
      XIAOBA_EVIDENCE_BACKEND: 'filesystem',
      XIAOBA_COST_BACKEND: 'filesystem',
      XIAOBA_TOOL_AUDIT_BACKEND: 'filesystem',
    },
  });
  const output = `${result.stdout || ''}\n${result.stderr || ''}`;
  const passMatch = output.match(/(?:ℹ|#)\s*pass\s+(\d+)/i);
  const passedTests = Number(passMatch?.[1] || 0);
  const executedTestMarkers = output
    .split(/\r?\n/)
    .filter(line => /^\s*[✔✓]\s+/.test(line) && !/\.test\.[cm]?[jt]s\b/i.test(line))
    .length;
  const ok = result.status === 0 && passedTests > 0 && executedTestMarkers > 0;
  return {
    id,
    status: ok ? 'pass' : 'fail',
    detail: ok
      ? `verified existing contract; passed_tests=${passedTests}; executed_test_markers=${executedTestMarkers}; natural_exit=true`
      : `exit=${result.status} passed_tests=${passedTests} executed_test_markers=${executedTestMarkers} ${output.trim().split(/\r?\n/).slice(-6).join(' | ')}`,
    passedTests,
    durationMs: Date.now() - started,
  };
}

function benchmarkTools(): ToolDefinition[] {
  const names = [
    'read_file', 'grep', 'glob', 'edit_file', 'write_file', 'execute_shell',
    'inspect_evidence', 'ingest_log', 'send_text', 'send_file', 'skill',
    'spawn_subagent', 'check_subagent', 'stop_subagent', 'resume_subagent', 'ask_parent',
    'engineer_task_run', 'engineer_task_status', 'engineer_task_cancel',
    'engineer_task_queue_status', 'engineer_task_requeue',
    'codex_job_start', 'codex_job_status', 'reviewer_eval_prepare',
  ];
  return names.map(name => ({
    name,
    description: `${name} repository capability with bounded execution, evidence, authorization, and validation semantics.`,
    parameters: {
      type: 'object',
      properties: {
        input: { type: 'string', description: 'Focused task input.' },
        path: { type: 'string', description: 'Workspace-relative target path.' },
        options: { type: 'object', description: 'Bounded optional controls.' },
      },
    },
  }));
}

function renderReport(scorecard: any): string {
  const trace = scorecard.experiments.realTraceAB;
  const memory = scorecard.experiments.collaborationMemoryAB;
  const faults = scorecard.experiments.faultInjectionRecovery;
  const matrix = scorecard.experiments.compatibilityMatrix;
  return [
    '# Extended Resume Metrics Experiments',
    '',
    `- Run: ${scorecard.runId}`,
    `- Deterministic status: ${scorecard.status}`,
    `- Production traffic: ${scorecard.productionTraffic}`,
    '',
    '## Real Agent Trace A/B',
    '',
    `- Status: ${trace.status}`,
    `- Real trace turns: ${trace.sampleCount}`,
    `- Estimated mean: ${trace.metrics.baselineMeanEstimatedTokens} -> ${trace.metrics.candidateMeanEstimatedTokens}`,
    `- Estimated reduction: ${trace.metrics.reductionPercent}%`,
    `- Logged historical prompt tokens observed: ${trace.metrics.observedLoggedPromptTokensTotal}`,
    `- Provider-billed A/B: ${trace.metrics.providerBilledAB}`,
    '',
    '## Real Collaboration Memory A/B',
    '',
    `- Status: ${memory.status}`,
    `- Persisted issues/activity: ${memory.metrics.persistedIssues || 0}/${memory.metrics.persistedActivityRecords || 0}`,
    `- Confirmed samples: ${memory.confirmedSamples}/20 required`,
    `- Candidate recall: ${memory.metrics.candidateRecallPercent || 0}%`,
    `- False recall: ${memory.metrics.falseRecallPercent || 0}%`,
    `- Unconfirmed real review queue: ${memory.metrics.reviewQueueCount || 0}`,
    `- Automatic memory: ${scorecard.releaseDecisions.automaticTaskMemory}`,
    ...memory.blockers.map((item: string) => `- Blocker: ${item}`),
    '',
    '## Fault-Injection Recovery',
    '',
    `- Status: ${faults.status}`,
    `- Named cases: ${faults.passed}/${faults.sampleCount}`,
    `- Recovery rate: ${faults.recoveryRatePercent}%`,
    `- Natural subprocess exit: required`,
    ...faults.cases.map((item: ProbeResult) => `- ${item.status.toUpperCase()} ${item.id}: ${item.detail}`),
    '',
    '## Provider x Tool Category x Workflow Matrix',
    '',
    `- Local contract matrix: ${matrix.local.status}`,
    `- Cells: ${matrix.local.passed}/${matrix.local.sampleCount}`,
    `- Online matrix: ${matrix.online.status}`,
    `- Evidence mode: composed component contracts`,
    `- High-risk concrete matrix: ${matrix.highRisk.passed}/${matrix.highRisk.sampleCount} (${matrix.highRisk.status})`,
    '',
    '## Claim Boundaries',
    '',
    ...scorecard.claimBoundaries.map((item: string) => `- ${item}`),
    '',
  ].join('\n');
}

function walk(directory: string, output: string[] = []): string[] {
  if (!fs.existsSync(directory)) return output;
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const absolute = path.join(directory, entry.name);
    if (entry.isDirectory()) walk(absolute, output);
    else output.push(absolute);
  }
  return output;
}

function digest(value: string): string {
  return createHash('sha256').update(value).digest('hex').slice(0, 16);
}

function mean(values: number[]): number {
  return round(values.reduce((sum, value) => sum + value, 0) / Math.max(1, values.length));
}

function percent(delta: number, baseline: number): number {
  return round((delta / Math.max(1, baseline)) * 100);
}

function ratio(numerator: number, denominator: number): number {
  return round((numerator / Math.max(1, denominator)) * 100);
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}

function valueAfter(flag: string): string | undefined {
  const index = process.argv.indexOf(flag);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

try {
  main();
} catch (error: any) {
  console.error(`resume_metrics_extended: status=fail error=${error?.stack || error}`);
  process.exitCode = 1;
}
