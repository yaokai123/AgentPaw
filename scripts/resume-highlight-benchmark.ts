#!/usr/bin/env tsx
import * as fs from 'node:fs';
import * as path from 'node:path';
import { spawnSync } from 'node:child_process';

type Probe = {
  id: string;
  status: 'pass' | 'fail';
  passedTests: number;
  durationMs: number;
  detail: string;
};

const root = process.cwd();
const startedAt = new Date().toISOString();
const runId = valueAfter('--run-id') || `resume-highlight-${startedAt.replace(/[:.]/g, '-')}`;
const outDir = path.resolve(valueAfter('--out') || path.join(root, 'data', 'resume-highlight', runId));

const faultCases = [
  ['provider_failure_trace_closure', ['tests/agent-session-log.test.ts'], 'failed provider calls still produce'],
  ['stale_session_version_rejected', ['tests/session-store.test.ts'], 'rejects stale durable session versions'],
  ['session_writer_lease_serialized', ['tests/session-store.test.ts'], 'session leases serialize writers'],
  ['expired_owner_failover', ['tests/task-store.test.ts'], 'expire for failover'],
  ['queue_lease_recovery', ['tests/task-store.test.ts'], 'recovers running work after its owner lease expires'],
  ['delayed_retry_not_claimed', ['tests/task-store.test.ts'], 'delays retries and dead-letters exhausted tasks'],
  ['unsafe_workflow_tool_blocked', ['tests/restricted-workflow-executor.test.ts'], 'rejects tools that were not explicitly marked'],
  ['approval_pause_resume', ['tests/restricted-dag-executor.test.ts'], 'pauses at human approval'],
  ['dag_cycle_rejected', ['tests/restricted-dag-executor.test.ts'], 'rejects cycles before a run is started'],
  ['concurrent_run_updates_serialized', ['tests/execution-run-store-concurrency.test.ts'], 'serializes concurrent updates'],
] as const;

const highRiskCases = [
  ['file_mutation_artifact', ['tests/tool-evidence.test.ts'], 'write_file and edit_file return explicit artifact'],
  ['shell_safety_boundary', ['tests/safety-boundary.test.ts'], 'blocks high-risk shell commands'],
  ['delivery_receipt', ['tests/agent-tool-executor.test.ts'], 'adds a hashable file DeliveryReceipt'],
  ['skill_runtime', ['tests/agent-session-skill-integration.test.ts'], undefined],
  ['subagent_resume', ['tests/sub-agent-status.test.ts'], 'waiting_for_input and resumes'],
  ['approval_recovery', ['tests/restricted-dag-executor.test.ts'], 'pauses at human approval'],
  ['evidence_reference', ['tests/token-optimization.test.ts'], 'keeps raw tool evidence while sending only an evidence reference'],
  ['verifier_scorecard', ['tests/replay-smoke.test.ts'], undefined],
] as const;

function main(): void {
  fs.mkdirSync(outDir, { recursive: true });
  const runtimeKernel = runRuntimeKernel();
  const evidenceLayering = runEvidenceLayering();
  const evaluationLoop = runEvaluationLoop();
  const enterpriseGovernance = runEnterpriseGovernance();
  const scorecard = {
    schemaVersion: 1,
    suite: 'resume-highlight',
    runId,
    status: [runtimeKernel, evidenceLayering, evaluationLoop, enterpriseGovernance].every(item => item.status === 'pass') ? 'pass' : 'fail',
    startedAt,
    completedAt: new Date().toISOString(),
    dimensions: {
      runtimeKernel,
      evidenceLayering,
      evaluationLoop,
      enterpriseGovernance,
    },
    claimBoundaries: [
      'Natural-exit timings include Node and tsx startup on this local machine.',
      'Evidence savings use persisted historical local session traces, not production user traffic.',
      'Character savings are not provider-billed token savings.',
      'Fault, high-risk, and governance pass rates apply only to the named local regression catalog.',
      'Enterprise entrypoint availability is not an external uptime or load-test claim.',
    ],
  };
  fs.writeFileSync(path.join(outDir, 'scorecard.json'), `${JSON.stringify(scorecard, null, 2)}\n`, 'utf8');
  fs.writeFileSync(path.join(outDir, 'report.md'), report(scorecard), 'utf8');
  console.log(
    `resume_highlight: status=${scorecard.status} run_id=${runId}`
    + ` runtime=${runtimeKernel.passed}/${runtimeKernel.cases}`
    + ` evidence=${evidenceLayering.referenceBackedCalls}`
    + ` evaluation=${evaluationLoop.passed}/${evaluationLoop.cases}`
    + ` governance=${enterpriseGovernance.passedTests}/${enterpriseGovernance.expectedTests}`
    + ` scorecard=${path.relative(root, path.join(outDir, 'scorecard.json'))}`,
  );
  if (scorecard.status !== 'pass') process.exitCode = 1;
}

function runRuntimeKernel() {
  const naturalExit = Array.from({ length: 5 }, (_, index) => runProbe(
    `natural-exit-${index + 1}`,
    ['tests/agent-session-log.test.ts'],
    'failed provider calls still produce',
    1,
  ));
  const checkpointResume = Array.from({ length: 5 }, (_, index) => runProbe(
    `checkpoint-resume-${index + 1}`,
    ['tests/restricted-workflow-executor.test.ts'],
    'checkpoints after a completed idempotent tool',
    1,
  ));
  const cases = [...naturalExit, ...checkpointResume];
  const passed = cases.filter(item => item.status === 'pass').length;
  const durations = naturalExit.map(item => item.durationMs);
  const priorTimeoutMs = readPriorNaturalExitTimeout();
  return {
    id: 'runtime_kernel',
    status: passed === cases.length ? 'pass' as const : 'fail' as const,
    source: 'isolated_local_regressions',
    cases: cases.length,
    passed,
    failed: cases.length - passed,
    naturalExitRuns: naturalExit.length,
    naturalExitP50Ms: percentile(durations, 50),
    naturalExitP95Ms: percentile(durations, 95),
    priorObservedTimeoutMs: priorTimeoutMs,
    checkpointResumeRuns: checkpointResume.length,
    duplicateCompletedNodeExecutions: checkpointResume.every(item => item.status === 'pass') ? 0 : null,
    results: cases,
  };
}

function runEvidenceLayering() {
  const sessionRoot = path.join(root, 'logs', 'sessions');
  const calls: Array<{ rawChars: number; referenceChars: number; raw: boolean; ledger: boolean; canvas: boolean; source: string }> = [];
  for (const file of walk(sessionRoot).filter(item => item.endsWith('.jsonl'))) {
    for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
      if (!line.trim()) continue;
      const entry = JSON.parse(line);
      if (entry.entry_type !== 'turn') continue;
      for (const toolCall of entry.assistant?.tool_calls || []) {
        const reference = toolCall.evidence_reference;
        const rawChars = Number(reference?.contentChars || 0);
        if (rawChars <= 0) continue;
        calls.push({
          rawChars,
          referenceChars: String(toolCall.result || '').length,
          raw: fs.existsSync(path.resolve(root, reference.rawPath)),
          ledger: fs.existsSync(path.resolve(root, reference.ledgerPath)),
          canvas: fs.existsSync(path.resolve(root, reference.canvasPath)),
          source: file,
        });
      }
    }
  }
  const rawChars = calls.reduce((sum, item) => sum + item.rawChars, 0);
  const referenceChars = calls.reduce((sum, item) => sum + item.referenceChars, 0);
  const available = calls.filter(item => item.raw && item.ledger && item.canvas).length;
  const status = calls.length >= 100 && referenceChars < rawChars && available / Math.max(1, calls.length) >= 0.99;
  return {
    id: 'evidence_layering',
    status: status ? 'pass' as const : 'fail' as const,
    source: 'persisted_historical_session_traces',
    sessionFiles: new Set(calls.map(item => item.source)).size,
    referenceBackedCalls: calls.length,
    originalToolOutputChars: rawChars,
    providerVisibleReferenceChars: referenceChars,
    savedChars: rawChars - referenceChars,
    characterReductionPercent: ratio(rawChars - referenceChars, rawChars),
    artifactsAvailable: available,
    artifactAvailabilityPercent: ratio(available, calls.length),
    metricBoundary: 'characters, not provider-billed tokens',
  };
}

function runEvaluationLoop() {
  const faults = faultCases.map(([id, files, pattern]) => runProbe(id, [...files], pattern, 1));
  const highRisk = highRiskCases.map(([id, files, pattern]) => runProbe(id, [...files], pattern, 1));
  const falsePass = runRawNodeTest(
    ['tests/restricted-workflow-executor.test.ts'],
    '__resume_highlight_no_test_should_match__',
  );
  const falsePassDetected = falsePass.exitCode === 0 && falsePass.executedTestMarkers === 0;
  const cases = [...faults, ...highRisk];
  const passed = cases.filter(item => item.status === 'pass').length;
  return {
    id: 'evaluation_loop',
    status: passed === cases.length && falsePassDetected ? 'pass' as const : 'fail' as const,
    source: 'named_local_regression_catalog',
    cases: cases.length,
    passed,
    failed: cases.length - passed,
    faultCases: { passed: faults.filter(item => item.status === 'pass').length, total: faults.length },
    highRiskPaths: { passed: highRisk.filter(item => item.status === 'pass').length, total: highRisk.length },
    injectedExitCodeOnlyFalsePasses: 1,
    hardenedVerifierFalsePassesDetected: falsePassDetected ? 1 : 0,
    falsePassEvidence: {
      rawExitCode: falsePass.exitCode,
      summaryPassingTests: falsePass.passedTests,
      executedTestMarkers: falsePass.executedTestMarkers,
      hardenedVerdict: falsePassDetected ? 'fail' : 'incorrect_pass',
    },
    results: cases,
  };
}

function runEnterpriseGovernance() {
  const core = runProbe('governance-core', [
    'tests/runtime-identity.test.ts',
    'tests/tool-authorization.test.ts',
    'tests/dashboard-security-api.test.ts',
    'tests/skill-factory.test.ts',
  ], undefined, 21);
  const evidence = runProbe(
    'governance-delivery-isolation',
    ['tests/tool-evidence.test.ts'],
    'send_text and send_file return explicit delivery evidence|inspect_evidence blocks cross-tenant raw evidence reads|inspect_evidence blocks cross-tenant ledger reads',
    3,
  );
  const expectedTests = 24;
  const passedTests = core.passedTests + evidence.passedTests;
  return {
    id: 'enterprise_governance',
    status: core.status === 'pass' && evidence.status === 'pass' && passedTests === expectedTests ? 'pass' as const : 'fail' as const,
    source: 'local_governance_regressions',
    expectedTests,
    passedTests,
    failedTests: expectedTests - passedTests,
    coverage: [
      'runtime identity',
      'RBAC and ABAC',
      'deny-before-side-effect',
      'audit redaction',
      'Dashboard authentication',
      'remote Skill install restrictions',
      'Skill evaluate/publish/rollback',
      'DeliveryReceipt evidence',
      'cross-tenant evidence isolation',
    ],
    entrypointContracts: ['feishu', 'weixin', 'dashboard', 'electron'],
    results: [core, evidence],
  };
}

function runProbe(id: string, files: string[], pattern: string | undefined, minimumPassingTests: number): Probe {
  const result = runRawNodeTest(files, pattern);
  const ok = result.exitCode === 0
    && result.passedTests >= minimumPassingTests
    && result.executedTestMarkers >= minimumPassingTests;
  return {
    id,
    status: ok ? 'pass' : 'fail',
    passedTests: result.passedTests,
    durationMs: result.durationMs,
    detail: ok
      ? `natural_exit=true passed_tests=${result.passedTests} executed_test_markers=${result.executedTestMarkers}`
      : `exit=${result.exitCode} passed_tests=${result.passedTests} executed_test_markers=${result.executedTestMarkers} ${result.tail}`,
  };
}

function runRawNodeTest(files: string[], pattern?: string) {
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
  const executedTestMarkers = output
    .split(/\r?\n/)
    .filter(line => /^\s*[✔✓]\s+/.test(line) && !/\.test\.[cm]?[jt]s\b/i.test(line))
    .length;
  return {
    exitCode: result.status,
    passedTests: Number(passMatch?.[1] || 0),
    executedTestMarkers,
    durationMs: Date.now() - started,
    tail: output.trim().split(/\r?\n/).slice(-8).join(' | '),
  };
}

function readPriorNaturalExitTimeout(): number | null {
  const scorecardPath = path.join(root, 'data', 'resume-metrics-extended', 'resume-metrics-extended-2026-07-26-final', 'scorecard.json');
  if (!fs.existsSync(scorecardPath)) return null;
  const scorecard = JSON.parse(fs.readFileSync(scorecardPath, 'utf8'));
  const probe = scorecard.experiments?.faultInjectionRecovery?.cases?.find((item: any) => item.id === 'provider_failure_trace_closure');
  return Number(probe?.durationMs || 0) || null;
}

function report(scorecard: any): string {
  const runtime = scorecard.dimensions.runtimeKernel;
  const evidence = scorecard.dimensions.evidenceLayering;
  const evaluation = scorecard.dimensions.evaluationLoop;
  const governance = scorecard.dimensions.enterpriseGovernance;
  return [
    '# Resume Highlight Benchmark',
    '',
    `- Run: ${scorecard.runId}`,
    `- Status: ${scorecard.status}`,
    '',
    '## Runtime Kernel',
    '',
    `- Repeated probes: ${runtime.passed}/${runtime.cases}`,
    `- Natural exit P50/P95: ${runtime.naturalExitP50Ms}/${runtime.naturalExitP95Ms} ms`,
    `- Prior observed timeout: ${runtime.priorObservedTimeoutMs ?? 'n/a'} ms`,
    `- Duplicate completed-node executions: ${runtime.duplicateCompletedNodeExecutions}`,
    '',
    '## Evidence Layering',
    '',
    `- Reference-backed tool calls: ${evidence.referenceBackedCalls} across ${evidence.sessionFiles} session files`,
    `- Characters: ${evidence.originalToolOutputChars} -> ${evidence.providerVisibleReferenceChars}`,
    `- Character reduction: ${evidence.characterReductionPercent}%`,
    `- Current artifacts available: ${evidence.artifactsAvailable}/${evidence.referenceBackedCalls} (${evidence.artifactAvailabilityPercent}%)`,
    '',
    '## Evaluation Loop',
    '',
    `- Named probes: ${evaluation.passed}/${evaluation.cases}`,
    `- Fault cases: ${evaluation.faultCases.passed}/${evaluation.faultCases.total}`,
    `- High-risk paths: ${evaluation.highRiskPaths.passed}/${evaluation.highRiskPaths.total}`,
    `- Injected exit-code-only false pass detected: ${evaluation.hardenedVerifierFalsePassesDetected}/${evaluation.injectedExitCodeOnlyFalsePasses}`,
    '',
    '## Enterprise Governance',
    '',
    `- Governance regressions: ${governance.passedTests}/${governance.expectedTests}`,
    `- Entrypoint contracts: ${governance.entrypointContracts.length}`,
    `- Coverage: ${governance.coverage.join(', ')}`,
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

function percentile(values: number[], target: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil((target / 100) * sorted.length) - 1))] || 0;
}

function ratio(numerator: number, denominator: number): number {
  return Math.round((numerator / Math.max(1, denominator)) * 10000) / 100;
}

function valueAfter(flag: string): string | undefined {
  const index = process.argv.indexOf(flag);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

try {
  main();
} catch (error: any) {
  console.error(`resume_highlight: status=fail error=${error?.stack || error}`);
  process.exitCode = 1;
}
