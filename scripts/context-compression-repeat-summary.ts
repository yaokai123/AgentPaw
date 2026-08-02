#!/usr/bin/env tsx
import * as fs from 'node:fs';
import * as path from 'node:path';

const root = process.cwd();
const runIds = String(valueAfter('--runs') || '').split(',').map(value => value.trim()).filter(Boolean);
const outDir = path.resolve(valueAfter('--out') || path.join(root, 'data', 'context-compression', 'context-compression-repeat-summary'));

if (runIds.length < 3 || runIds.length > 5) {
  throw new Error(`Expected 3-5 run ids, received ${runIds.length}.`);
}

const scorecards = runIds.map(runId => {
  const file = path.join(root, 'data', 'context-compression', runId, 'scorecard.json');
  if (!fs.existsSync(file)) throw new Error(`Missing scorecard: ${file}`);
  return JSON.parse(fs.readFileSync(file, 'utf8'));
});

const first = scorecards[0];
const fingerprint = (scorecard: any) => JSON.stringify({
  provider: scorecard.provider,
  model: scorecard.model,
  thinkingMode: scorecard.costGuard?.qaThinkingMode,
  responseFormat: scorecard.costGuard?.qaResponseFormat,
  traces: (scorecard.selectedTraces || []).map((trace: any) => trace.sourceFileHash),
});
const sameFingerprint = scorecards.every(scorecard => fingerprint(scorecard) === fingerprint(first));
const perRun = scorecards.map((scorecard, index) => ({
  run: index + 1,
  runId: scorecard.runId,
  status: scorecard.status,
  allGatesPassed: Object.values(scorecard.gates || {}).every(Boolean),
  baselineAccuracy: scorecard.baseline.overallAccuracy,
  candidateAccuracy: scorecard.candidate.overallAccuracy,
  hardConstraintAccuracy: scorecard.candidate.hardConstraintAccuracy,
  unfinishedItemAccuracy: scorecard.candidate.unfinishedItemAccuracy,
  evidenceReferenceAccuracy: scorecard.candidate.evidenceReferenceAccuracy,
  groundTruthPresence: scorecard.candidate.groundTruthPresence,
  promptTokenDeltaPercent: scorecard.deltas.actualQaPromptTokensPercent,
  totalTokenDeltaPercent: scorecard.deltas.actualEndToEndTokensPercent,
  meanLatencyDeltaPercent: scorecard.deltas.meanTotalLatencyPercent,
  baselineMeanLatencyMs: scorecard.baseline.meanTotalLatencyMs,
  candidateMeanLatencyMs: scorecard.candidate.meanTotalLatencyMs,
  baselineP95LatencyMs: scorecard.baseline.p95TotalLatencyMs,
  candidateP95LatencyMs: scorecard.candidate.p95TotalLatencyMs,
  pairedLatency: scorecard.deltas.pairedLatency,
}));
const allRunsPassed = perRun.every(run => run.status === 'pass' && run.allGatesPassed);
const status = sameFingerprint && allRunsPassed ? 'pass' : 'fail';

const output = {
  schemaVersion: 1,
  suite: 'context-compression-repeat-release-gate',
  status,
  recommendation: status === 'pass' ? 'open_validated_profile_canary' : 'keep_semantic_compression_disabled',
  generatedAt: new Date().toISOString(),
  runCount: runIds.length,
  provider: first.provider,
  model: first.model,
  thinkingMode: first.costGuard?.qaThinkingMode,
  responseFormat: first.costGuard?.qaResponseFormat,
  traceCount: first.selectedTraces?.length || 0,
  sameFingerprint,
  allRunsPassed,
  perRun,
  aggregate: {
    candidateAccuracy: stats(perRun.map(run => run.candidateAccuracy)),
    promptTokenDeltaPercent: stats(perRun.map(run => run.promptTokenDeltaPercent)),
    totalTokenDeltaPercent: stats(perRun.map(run => run.totalTokenDeltaPercent)),
    meanLatencyDeltaPercent: stats(perRun.map(run => run.meanLatencyDeltaPercent)),
    candidateMeanLatencyMs: stats(perRun.map(run => run.candidateMeanLatencyMs)),
    candidateP95LatencyMs: stats(perRun.map(run => run.candidateP95LatencyMs)),
  },
  releaseBoundary: {
    profile: 'deepseek-v4-nonthinking',
    requiredFlags: {
      XIAOBA_CONTEXT_STRUCTURED_COMPRESSION_ENABLED: 'true',
      XIAOBA_LLM_THINKING_MODE: 'disabled',
    },
    failClosedForBackupProviders: true,
  },
};

fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, 'scorecard.json'), JSON.stringify(output, null, 2), 'utf8');
console.log(`context_compression_repeat_gate: status=${status} runs=${runIds.length} out=${path.relative(root, outDir)}`);
if (status !== 'pass') process.exitCode = 1;

function stats(values: number[]) {
  const mean = values.reduce((sum, value) => sum + value, 0) / Math.max(1, values.length);
  const variance = values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / Math.max(1, values.length);
  return {
    mean: round(mean),
    standardDeviation: round(Math.sqrt(variance)),
    minimum: round(Math.min(...values)),
    maximum: round(Math.max(...values)),
  };
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}

function valueAfter(flag: string): string | undefined {
  const index = process.argv.indexOf(flag);
  return index >= 0 ? process.argv[index + 1] : undefined;
}
