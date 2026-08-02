#!/usr/bin/env tsx
import * as fs from 'node:fs';
import * as path from 'node:path';
import { spawnSync } from 'node:child_process';

const root = process.cwd();
const repeats = Math.max(3, Math.min(5, Number(valueAfter('--repeats') || 3)));
const startedAt = new Date().toISOString();
const runId = valueAfter('--run-id') || `resume-metrics-repeat-${startedAt.replace(/[:.]/g, '-')}`;
const outDir = path.resolve(valueAfter('--out') || path.join(root, 'data', 'resume-metrics-repeat', runId));

function main(): void {
  fs.mkdirSync(outDir, { recursive: true });
  const runs = [];
  for (let index = 0; index < repeats; index += 1) {
    const childRunId = `${runId}-r${index + 1}`;
    const result = spawnSync(process.execPath, [
      path.join(root, 'node_modules', 'tsx', 'dist', 'cli.mjs'),
      'scripts/resume-metrics-extended.ts',
      '--run-id', childRunId,
    ], {
      cwd: root,
      encoding: 'utf8',
      timeout: 300_000,
      env: {
        ...process.env,
        XIAOBA_STATE_BACKEND: 'local',
        XIAOBA_TASK_BACKEND: 'filesystem',
        XIAOBA_EVIDENCE_BACKEND: 'filesystem',
      },
    });
    const scorecardPath = path.join(root, 'data', 'resume-metrics-extended', childRunId, 'scorecard.json');
    if (result.status !== 0 || !fs.existsSync(scorecardPath)) {
      throw new Error(`repeat ${index + 1} failed: exit=${result.status} ${`${result.stdout || ''}\n${result.stderr || ''}`.slice(-2000)}`);
    }
    const scorecard = JSON.parse(fs.readFileSync(scorecardPath, 'utf8'));
    runs.push({
      runId: childRunId,
      status: scorecard.status,
      durationMs: Date.parse(scorecard.completedAt) - Date.parse(scorecard.startedAt),
      traceReductionPercent: scorecard.experiments.realTraceAB.metrics.reductionPercent,
      traceNegativeSavingsCases: scorecard.experiments.realTraceAB.metrics.negativeSavingsCases,
      memoryRecallPercent: scorecard.experiments.collaborationMemoryAB.metrics.candidateRecallPercent,
      memoryFalseRecallPercent: scorecard.experiments.collaborationMemoryAB.metrics.falseRecallPercent,
      faultRecoveryPercent: scorecard.experiments.faultInjectionRecovery.recoveryRatePercent,
      localMatrixPercent: ratio(scorecard.experiments.compatibilityMatrix.local.passed, scorecard.experiments.compatibilityMatrix.local.sampleCount),
      highRiskMatrixPercent: ratio(scorecard.experiments.compatibilityMatrix.highRisk.passed, scorecard.experiments.compatibilityMatrix.highRisk.sampleCount),
    });
  }
  const scorecard = {
    schemaVersion: 1,
    suite: 'resume-metrics-repeat',
    runId,
    status: runs.every(item => item.status === 'pass') ? 'pass' : 'fail',
    startedAt,
    completedAt: new Date().toISOString(),
    repeats,
    statistics: {
      durationMs: stats(runs.map(item => item.durationMs)),
      traceReductionPercent: stats(runs.map(item => item.traceReductionPercent)),
      memoryRecallPercent: stats(runs.map(item => item.memoryRecallPercent)),
      memoryFalseRecallPercent: stats(runs.map(item => item.memoryFalseRecallPercent)),
      faultRecoveryPercent: stats(runs.map(item => item.faultRecoveryPercent)),
      localMatrixPercent: stats(runs.map(item => item.localMatrixPercent)),
      highRiskMatrixPercent: stats(runs.map(item => item.highRiskMatrixPercent)),
      totalNegativeSavingsCases: runs.reduce((sum, item) => sum + item.traceNegativeSavingsCases, 0),
    },
    runs,
  };
  fs.writeFileSync(path.join(outDir, 'scorecard.json'), `${JSON.stringify(scorecard, null, 2)}\n`, 'utf8');
  fs.writeFileSync(path.join(outDir, 'report.md'), report(scorecard), 'utf8');
  console.log(`resume_metrics_repeat: status=${scorecard.status} run_id=${runId} repeats=${repeats} scorecard=${path.relative(root, path.join(outDir, 'scorecard.json'))}`);
  if (scorecard.status !== 'pass') process.exitCode = 1;
}

function stats(values: number[]) {
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  const variance = values.reduce((sum, value) => sum + ((value - mean) ** 2), 0) / values.length;
  return {
    mean: round(mean),
    standardDeviation: round(Math.sqrt(variance)),
    minimum: Math.min(...values),
    maximum: Math.max(...values),
  };
}

function report(scorecard: any): string {
  return [
    '# Resume Metrics Repeated Experiment',
    '',
    `- Run: ${scorecard.runId}`,
    `- Status: ${scorecard.status}`,
    `- Repeats: ${scorecard.repeats}`,
    `- Trace reduction: mean=${scorecard.statistics.traceReductionPercent.mean}% sd=${scorecard.statistics.traceReductionPercent.standardDeviation}`,
    `- Memory recall: mean=${scorecard.statistics.memoryRecallPercent.mean}%`,
    `- Memory false recall: mean=${scorecard.statistics.memoryFalseRecallPercent.mean}%`,
    `- Fault recovery: mean=${scorecard.statistics.faultRecoveryPercent.mean}%`,
    `- Local matrix: mean=${scorecard.statistics.localMatrixPercent.mean}%`,
    `- High-risk matrix: mean=${scorecard.statistics.highRiskMatrixPercent.mean}%`,
    `- Negative-savings cases across all repeats: ${scorecard.statistics.totalNegativeSavingsCases}`,
    '',
    ...scorecard.runs.map((item: any) => `- ${item.runId}: status=${item.status}, duration=${item.durationMs}ms`),
    '',
  ].join('\n');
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
  console.error(`resume_metrics_repeat: status=fail error=${error?.stack || error}`);
  process.exitCode = 1;
}
