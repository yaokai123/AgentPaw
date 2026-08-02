#!/usr/bin/env tsx
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { spawnSync } from 'node:child_process';
import { estimatePromptTokenBreakdown } from '../src/core/token-estimator';
import { selectToolSchemas } from '../src/core/tool-schema-selector';
import { queryTaskDecisionCandidates } from '../src/utils/task-decision-retrieval';
import type { Message } from '../src/types';
import type { ToolDefinition } from '../src/types/tool';
// This is an ESM benchmark helper used by the existing SWE-bench runtime.
// @ts-ignore
import { assertSwebenchRunFingerprint, captureSwebenchRunFingerprint } from './swebench-run-provenance.mjs';

type CaseResult = { id: string; status: 'pass' | 'fail'; detail: string; durationMs?: number };

const root = process.cwd();
const benchmarkStartedAt = new Date().toISOString();
const runId = valueAfter('--run-id') || `resume-metrics-${new Date().toISOString().replace(/[:.]/g, '-')}`;
const outRoot = path.resolve(valueAfter('--out') || path.join(root, 'data', 'resume-metrics'));
const outDir = path.join(outRoot, runId);

const toolCategories = [
  'file_read_search',
  'file_mutation',
  'shell_execution',
  'evidence_inspection',
  'delivery',
  'skill_runtime',
  'subagent_orchestration',
];
const workflowModes = [
  'agent_session_multi_turn',
  'restricted_sequential_checkpoint',
  'restricted_dag_human_approval',
];

const promptTasks = [
  'Inspect the authentication implementation and locate the token validation path.',
  'Fix the TypeScript build failure and run the focused tests.',
  'Refactor the dashboard route without changing its API contract.',
  'Read the release report and explain the failed verifier.',
  'Search the repository for unsafe URL token handling.',
  'Create a bounded implementation patch for the issue tracker.',
  'Run the compiler and validate the changed module.',
  'Send the generated validation report as a file.',
  'Inspect the tool evidence ledger for the failed run.',
  'Delegate a read-only code review to a subagent and check its status.',
  'Start a Codex engineer task for the named file.',
  'Check the engineer task status without modifying the workspace.',
  'Cancel the stalled background task.',
  'Inspect the retry queue and requeue one dead-letter task.',
  'Run the reviewer evaluation and return the scorecard.',
  'Locate the source of a database migration error.',
  'Read the configuration file and summarize the provider settings.',
  'Modify one validation rule and run its regression test.',
  'Create a report and deliver the artifact to the operator.',
  'Inspect recent logs and diagnose the timeout.',
  'Search for all uses of ExecutionRun checkpoint.',
  'Review the repository architecture without calling mutation tools.',
  'Compile the project, inspect failures, and propose a minimal fix.',
  'Use the active skill to implement the bounded coding task.',
  'Resume the existing subagent and ask for its final evidence.',
  'Check whether the requested file exists and read its relevant section.',
  'Verify the restricted DAG approval behavior.',
  'Find the authorization denial evidence and link its ledger reference.',
  'Write a small documentation correction and validate the docs gate.',
  'Explain the current runtime status in plain language.',
];

const recoveryProbes = [
  probe('context_fallback_resume', 'tests/context-compressor.test.ts', 'compactWithFallback'),
  probe('current_turn_anchor_preserved', 'tests/context-compressor.test.ts', '巨大 tool result'),
  probe('workflow_checkpoint_resume', 'tests/restricted-workflow-executor.test.ts', 'checkpoints after a completed idempotent tool'),
  probe('workflow_unsafe_tool_blocked', 'tests/restricted-workflow-executor.test.ts', 'rejects tools that were not explicitly marked'),
  probe('dag_dependency_recovery', 'tests/restricted-dag-executor.test.ts', 'topologically executes declared dependencies'),
  probe('dag_approval_resume', 'tests/restricted-dag-executor.test.ts', 'pauses at human approval'),
  probe('engineer_session_resume', 'tests/engineer-task-runner.test.ts', 'can resume the same session'),
  probe('expired_owner_failover', 'tests/task-store.test.ts', 'expire for failover'),
  probe('queue_owner_lease_recovery', 'tests/task-store.test.ts', 'recovers running work after its owner lease expires'),
  probe('concurrent_run_update_recovery', 'tests/execution-run-store-concurrency.test.ts', 'serializes concurrent updates'),
];

async function main(): Promise<void> {
  fs.mkdirSync(outDir, { recursive: true });
  const inventory = runInventory();
  const prompt = runPromptBenchmark();
  const decisionRetrieval = runDecisionBenchmark();
  const recovery = runRecoveryBenchmark();
  const workspaceFingerprint = runWorkspaceFingerprintBenchmark();
  const failures = [
    ...inventory.checks,
    ...decisionRetrieval.results,
    ...recovery.results,
    ...workspaceFingerprint.results,
  ].filter(item => item.status === 'fail');

  const scorecard = {
    schemaVersion: 1,
    suite: 'resume-metrics',
    runId,
    status: failures.length === 0 ? 'pass' : 'fail',
    startedAt: benchmarkStartedAt,
    completedAt: new Date().toISOString(),
    methodology: {
      promptMetric: 'estimated_prompt_tokens_with_tool_schemas',
      promptCases: 'fixed_requirement_driven',
      decisionCases: 'synthetic_requirement_driven',
      recoveryCases: 'existing_regression_tests',
      workspaceMetric: 'fingerprint_change_classification',
      productionTraffic: false,
    },
    inventory,
    prompt,
    decisionRetrieval: summarize(decisionRetrieval.results),
    recovery: summarize(recovery.results),
    workspaceFingerprint: {
      ...summarize(workspaceFingerprint.results),
      accuracy: ratio(workspaceFingerprint.results.filter(item => item.status === 'pass').length, workspaceFingerprint.results.length),
      scope: 'exact byte changes in declared fingerprint inputs',
    },
    claimBoundaries: [
      'Prompt values are repository estimator outputs, not provider-billed tokens.',
      'Decision cases are synthetic and do not prove automatic task-memory value.',
      'Recovery pass rate applies only to the ten named probes.',
      'Workspace accuracy applies only to controlled fingerprint fixtures.',
    ],
  };
  fs.writeFileSync(path.join(outDir, 'scorecard.json'), `${JSON.stringify(scorecard, null, 2)}\n`, 'utf8');
  fs.writeFileSync(path.join(outDir, 'report.md'), report(scorecard, decisionRetrieval.results, recovery.results, workspaceFingerprint.results), 'utf8');
  console.log(
    `resume_metrics: status=${scorecard.status} run_id=${runId}`
    + ` prompt_cases=${prompt.cases} prompt_reduction=${prompt.reductionPercent}%`
    + ` decisions=${scorecard.decisionRetrieval.passed}/${scorecard.decisionRetrieval.cases}`
    + ` recovery=${scorecard.recovery.passed}/${scorecard.recovery.cases}`
    + ` workspace=${scorecard.workspaceFingerprint.passed}/${scorecard.workspaceFingerprint.cases}`
    + ` scorecard=${path.relative(root, path.join(outDir, 'scorecard.json'))}`,
  );
  if (scorecard.status !== 'pass') process.exitCode = 1;
}

function runInventory() {
  const checks: CaseResult[] = [];
  const providerAdapters = ['src/providers/openai-provider.ts', 'src/providers/anthropic-provider.ts'];
  for (const file of providerAdapters) checks.push(fileCheck(`provider:${path.basename(file)}`, file));
  const workflowFiles = [
    'src/core/agent-session.ts',
    'src/workflow/restricted-workflow-executor.ts',
    'src/workflow/restricted-dag-executor.ts',
  ];
  for (const file of workflowFiles) checks.push(fileCheck(`workflow:${path.basename(file)}`, file));
  return {
    providerAdapters: providerAdapters.map(file => path.basename(file, '.ts')),
    toolCategories,
    workflowModes,
    checks,
  };
}

function runPromptBenchmark() {
  const tools = benchmarkTools();
  const results = promptTasks.map((task, index) => {
    const messages: Message[] = [
      { role: 'system', content: 'You are a repository coding agent. Preserve evidence and obey tool boundaries.' },
      { role: 'user', content: task },
    ];
    const baseline = estimatePromptTokenBreakdown(messages, tools).totalEstimated;
    const selection = selectToolSchemas(tools, messages, { surface: 'pet' });
    const candidate = estimatePromptTokenBreakdown(messages, selection.tools).totalEstimated;
    return {
      id: `prompt-${String(index + 1).padStart(2, '0')}`,
      baseline,
      candidate,
      saved: baseline - candidate,
      selectedTools: selection.tools.length,
      mode: selection.mode,
      reason: selection.reason,
    };
  });
  const baselineValues = results.map(item => item.baseline);
  const candidateValues = results.map(item => item.candidate);
  const baselineMean = mean(baselineValues);
  const candidateMean = mean(candidateValues);
  return {
    cases: results.length,
    baselineMean,
    candidateMean,
    baselineMedian: percentile(baselineValues, 50),
    candidateMedian: percentile(candidateValues, 50),
    baselineP95: percentile(baselineValues, 95),
    candidateP95: percentile(candidateValues, 95),
    reductionPercent: percent(baselineMean - candidateMean, baselineMean),
    negativeSavingsCases: results.filter(item => item.saved < 0).length,
    unchangedCases: results.filter(item => item.saved === 0).length,
    metric: 'estimated_prompt_tokens_with_tool_schemas',
    results,
  };
}

function runDecisionBenchmark() {
  const results: CaseResult[] = Array.from({ length: 12 }, (_, index) => {
    const n = index + 1;
    const issueId = `issue-decision-${n}`;
    const activityId = `decision-activity-${n}`;
    const keyword = `deployment-${n}`;
    const secret = `raw-secret-${n}`;
    const result = queryTaskDecisionCandidates({
      issues: [{
        id: issueId,
        title: `Verified ${keyword} decision`,
        description: `Review the ${keyword} handoff and open risk.`,
        typeId: 'tracking',
        status: 'open',
        stageStates: [],
        createdAt: '2026-07-26T00:00:00.000Z',
        updatedAt: '2026-07-26T00:00:00.000Z',
      }],
      activity: [{
        id: activityId,
        issueId,
        timestamp: '2026-07-26T00:05:00.000Z',
        type: 'task_handoff_observation',
        actorKind: 'human',
        actorId: 'reviewer-cat',
        message: `Verified ${keyword} decision was unavailable to the next owner.`,
        metadata: { confirmed: true, evidenceRef: `ledger:${keyword}`, rawPayload: secret },
      }],
    }, `verified ${keyword} decision handoff`);
    const reference = `issue:${issueId}#activity:${activityId}`;
    const output = JSON.stringify(result);
    const ok = result.candidates.some(item => item.reference === reference && item.confirmed)
      && !output.includes(secret)
      && !output.includes('rawPayload');
    return { id: `decision-${String(n).padStart(2, '0')}`, status: ok ? 'pass' : 'fail', detail: ok ? reference : 'expected confirmed reference missing or raw metadata leaked' };
  });
  return { results };
}

function runRecoveryBenchmark() {
  return { results: recoveryProbes.map(item => item()) };
}

function runWorkspaceFingerprintBenchmark() {
  const results: CaseResult[] = [];
  for (let index = 0; index < 10; index += 1) {
    const fixtureRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'xiaoba-resume-fingerprint-'));
    const inputs = ['runtime.ts', 'policy.json', 'package-lock.json'];
    try {
      for (const input of inputs) fs.writeFileSync(path.join(fixtureRoot, input), `${input}:stable\n`, 'utf8');
      const expected = captureSwebenchRunFingerprint(fixtureRoot, inputs);
      const shouldDrift = index >= 5;
      if (shouldDrift) fs.appendFileSync(path.join(fixtureRoot, inputs[index % inputs.length]), `change:${index}\n`, 'utf8');
      let detected = false;
      try {
        assertSwebenchRunFingerprint(fixtureRoot, expected, inputs);
      } catch (error: any) {
        detected = error?.code === 'SWEBENCH_RUNTIME_CHANGED';
      }
      const ok = shouldDrift ? detected : !detected;
      results.push({
        id: `workspace-${shouldDrift ? 'drift' : 'stable'}-${index + 1}`,
        status: ok ? 'pass' : 'fail',
        detail: `expected=${shouldDrift ? 'drift' : 'stable'} detected=${detected ? 'drift' : 'stable'}`,
      });
    } finally {
      fs.rmSync(fixtureRoot, { recursive: true, force: true });
    }
  }
  return { results };
}

function probe(id: string, file: string, testName: string): () => CaseResult {
  return () => {
    const started = Date.now();
    const result = spawnSync(process.execPath, [
      '--import', 'tsx',
      '--test',
      '--test-name-pattern', testName,
      file,
    ], { cwd: root, encoding: 'utf8', timeout: 60_000 });
    const output = `${result.stdout || ''}\n${result.stderr || ''}`;
    const passMatch = output.match(/(?:ℹ|#)\s*pass\s+(\d+)/i);
    const passedTests = Number(passMatch?.[1] || 0);
    const executedTestMarkers = output
      .split(/\r?\n/)
      .filter(line => /^\s*[✔✓]\s+/.test(line) && !/\.test\.[cm]?[jt]s\b/i.test(line))
      .length;
    const ok = result.status === 0 && passedTests > 0 && executedTestMarkers > 0;
    const tail = output.trim().split(/\r?\n/).slice(-6).join(' | ');
    return {
      id,
      status: ok ? 'pass' : 'fail',
      detail: ok
        ? `verified existing regression; passed_tests=${passedTests}; executed_test_markers=${executedTestMarkers}`
        : `exit=${result.status} passed_tests=${passedTests} executed_test_markers=${executedTestMarkers} ${tail}`,
      durationMs: Date.now() - started,
    };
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

function fileCheck(id: string, relativePath: string): CaseResult {
  const ok = fs.existsSync(path.join(root, relativePath));
  return { id, status: ok ? 'pass' : 'fail', detail: relativePath };
}

function summarize(results: CaseResult[]) {
  const passed = results.filter(item => item.status === 'pass').length;
  return { cases: results.length, passed, failed: results.length - passed, results };
}

function report(scorecard: any, decisions: CaseResult[], recovery: CaseResult[], workspace: CaseResult[]): string {
  return [
    '# Resume Metrics Benchmark',
    '',
    `- Run: ${scorecard.runId}`,
    `- Status: ${scorecard.status}`,
    `- Production traffic: ${scorecard.methodology.productionTraffic}`,
    '',
    '## Capability Inventory',
    '',
    `- Provider adapters: ${scorecard.inventory.providerAdapters.length} (${scorecard.inventory.providerAdapters.join(', ')})`,
    `- Tool categories: ${scorecard.inventory.toolCategories.length}`,
    `- Workflow modes: ${scorecard.inventory.workflowModes.length}`,
    '',
    '## Prompt A/B',
    '',
    `- Metric: ${scorecard.prompt.metric}`,
    `- Cases: ${scorecard.prompt.cases}`,
    `- Baseline mean: ${scorecard.prompt.baselineMean}`,
    `- Candidate mean: ${scorecard.prompt.candidateMean}`,
    `- Mean reduction: ${scorecard.prompt.reductionPercent}%`,
    `- Negative-savings cases: ${scorecard.prompt.negativeSavingsCases}`,
    '',
    '## Decision Retrieval',
    '',
    `- Synthetic requirement-driven cases: ${scorecard.decisionRetrieval.passed}/${scorecard.decisionRetrieval.cases}`,
    ...decisions.map(item => `- ${item.status.toUpperCase()} ${item.id}: ${item.detail}`),
    '',
    '## Recovery',
    '',
    `- Existing regression probes: ${scorecard.recovery.passed}/${scorecard.recovery.cases}`,
    ...recovery.map(item => `- ${item.status.toUpperCase()} ${item.id}: ${item.detail}`),
    '',
    '## Workspace Fingerprint',
    '',
    `- Controlled cases: ${scorecard.workspaceFingerprint.passed}/${scorecard.workspaceFingerprint.cases}`,
    `- Accuracy: ${scorecard.workspaceFingerprint.accuracy}%`,
    ...workspace.map(item => `- ${item.status.toUpperCase()} ${item.id}: ${item.detail}`),
    '',
    '## Claim Boundaries',
    '',
    ...scorecard.claimBoundaries.map((item: string) => `- ${item}`),
    '',
  ].join('\n');
}

function mean(values: number[]): number {
  return round(values.reduce((sum, value) => sum + value, 0) / Math.max(1, values.length));
}

function percentile(values: number[], target: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil((target / 100) * sorted.length) - 1));
  return sorted[index] || 0;
}

function percent(delta: number, baseline: number): number {
  return round((delta / Math.max(1, baseline)) * 100);
}

function ratio(passed: number, total: number): number {
  return round((passed / Math.max(1, total)) * 100);
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}

function valueAfter(flag: string): string | undefined {
  const index = process.argv.indexOf(flag);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

main().catch(error => {
  console.error(`resume_metrics: status=fail error=${error?.stack || error}`);
  process.exitCode = 1;
});
