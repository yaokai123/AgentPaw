import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

test('product benchmark replays product cases and writes a scorecard', () => {
  const outDir = mkdtempSync(path.join(tmpdir(), 'xiaoba-product-replay-'));
  const output = execFileSync(
    process.execPath,
    [path.join(process.cwd(), 'node_modules', 'tsx', 'dist', 'cli.mjs'), 'scripts/replay-product.ts', '--out', outDir],
    {
      cwd: process.cwd(),
      encoding: 'utf-8',
      env: { ...process.env, FORCE_COLOR: '0' },
    },
  );

  assert.match(output, /replay_product: status=pass/);
  assert.match(output, /cases=21/);

  const scorecard = JSON.parse(readFileSync(path.join(outDir, 'scorecard.json'), 'utf-8'));
  assert.equal(scorecard.decision, 'pass');
  assert.equal(scorecard.lane, 'all');
  assert.equal(scorecard.summary.total, 21);
  assert.equal(scorecard.summary.failed, 0);
  for (const area of ['artifact', 'budget', 'delivery', 'privacy', 'role', 'runtime', 'validation']) {
    assert.ok(scorecard.summary.qualityAreas[area], `missing quality area ${area}`);
    assert.equal(scorecard.summary.qualityAreas[area].failed, 0);
  }
  assert.ok(scorecard.cases.some((entry: any) => entry.mode === 'agent_session'));
  assert.ok(scorecard.cases.some((entry: any) => entry.mode === 'cli_e2e'));
  assert.ok(scorecard.cases.some((entry: any) => entry.productArea === 'artifact'));
  assert.ok(scorecard.cases.some((entry: any) => entry.id === 'cli-role-skill-list-e2e'));
  assert.ok(scorecard.cases.some((entry: any) => entry.id === 'dashboard-pet-status-e2e'));
  assert.ok(scorecard.cases.some((entry: any) => entry.id === 'engineer-task-product-flow'));
  assert.ok(scorecard.cases.some((entry: any) => entry.id === 'reviewer-gate-product-flow'));
  assert.ok(scorecard.cases.some((entry: any) => entry.id === 'reviewer-role-fixture-tool-snapshot-product-flow'));
  assert.ok(scorecard.cases.some((entry: any) => entry.id === 'reviewer-tool-execution-product-flow'));
  assert.ok(scorecard.cases.some((entry: any) => entry.id === 'role-fixture-tool-snapshot-product-flow'));
  assert.ok(scorecard.cases.some((entry: any) => entry.id === 'inspector-role-fixture-tool-snapshot-product-flow'));
  assert.ok(scorecard.cases.some((entry: any) => entry.id === 'inspector-tool-execution-product-flow'));
  assert.ok(scorecard.cases.some((entry: any) => entry.id === 'inspector-routing-product-flow'));
  assert.ok(scorecard.cases.some((entry: any) => entry.id === 'validation-failed-product-flow'));
  assert.ok(scorecard.cases.some((entry: any) => entry.id === 'missing-artifact-product-flow'));
  assert.ok(scorecard.cases.some((entry: any) => entry.id === 'review-reopen-product-flow'));
  assert.ok(scorecard.cases.some((entry: any) => entry.id === 'tool-denied-path-product-flow'));
  assert.ok(scorecard.cases.some((entry: any) => entry.id === 'multi-turn-agent-session-product-flow'));
  assert.ok(scorecard.cases.some((entry: any) => entry.id === 'mock-tool-artifact-product-flow'));
  assert.ok(scorecard.cases.some((entry: any) => entry.id === 'role-chain-product-flow'));
  assert.ok(scorecard.cases.some((entry: any) => entry.id === 'artifact-validation-reopen-product-flow'));
  assert.ok(scorecard.cases.every((entry: any) => typeof entry.riskLevel === 'string'));
  assert.ok(scorecard.cases.every((entry: any) => Array.isArray(entry.blockingReasons)));
  assert.ok(scorecard.cases.every((entry: any) => typeof entry.recommendedAction === 'string' && entry.recommendedAction.length > 0));
  assert.ok(scorecard.cases.some((entry: any) => entry.riskLevel === 'medium'));
  const verifierIds = scorecard.cases.flatMap((entry: any) => entry.verifiers.map((verifier: any) => verifier.id));
  for (const verifierId of ['file_exists', 'file_missing', 'turn_budget', 'duration_budget', 'role_activated', 'runtime_snapshot_present', 'role_tool_available', 'tool_call_succeeded', 'delivery_visible', 'command_passed', 'command_failed', 'cli_exit_zero', 'service_http_ok', 'assistant_text_contains_all']) {
    assert.ok(verifierIds.includes(verifierId), `missing verifier ${verifierId}`);
  }
  assert.ok(scorecard.cases
    .flatMap((entry: any) => entry.verifiers)
    .filter((verifier: any) => ['file_exists', 'file_missing', 'turn_budget', 'duration_budget', 'role_activated', 'runtime_snapshot_present', 'role_tool_available', 'tool_call_succeeded', 'delivery_visible', 'command_passed', 'command_failed', 'cli_exit_zero', 'service_http_ok', 'assistant_text_contains_all'].includes(verifier.id))
    .every((verifier: any) => verifier.status === 'pass'));

  const report = readFileSync(path.join(outDir, 'report.md'), 'utf-8');
  assert.match(report, /Product Benchmark Report/);
  assert.match(report, /## Executive Summary/);
  assert.match(report, /Total cases: 21/);
  assert.match(report, /Risk levels: low=\d+, medium=\d+, high=\d+/);
  assert.match(report, /## Quality Area Summary/);
  assert.match(report, /\| Area \| Total \| Passed \| Failed \|/);
  assert.match(report, /## Product Area Summary/);
  assert.match(report, /\| Product area \| Total \| Passed \| Failed \|/);
  assert.match(report, /## Risk Summary/);
  assert.match(report, /## Blocking Summary/);
  assert.match(report, /No blocking verifier failures\./);
  assert.match(report, /## Case Index/);
  assert.match(report, /\| Case \| Area \| Mode \| Status \| Risk \| Trace \|/);
  assert.match(report, /cli-basic-delivery/);
  assert.match(report, /cli-role-skill-list-e2e/);
  assert.match(report, /dashboard-pet-status-e2e/);
  assert.match(report, /agent-session-artifact/);
  assert.match(report, /artifact-validation-reopen-product-flow/);
  assert.match(report, /engineer-task-product-flow/);
  assert.match(report, /inspector-role-fixture-tool-snapshot-product-flow/);
  assert.match(report, /inspector-routing-product-flow/);
  assert.match(report, /inspector-tool-execution-product-flow/);
  assert.match(report, /missing-artifact-product-flow/);
  assert.match(report, /mock-tool-artifact-product-flow/);
  assert.match(report, /multi-turn-agent-session-product-flow/);
  assert.match(report, /review-reopen-product-flow/);
  assert.match(report, /reviewer-gate-product-flow/);
  assert.match(report, /reviewer-role-fixture-tool-snapshot-product-flow/);
  assert.match(report, /reviewer-tool-execution-product-flow/);
  assert.match(report, /role-fixture-tool-snapshot-product-flow/);
  assert.match(report, /role-chain-product-flow/);
  assert.match(report, /tool-denied-path-product-flow/);
  assert.match(report, /tool-error-observability/);
  assert.match(report, /validation-failed-product-flow/);
});

test('product benchmark supports quick lane filtering', () => {
  const outDir = mkdtempSync(path.join(tmpdir(), 'xiaoba-product-quick-'));
  const output = execFileSync(
    process.execPath,
    [path.join(process.cwd(), 'node_modules', 'tsx', 'dist', 'cli.mjs'), 'scripts/replay-product.ts', '--lane', 'quick', '--out', outDir],
    {
      cwd: process.cwd(),
      encoding: 'utf-8',
      env: { ...process.env, FORCE_COLOR: '0' },
    },
  );

  assert.match(output, /replay_product: status=pass/);
  assert.match(output, /lane=quick/);
  assert.match(output, /cases=6/);

  const scorecard = JSON.parse(readFileSync(path.join(outDir, 'scorecard.json'), 'utf-8'));
  assert.equal(scorecard.lane, 'quick');
  assert.equal(scorecard.summary.total, 6);
  const caseIds = scorecard.cases.map((entry: any) => entry.id);
  assert.ok(caseIds.includes('cli-basic-delivery'));
  assert.ok(caseIds.includes('validation-failed-product-flow'));
  assert.ok(!caseIds.includes('missing-artifact-product-flow'));
  assert.ok(!caseIds.includes('tool-denied-path-product-flow'));
});

test('product benchmark supports nightly-only heavy cases', () => {
  const outDir = mkdtempSync(path.join(tmpdir(), 'xiaoba-product-nightly-'));
  const output = execFileSync(
    process.execPath,
    [path.join(process.cwd(), 'node_modules', 'tsx', 'dist', 'cli.mjs'), 'scripts/replay-product.ts', '--lane', 'nightly', '--out', outDir],
    {
      cwd: process.cwd(),
      encoding: 'utf-8',
      env: { ...process.env, FORCE_COLOR: '0' },
    },
  );

  assert.match(output, /replay_product: status=pass/);
  assert.match(output, /lane=nightly/);
  assert.match(output, /cases=21/);

  const scorecard = JSON.parse(readFileSync(path.join(outDir, 'scorecard.json'), 'utf-8'));
  assert.equal(scorecard.lane, 'nightly');
  assert.equal(scorecard.summary.total, 21);
  const caseIds = scorecard.cases.map((entry: any) => entry.id);
  assert.ok(caseIds.includes('cli-role-skill-list-e2e'));
  assert.ok(caseIds.includes('dashboard-pet-status-e2e'));
  assert.ok(caseIds.includes('multi-turn-agent-session-product-flow'));
  assert.ok(caseIds.includes('mock-tool-artifact-product-flow'));
  assert.ok(caseIds.includes('inspector-role-fixture-tool-snapshot-product-flow'));
  assert.ok(caseIds.includes('inspector-tool-execution-product-flow'));
  assert.ok(caseIds.includes('reviewer-role-fixture-tool-snapshot-product-flow'));
  assert.ok(caseIds.includes('reviewer-tool-execution-product-flow'));
  assert.ok(caseIds.includes('role-fixture-tool-snapshot-product-flow'));
  assert.ok(caseIds.includes('role-chain-product-flow'));
  assert.ok(caseIds.includes('artifact-validation-reopen-product-flow'));
  assert.ok(scorecard.cases
    .flatMap((entry: any) => entry.verifiers)
    .some((verifier: any) => verifier.id === 'assistant_text_contains_all' && verifier.status === 'pass'));
});

test('product benchmark compares against a baseline scorecard', () => {
  const baselineDir = mkdtempSync(path.join(tmpdir(), 'xiaoba-product-baseline-'));
  execFileSync(
    process.execPath,
    [path.join(process.cwd(), 'node_modules', 'tsx', 'dist', 'cli.mjs'), 'scripts/replay-product.ts', '--out', baselineDir],
    {
      cwd: process.cwd(),
      encoding: 'utf-8',
      env: { ...process.env, FORCE_COLOR: '0' },
    },
  );

  const outDir = mkdtempSync(path.join(tmpdir(), 'xiaoba-product-baseline-diff-'));
  const output = execFileSync(
    process.execPath,
    [
      path.join(process.cwd(), 'node_modules', 'tsx', 'dist', 'cli.mjs'),
      'scripts/replay-product.ts',
      '--out',
      outDir,
      '--baseline',
      path.join(baselineDir, 'scorecard.json'),
    ],
    {
      cwd: process.cwd(),
      encoding: 'utf-8',
      env: { ...process.env, FORCE_COLOR: '0' },
    },
  );

  assert.match(output, /replay_product: status=pass/);
  assert.match(output, /baseline_status=pass/);
  assert.match(output, /baseline_missing_cases=0/);
  assert.match(output, /baseline_verifier_regressions=0/);

  const scorecard = JSON.parse(readFileSync(path.join(outDir, 'scorecard.json'), 'utf-8'));
  assert.equal(scorecard.summary.baselineDiff.status, 'pass');
  assert.deepEqual(scorecard.summary.baselineDiff.missingCases, []);
  assert.deepEqual(scorecard.summary.baselineDiff.caseStatusRegressions, []);
  assert.deepEqual(scorecard.summary.baselineDiff.verifierRegressions, []);

  const report = readFileSync(path.join(outDir, 'report.md'), 'utf-8');
  assert.match(report, /## Baseline Diff/);
  assert.match(report, /Status: pass/);
});

test('product benchmark fixed lane baselines pass', () => {
  const quickDir = mkdtempSync(path.join(tmpdir(), 'xiaoba-product-fixed-quick-'));
  const quickOutput = execFileSync(
    process.execPath,
    [
      path.join(process.cwd(), 'node_modules', 'tsx', 'dist', 'cli.mjs'),
      'scripts/replay-product.ts',
      '--lane',
      'quick',
      '--out',
      quickDir,
      '--baseline',
      'benchmarks/product/baselines/quick-scorecard.json',
    ],
    {
      cwd: process.cwd(),
      encoding: 'utf-8',
      env: { ...process.env, FORCE_COLOR: '0' },
    },
  );

  assert.match(quickOutput, /replay_product: status=pass/);
  assert.match(quickOutput, /lane=quick/);
  assert.match(quickOutput, /baseline_status=pass/);

  const fullDir = mkdtempSync(path.join(tmpdir(), 'xiaoba-product-fixed-full-'));
  const fullOutput = execFileSync(
    process.execPath,
    [
      path.join(process.cwd(), 'node_modules', 'tsx', 'dist', 'cli.mjs'),
      'scripts/replay-product.ts',
      '--lane',
      'full',
      '--out',
      fullDir,
      '--baseline',
      'benchmarks/product/baselines/full-scorecard.json',
    ],
    {
      cwd: process.cwd(),
      encoding: 'utf-8',
      env: { ...process.env, FORCE_COLOR: '0' },
    },
  );

  assert.match(fullOutput, /replay_product: status=pass/);
  assert.match(fullOutput, /lane=full/);
  assert.match(fullOutput, /baseline_status=pass/);
});

test('product benchmark refreshes a quick baseline into a stable scorecard', () => {
  const baselineDir = mkdtempSync(path.join(tmpdir(), 'xiaoba-product-refresh-baseline-'));
  const baselinePath = path.join(baselineDir, 'quick-scorecard.json');
  const output = execFileSync(
    process.execPath,
    ['scripts/refresh-product-baseline.mjs', '--lane', 'quick', '--baseline-out', baselinePath],
    {
      cwd: process.cwd(),
      encoding: 'utf-8',
      env: { ...process.env, FORCE_COLOR: '0' },
    },
  );

  assert.match(output, /refresh_product_baseline: status=pass/);
  assert.match(output, /lane=quick/);
  assert.match(output, /cases=6/);

  const baseline = JSON.parse(readFileSync(baselinePath, 'utf-8'));
  assert.equal(baseline.version, 1);
  assert.equal(baseline.lane, 'quick');
  assert.equal(baseline.status, 'pass');
  assert.equal(baseline.decision, 'pass');
  assert.equal(baseline.summary.total, 6);
  assert.equal(baseline.summary.failed, 0);
  assert.match(baseline.runId, /^product-baseline-quick-\d{4}-\d{2}-\d{2}$/);
  assert.ok(baseline.cases.every((entry: any) => entry.status === 'pass'));
  assert.ok(baseline.cases.every((entry: any) => Array.isArray(entry.verifiers) && entry.verifiers.length > 0));
  assert.ok(baseline.cases.every((entry: any) => entry.verifiers.every((verifier: any) => {
    return Object.keys(verifier).sort().join(',') === 'id,status';
  })));
});
