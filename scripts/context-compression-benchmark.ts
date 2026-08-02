#!/usr/bin/env tsx
import * as fs from 'node:fs';
import * as path from 'node:path';
import { performance } from 'node:perf_hooks';
import { ContextCompressor } from '../src/core/context-compressor';
import { evaluateContextPressure } from '../src/core/context-pressure-policy';
import {
  estimateMessagesTokens,
  estimatePromptTokenBreakdown,
  estimateTokens,
  estimateToolsTokens,
} from '../src/core/token-estimator';
import { selectToolSchemas } from '../src/core/tool-schema-selector';
import type { Message } from '../src/types';
import type { ToolDefinition } from '../src/types/tool';

type Strategy = 'legacy' | 'tiered';

interface Fixture {
  id: string;
  messages: Message[];
  tools: ToolDefinition[];
  maxPromptTokens: number;
  markers: string[];
  nextAction: string;
  requiredTool: string;
  evidenceRef: string;
  expectedTier: string;
}

interface CaseResult {
  fixtureId: string;
  strategy: Strategy;
  expectedTier: string;
  continuationSuccess: boolean;
  nextActionRetained: boolean;
  requiredTool: string;
  requiredToolAvailable: boolean;
  retainedMarkers: number;
  totalMarkers: number;
  informationRetentionPercent: number;
  evidenceReferenceRetained: boolean;
  finalPromptTokens: number;
  compactionTokens: number;
  estimatedTotalTokenCost: number;
  summaryCalls: number;
  latencyMs: number;
  selectedTools: number;
  promptBudgetUtilizationPercent: number;
}

const root = process.cwd();
const repeats = clamp(Number(valueAfter('--repeats') || 5), 3, 5);
const startedAt = new Date().toISOString();
const runId = valueAfter('--run-id') || `context-compression-${startedAt.replace(/[:.]/g, '-')}`;
const outDir = path.resolve(valueAfter('--out') || path.join(root, 'data', 'context-compression', runId));
const SUMMARY_DELAY_MS = 8;
const FINAL_PROVIDER_DELAY_MS = 2;

async function main(): Promise<void> {
  fs.mkdirSync(outDir, { recursive: true });
  const fixtures = buildFixtures();
  const results: CaseResult[] = [];

  for (let repeat = 0; repeat < repeats; repeat += 1) {
    for (const fixture of fixtures) {
      results.push(await runCase(fixture, 'legacy'));
      results.push(await runCase(fixture, 'tiered'));
    }
  }

  const baseline = summarize(results.filter(result => result.strategy === 'legacy'));
  const candidate = summarize(results.filter(result => result.strategy === 'tiered'));
  const baselineMeetsQualityFloor = baseline.taskContinuationSuccessRate >= 95
    && baseline.keyInformationRetentionRate >= 99
    && baseline.evidenceReferenceRetentionRate === 100;
  const gates = {
    continuationNotWorse: candidate.taskContinuationSuccessRate >= baseline.taskContinuationSuccessRate,
    continuationAtLeast95: candidate.taskContinuationSuccessRate >= 95,
    retentionNotWorse: candidate.keyInformationRetentionRate >= baseline.keyInformationRetentionRate,
    retentionAtLeast99: candidate.keyInformationRetentionRate >= 99,
    evidenceReferencesComplete: candidate.evidenceReferenceRetentionRate === 100,
    promptBudgetCompliance: candidate.promptBudgetComplianceRate === 100,
    estimatedTokenCostAcceptable: baselineMeetsQualityFloor
      ? candidate.estimatedTotalTokenCost.mean <= baseline.estimatedTotalTokenCost.mean
      : candidate.promptBudgetComplianceRate === 100,
    controlledLatencyNotHigher: candidate.latencyMs.mean <= baseline.latencyMs.mean,
  };
  const adopt = Object.values(gates).every(Boolean);
  const scorecard = {
    schemaVersion: 1,
    suite: 'context-compression-ab',
    runId,
    status: adopt ? 'pass' : 'fail',
    recommendation: adopt
      ? candidate.estimatedTotalTokenCost.mean > baseline.estimatedTotalTokenCost.mean
        ? 'adopt_tiered_policy_with_token_monitoring'
        : 'adopt_tiered_policy'
      : 'reject_or_tune_tiered_policy',
    startedAt,
    completedAt: new Date().toISOString(),
    repeats,
    fixtures: fixtures.length,
    samplesPerStrategy: fixtures.length * repeats,
    methodology: {
      baseline: 'legacy full-schema pressure check with semantic compaction above 50%',
      candidate: 'selected-schema pressure check with soft=60%, semantic=75%, hard=90%',
      continuationMetric: 'expected next-action marker remains available and its required tool schema is still callable',
      retentionMetric: 'goal, constraint, file, evidence, failure, and next-action markers retained',
      tokenMetric: 'repository-estimated final prompt plus controlled compaction request/response tokens',
      latencyMetric: `controlled local end-to-end preparation with ${SUMMARY_DELAY_MS}ms summary and ${FINAL_PROVIDER_DELAY_MS}ms final-provider fixtures`,
      productionTraffic: false,
      qualityFirstComparison: 'token efficiency is compared directly only after a strategy meets the continuation, retention, and evidence quality floor; an unsafe shorter prompt is not a valid cost target',
    },
    baseline,
    candidate,
    deltas: {
      continuationPercentagePoints: round(candidate.taskContinuationSuccessRate - baseline.taskContinuationSuccessRate),
      retentionPercentagePoints: round(candidate.keyInformationRetentionRate - baseline.keyInformationRetentionRate),
      estimatedTokenCostPercent: percent(
        candidate.estimatedTotalTokenCost.mean - baseline.estimatedTotalTokenCost.mean,
        baseline.estimatedTotalTokenCost.mean,
      ),
      latencyPercent: percent(candidate.latencyMs.mean - baseline.latencyMs.mean, baseline.latencyMs.mean),
      summaryCalls: candidate.summaryCalls - baseline.summaryCalls,
    },
    gates,
    claimBoundaries: [
      'Task continuation is deterministic state-and-required-tool availability, not a live-model quality score.',
      'Token values use the repository estimator and are not provider-billed usage.',
      'Latency is a controlled local comparison with fixed provider delays, not internet latency.',
      'Evidence retention proves reference continuity; raw evidence privacy and backend retrieval remain covered by tool-evidence regressions.',
    ],
    results,
  };

  fs.writeFileSync(path.join(outDir, 'scorecard.json'), `${JSON.stringify(scorecard, null, 2)}\n`, 'utf8');
  fs.writeFileSync(path.join(outDir, 'report.md'), report(scorecard), 'utf8');
  console.log(
    `context_compression_ab: status=${scorecard.status} recommendation=${scorecard.recommendation}`
    + ` continuation=${candidate.taskContinuationSuccessRate}%`
    + ` retention=${candidate.keyInformationRetentionRate}%`
    + ` token_delta=${scorecard.deltas.estimatedTokenCostPercent}%`
    + ` latency_delta=${scorecard.deltas.latencyPercent}%`
    + ` scorecard=${path.relative(root, path.join(outDir, 'scorecard.json'))}`,
  );
  if (!adopt) process.exitCode = 1;
}

async function runCase(fixture: Fixture, strategy: Strategy): Promise<CaseResult> {
  const messages = fixture.messages.map(message => ({
    ...message,
    tool_calls: message.tool_calls?.map(call => ({
      ...call,
      function: { ...call.function },
    })),
  }));
  const summaryService = new ControlledSummaryService(SUMMARY_DELAY_MS);
  const compressor = new ContextCompressor(summaryService as any, {
    maxContextTokens: fixture.maxPromptTokens,
  });
  const started = performance.now();
  let prepared = messages;
  let selectedTools: ToolDefinition[];

  if (strategy === 'legacy') {
    const legacyTotal = estimateMessagesTokens(prepared) + estimateToolsTokens(fixture.tools);
    if (legacyTotal > fixture.maxPromptTokens * 0.5) {
      prepared = await compressor.compactWithFallback(prepared);
    }
    selectedTools = selectToolSchemas(fixture.tools, prepared).tools;
  } else {
    selectedTools = selectToolSchemas(fixture.tools, prepared).tools;
    let pressure = evaluateContextPressure({
      messageTokens: estimateMessagesTokens(prepared),
      toolTokens: estimateToolsTokens(selectedTools),
      maxPromptTokens: fixture.maxPromptTokens,
    });
    if (pressure.level !== 'normal') {
      prepared = compressor.compactToolPayloads(prepared);
      pressure = evaluateContextPressure({
        messageTokens: estimateMessagesTokens(prepared),
        toolTokens: estimateToolsTokens(selectedTools),
        maxPromptTokens: fixture.maxPromptTokens,
      });
    }
    if (pressure.level === 'semantic' || pressure.level === 'hard') {
      prepared = await compressor.compactWithFallback(prepared);
    }
  }

  await delay(FINAL_PROVIDER_DELAY_MS);
  const latencyMs = performance.now() - started;
  const flattened = prepared.map(message => typeof message.content === 'string' ? message.content : '').join('\n');
  const retainedMarkers = fixture.markers.filter(marker => flattened.includes(marker)).length;
  const finalPromptTokens = estimatePromptTokenBreakdown(prepared, selectedTools).totalEstimated;
  const nextActionRetained = flattened.includes(fixture.nextAction);
  const requiredToolAvailable = selectedTools.some(tool => tool.name === fixture.requiredTool);

  return {
    fixtureId: fixture.id,
    strategy,
    expectedTier: fixture.expectedTier,
    continuationSuccess: nextActionRetained && requiredToolAvailable,
    nextActionRetained,
    requiredTool: fixture.requiredTool,
    requiredToolAvailable,
    retainedMarkers,
    totalMarkers: fixture.markers.length,
    informationRetentionPercent: ratio(retainedMarkers, fixture.markers.length),
    evidenceReferenceRetained: flattened.includes(fixture.evidenceRef),
    finalPromptTokens,
    compactionTokens: summaryService.totalTokens,
    estimatedTotalTokenCost: finalPromptTokens + summaryService.totalTokens,
    summaryCalls: summaryService.calls,
    latencyMs: round(latencyMs),
    selectedTools: selectedTools.length,
    promptBudgetUtilizationPercent: ratio(finalPromptTokens, fixture.maxPromptTokens),
  };
}

class ControlledSummaryService {
  calls = 0;
  totalTokens = 0;

  constructor(private readonly delayMs: number) {}

  async chatStream(messages: Message[], _tools: unknown, callbacks: { onText?: (text: string) => void }) {
    this.calls += 1;
    await delay(this.delayMs);
    const input = messages.map(message => typeof message.content === 'string' ? message.content : '').join('\n');
    const markers = Array.from(new Set(input.match(/(?:GOAL|CONSTRAINT|FILE|EVIDENCE|FAILURE|NEXT)_[A-Za-z0-9_:/.-]+/g) || []));
    const summary = `<summary>\nTask continuation facts:\n${markers.map(marker => `- ${marker}`).join('\n')}\n</summary>`;
    const promptTokens = estimateMessagesTokens(messages);
    const completionTokens = estimateTokens(summary);
    this.totalTokens += promptTokens + completionTokens;
    callbacks?.onText?.(summary);
    return {
      content: summary,
      usage: { promptTokens, completionTokens, totalTokens: promptTokens + completionTokens },
    };
  }
}

function buildFixtures(): Fixture[] {
  const tools = benchmarkTools();
  const targetRatios = [
    { tier: 'normal', actualRatio: 0.4 },
    { tier: 'soft', actualRatio: 0.52 },
    { tier: 'semantic', actualRatio: 0.66 },
    { tier: 'hard', actualRatio: 0.78 },
  ];
  const fixtures: Fixture[] = [];

  for (let index = 0; index < 16; index += 1) {
    const id = `case-${String(index + 1).padStart(2, '0')}`;
    const key = id.replace('-', '_').toUpperCase();
    const goal = `GOAL_${key}`;
    const constraint = `CONSTRAINT_${key}`;
    const file = `FILE_${key}:/src/auth-${index + 1}.ts`;
    const evidence = `EVIDENCE_${key}://run-${index + 1}/tool-${index + 1}`;
    const failure = `FAILURE_${key}:DO_NOT_REPEAT_FULL_REPOSITORY_SCAN`;
    const next = `NEXT_${key}:RUN_FOCUSED_AUTH_TEST`;
    const markers = [goal, constraint, file, evidence, failure, next];
    const messages = fixtureMessages(index, markers);
    const selected = selectToolSchemas(tools, messages).tools;
    const actual = estimateMessagesTokens(messages) + estimateToolsTokens(selected);
    const target = targetRatios[index % targetRatios.length];
    const maxPromptTokens = Math.max(4_000, Math.ceil(actual / target.actualRatio));
    fixtures.push({
      id,
      messages,
      tools,
      maxPromptTokens,
      markers,
      nextAction: next,
      requiredTool: 'execute_shell',
      evidenceRef: evidence,
      expectedTier: target.tier,
    });
  }
  return fixtures;
}

function fixtureMessages(index: number, markers: string[]): Message[] {
  const [goal, constraint, file, evidence, failure, next] = markers;
  const messages: Message[] = [{
    role: 'system',
    content: 'You are a coding agent. Structured runtime state and evidence are authoritative.',
  }];
  for (let turn = 0; turn < 5; turn += 1) {
    messages.push({
      role: 'user',
      content: turn === 0
        ? `Fix authentication. ${goal} ${constraint}`
        : `Continue investigation turn ${turn}. ${'background '.repeat(50 + index * 2)}`,
    });
    messages.push({
      role: 'assistant',
      content: turn === 1 ? `Located owner file ${file}` : `Investigation progress ${turn}.`,
    });
  }
  messages.push({
    role: 'assistant',
    content: null,
    tool_calls: [{
      id: `tool-call-${index + 1}`,
      type: 'function',
      function: { name: 'execute_shell', arguments: JSON.stringify({ command: `test-${index + 1}` }) },
    }],
  });
  messages.push({
    role: 'tool',
    name: 'execute_shell',
    tool_call_id: `tool-call-${index + 1}`,
    content: index % 4 === 3
      ? `[tool_result_evidence]\nnode=tool-${index + 1}\nraw=${evidence}\nsummary=focused test evidence retained\noriginalChars=${40_000 + index}\n${'legacy unexternalized diagnostic output '.repeat(180 + index * 10)}`
      : `[tool_result_evidence]\nnode=tool-${index + 1}\nraw=${evidence}\nsummary=focused test evidence retained\noriginalChars=${40_000 + index}`,
  });
  messages.push({
    role: 'assistant',
    content: `${failure}\n${next}`,
  });
  messages.push({ role: 'user', content: 'Continue from the saved evidence and perform the next action.' });
  return messages;
}

function benchmarkTools(): ToolDefinition[] {
  const names = [
    'read_file', 'grep', 'glob', 'edit_file', 'write_file', 'execute_shell',
    'inspect_evidence', 'ingest_log', 'send_text', 'send_file', 'skill',
    'spawn_subagent', 'check_subagent', 'stop_subagent', 'resume_subagent', 'ask_parent',
    'engineer_task_run', 'engineer_task_status', 'engineer_task_cancel',
    'engineer_task_queue_status', 'engineer_task_requeue', 'codex_job_start',
    'codex_job_status', 'codex_job_cancel', 'codex_session_list',
    'reviewer_eval_prepare', 'reviewer_module_test', 'reviewer_xiaoba_cli_e2e',
    'analyze_log', 'inspect_pending_logs', 'run_inspector_batch', 'run_pending_log_batch',
  ];
  return names.map(name => ({
    name,
    description: `${name} ${'bounded repository capability with evidence and authorization semantics. '.repeat(10)}`,
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Workspace-relative path.' },
        input: { type: 'string', description: 'Focused task input.' },
        options: { type: 'object', description: 'Bounded optional controls.' },
      },
    },
  }));
}

function summarize(results: CaseResult[]) {
  const markerCount = results.reduce((sum, result) => sum + result.totalMarkers, 0);
  const retainedCount = results.reduce((sum, result) => sum + result.retainedMarkers, 0);
  return {
    samples: results.length,
    taskContinuationSuccessRate: ratio(results.filter(result => result.continuationSuccess).length, results.length),
    keyInformationRetentionRate: ratio(retainedCount, markerCount),
    evidenceReferenceRetentionRate: ratio(results.filter(result => result.evidenceReferenceRetained).length, results.length),
    requiredToolAvailabilityRate: ratio(results.filter(result => result.requiredToolAvailable).length, results.length),
    promptBudgetComplianceRate: ratio(results.filter(result => result.promptBudgetUtilizationPercent <= 100).length, results.length),
    promptBudgetUtilizationPercent: stats(results.map(result => result.promptBudgetUtilizationPercent)),
    estimatedTotalTokenCost: stats(results.map(result => result.estimatedTotalTokenCost)),
    finalPromptTokens: stats(results.map(result => result.finalPromptTokens)),
    latencyMs: stats(results.map(result => result.latencyMs)),
    summaryCalls: results.reduce((sum, result) => sum + result.summaryCalls, 0),
  };
}

function stats(values: number[]) {
  const meanValue = values.reduce((sum, value) => sum + value, 0) / Math.max(1, values.length);
  const variance = values.reduce((sum, value) => sum + ((value - meanValue) ** 2), 0) / Math.max(1, values.length);
  const sorted = [...values].sort((a, b) => a - b);
  return {
    mean: round(meanValue),
    standardDeviation: round(Math.sqrt(variance)),
    p50: percentile(sorted, 50),
    p95: percentile(sorted, 95),
    minimum: sorted[0] || 0,
    maximum: sorted[sorted.length - 1] || 0,
  };
}

function report(scorecard: any): string {
  return [
    '# Context Compression A/B',
    '',
    `- Run: ${scorecard.runId}`,
    `- Status: ${scorecard.status}`,
    `- Recommendation: ${scorecard.recommendation}`,
    `- Repeats: ${scorecard.repeats}`,
    `- Fixtures: ${scorecard.fixtures}`,
    '',
    '## Results',
    '',
    '| Metric | Legacy | Tiered | Delta |',
    '| --- | ---: | ---: | ---: |',
    `| Task continuation success | ${scorecard.baseline.taskContinuationSuccessRate}% | ${scorecard.candidate.taskContinuationSuccessRate}% | ${scorecard.deltas.continuationPercentagePoints} pp |`,
    `| Key information retention | ${scorecard.baseline.keyInformationRetentionRate}% | ${scorecard.candidate.keyInformationRetentionRate}% | ${scorecard.deltas.retentionPercentagePoints} pp |`,
    `| Evidence reference retention | ${scorecard.baseline.evidenceReferenceRetentionRate}% | ${scorecard.candidate.evidenceReferenceRetentionRate}% | - |`,
    `| Required-tool availability | ${scorecard.baseline.requiredToolAvailabilityRate}% | ${scorecard.candidate.requiredToolAvailabilityRate}% | - |`,
    `| Prompt-budget compliance | ${scorecard.baseline.promptBudgetComplianceRate}% | ${scorecard.candidate.promptBudgetComplianceRate}% | - |`,
    `| Estimated total token cost, mean | ${scorecard.baseline.estimatedTotalTokenCost.mean} | ${scorecard.candidate.estimatedTotalTokenCost.mean} | ${scorecard.deltas.estimatedTokenCostPercent}% |`,
    `| Controlled latency, mean | ${scorecard.baseline.latencyMs.mean} ms | ${scorecard.candidate.latencyMs.mean} ms | ${scorecard.deltas.latencyPercent}% |`,
    `| Summary calls | ${scorecard.baseline.summaryCalls} | ${scorecard.candidate.summaryCalls} | ${scorecard.deltas.summaryCalls} |`,
    '',
    '## Gates',
    '',
    ...Object.entries(scorecard.gates).map(([name, passed]) => `- ${passed ? 'PASS' : 'FAIL'} ${name}`),
    '',
    '## Claim Boundaries',
    '',
    ...scorecard.claimBoundaries.map((item: string) => `- ${item}`),
    '',
  ].join('\n');
}

function percentile(sorted: number[], target: number): number {
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil((target / 100) * sorted.length) - 1));
  return round(sorted[index] || 0);
}

function delay(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function ratio(numerator: number, denominator: number): number {
  return round((numerator / Math.max(1, denominator)) * 100);
}

function percent(delta: number, baseline: number): number {
  return round((delta / Math.max(1, baseline)) * 100);
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}

function clamp(value: number, minimum: number, maximum: number): number {
  if (!Number.isFinite(value)) return minimum;
  return Math.max(minimum, Math.min(maximum, Math.floor(value)));
}

function valueAfter(flag: string): string | undefined {
  const index = process.argv.indexOf(flag);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

main().catch(error => {
  console.error(`context_compression_ab: status=fail error=${error?.stack || error}`);
  process.exitCode = 1;
});
