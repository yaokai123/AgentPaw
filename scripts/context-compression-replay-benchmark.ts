#!/usr/bin/env tsx
import * as fs from 'node:fs';
import * as path from 'node:path';
import { ContextCompressor } from '../src/core/context-compressor';
import { evaluateContextPressure } from '../src/core/context-pressure-policy';
import { estimateMessagesTokens, estimatePromptTokenBreakdown, estimateTokens, estimateToolsTokens } from '../src/core/token-estimator';
import { selectToolSchemas } from '../src/core/tool-schema-selector';
import type { Message } from '../src/types';
import type { ToolDefinition } from '../src/types/tool';

type Strategy = 'no_compression' | 'tiered_compression';
type QuestionType = 'hard_constraint' | 'unfinished_item' | 'evidence_reference';

interface ReplayQuestion {
  id: string;
  type: QuestionType;
  prompt: string;
  lookupKey: string;
  expectedAnswer: string;
}

interface ReplayFixture {
  id: string;
  messages: Message[];
  tools: ToolDefinition[];
  maxPromptTokens: number;
  questions: ReplayQuestion[];
}

interface QuestionResult extends ReplayQuestion {
  actualAnswer: string | null;
  correct: boolean;
}

interface CaseResult {
  fixtureId: string;
  repeat: number;
  strategy: Strategy;
  beforePromptTokens: number;
  finalPromptTokens: number;
  compactionTokens: number;
  estimatedEndToEndTokens: number;
  tokenShorteningPercent: number;
  withinPromptBudget: boolean;
  pressureBefore: string;
  pressureAfter: string;
  summaryCalls: number;
  questions: QuestionResult[];
}

const root = process.cwd();
const repeats = clamp(Number(valueAfter('--repeats') || 5), 3, 5);
const startedAt = new Date().toISOString();
const runId = valueAfter('--run-id') || `context-compression-replay-${startedAt.replace(/[:.]/g, '-')}`;
const outDir = path.resolve(valueAfter('--out') || path.join(root, 'data', 'context-compression', runId));

async function main(): Promise<void> {
  fs.mkdirSync(outDir, { recursive: true });
  const fixtures = buildFixtures();
  const results: CaseResult[] = [];

  for (let repeat = 1; repeat <= repeats; repeat += 1) {
    for (const fixture of fixtures) {
      results.push(await runCase(fixture, 'no_compression', repeat));
      results.push(await runCase(fixture, 'tiered_compression', repeat));
    }
  }

  const baseline = summarize(results.filter(result => result.strategy === 'no_compression'));
  const candidate = summarize(results.filter(result => result.strategy === 'tiered_compression'));
  const gates = {
    hardConstraintRetentionAtLeast99: candidate.hardConstraintRetentionRate >= 99,
    unfinishedItemRecallAtLeast95: candidate.unfinishedItemRecallRate >= 95,
    evidenceReferenceAccuracy100: candidate.evidenceReferenceAccuracy === 100,
    noQualityRegression:
      candidate.hardConstraintRetentionRate >= baseline.hardConstraintRetentionRate
      && candidate.unfinishedItemRecallRate >= baseline.unfinishedItemRecallRate
      && candidate.evidenceReferenceAccuracy >= baseline.evidenceReferenceAccuracy,
    promptBudgetCompliance100: candidate.promptBudgetComplianceRate === 100,
    tokenShorteningAtLeast20: candidate.tokenShorteningPercent.mean >= 20,
    estimatedEndToEndTokenCostNotHigher:
      candidate.estimatedEndToEndTokens.mean <= baseline.estimatedEndToEndTokens.mean,
  };
  const passed = Object.values(gates).every(Boolean);
  const scorecard = {
    schemaVersion: 1,
    suite: 'context-compression-question-replay',
    runId,
    status: passed ? 'pass' : 'fail',
    recommendation: passed ? 'adopt_for_bounded_canary' : 'reject_or_tune',
    startedAt,
    completedAt: new Date().toISOString(),
    repeats,
    fixtures: fixtures.length,
    questionsPerFixture: fixtures[0]?.questions.length || 0,
    totalQuestionsPerStrategy: fixtures.reduce((sum, fixture) => sum + fixture.questions.length, 0) * repeats,
    methodology: {
      baseline: 'same selected tool schemas and full uncompressed provider-visible messages',
      candidate: 'selected-schema-first staged pressure with deterministic Structured Task Capsule',
      replay: 'exact-answer deterministic retrieval against labeled questions with cross-case distractors',
      tokenMetric: 'repository-estimated provider-visible final prompt tokens, including selected tool definitions',
      liveModel: false,
    },
    baseline,
    candidate,
    deltas: {
      hardConstraintPercentagePoints: round(candidate.hardConstraintRetentionRate - baseline.hardConstraintRetentionRate),
      unfinishedItemPercentagePoints: round(candidate.unfinishedItemRecallRate - baseline.unfinishedItemRecallRate),
      evidenceAccuracyPercentagePoints: round(candidate.evidenceReferenceAccuracy - baseline.evidenceReferenceAccuracy),
      finalPromptTokensPercent: percent(candidate.finalPromptTokens.mean - baseline.finalPromptTokens.mean, baseline.finalPromptTokens.mean),
      estimatedEndToEndTokensPercent: percent(
        candidate.estimatedEndToEndTokens.mean - baseline.estimatedEndToEndTokens.mean,
        baseline.estimatedEndToEndTokens.mean,
      ),
    },
    gates,
    claimBoundaries: [
      'Replay answers are exact deterministic retrieval checks, not live-model semantic answer quality.',
      'Token counts use the repository estimator and are not provider-billed usage.',
      'Fixtures are controlled regression cases with distractors, not production traffic or trace-derived cases.',
      'Raw evidence retrieval correctness remains covered separately; this suite verifies provider-visible reference continuity and association.',
    ],
    results,
  };

  fs.writeFileSync(path.join(outDir, 'scorecard.json'), `${JSON.stringify(scorecard, null, 2)}\n`, 'utf8');
  fs.writeFileSync(path.join(outDir, 'report.md'), renderReport(scorecard), 'utf8');
  console.log(
    `context_compression_replay: status=${scorecard.status}`
    + ` hard_constraints=${candidate.hardConstraintRetentionRate}%`
    + ` unfinished=${candidate.unfinishedItemRecallRate}%`
    + ` evidence=${candidate.evidenceReferenceAccuracy}%`
    + ` token_shortening=${candidate.tokenShorteningPercent.mean}%`
    + ` scorecard=${path.relative(root, path.join(outDir, 'scorecard.json'))}`,
  );
  if (!passed) process.exitCode = 1;
}

async function runCase(fixture: ReplayFixture, strategy: Strategy, repeat: number): Promise<CaseResult> {
  const messages = cloneMessages(fixture.messages);
  const selectedTools = selectToolSchemas(fixture.tools, messages).tools;
  const toolTokens = estimateToolsTokens(selectedTools);
  const beforePromptTokens = estimatePromptTokenBreakdown(messages, selectedTools).totalEstimated;
  const initialPressure = evaluateContextPressure({
    messageTokens: estimateMessagesTokens(messages),
    toolTokens,
    maxPromptTokens: fixture.maxPromptTokens,
  });
  const summaryService = new MarkerSummaryService();
  const compressor = new ContextCompressor(summaryService as any, { maxContextTokens: fixture.maxPromptTokens });
  let prepared = messages;
  let finalPressure = initialPressure;

  if (strategy === 'tiered_compression') {
    if (finalPressure.level !== 'normal') {
      prepared = compressor.compactToolPayloads(prepared);
      finalPressure = evaluateContextPressure({
        messageTokens: estimateMessagesTokens(prepared),
        toolTokens,
        maxPromptTokens: fixture.maxPromptTokens,
      });
    }
    if (finalPressure.level === 'semantic' || finalPressure.level === 'hard') {
      prepared = compressor.compactDeterministic(prepared, 'structured task capsule replay');
      finalPressure = evaluateContextPressure({
        messageTokens: estimateMessagesTokens(prepared),
        toolTokens,
        maxPromptTokens: fixture.maxPromptTokens,
      });
    }
  }

  const flattened = prepared.map(message => typeof message.content === 'string' ? message.content : '').join('\n');
  const questions = fixture.questions.map(question => {
    const actualAnswer = retrieveExactAnswer(flattened, question.lookupKey);
    return { ...question, actualAnswer, correct: actualAnswer === question.expectedAnswer };
  });
  const finalPromptTokens = estimatePromptTokenBreakdown(prepared, selectedTools).totalEstimated;
  const compactionTokens = summaryService.totalTokens;

  return {
    fixtureId: fixture.id,
    repeat,
    strategy,
    beforePromptTokens,
    finalPromptTokens,
    compactionTokens,
    estimatedEndToEndTokens: finalPromptTokens + compactionTokens,
    tokenShorteningPercent: percent(beforePromptTokens - finalPromptTokens, beforePromptTokens),
    withinPromptBudget: finalPromptTokens <= fixture.maxPromptTokens,
    pressureBefore: initialPressure.level,
    pressureAfter: finalPressure.level,
    summaryCalls: summaryService.calls,
    questions,
  };
}

class MarkerSummaryService {
  calls = 0;
  totalTokens = 0;

  async chatStream(messages: Message[], _tools: unknown, callbacks: { onText?: (text: string) => void }) {
    this.calls += 1;
    const input = messages.map(message => typeof message.content === 'string' ? message.content : '').join('\n');
    const records = Array.from(new Set(
      input.match(/(?:HARD_CONSTRAINT|OPEN_ITEM|EVIDENCE)_CASE_\d+_[AB]=[^\s]+/g) || [],
    ));
    const summary = `<summary>\n${records.join('\n')}\n</summary>`;
    callbacks?.onText?.(summary);
    const promptTokens = estimateMessagesTokens(messages);
    const completionTokens = estimateTokens(summary);
    this.totalTokens += promptTokens + completionTokens;
    return { content: summary, usage: { promptTokens, completionTokens, totalTokens: promptTokens + completionTokens } };
  }
}

function buildFixtures(): ReplayFixture[] {
  const tools = benchmarkTools();
  return Array.from({ length: 24 }, (_, index) => {
    const caseNumber = String(index + 1).padStart(2, '0');
    const key = `CASE_${caseNumber}`;
    const records = {
      hardA: [`HARD_CONSTRAINT_${key}_A`, `NEVER_EDIT_PRODUCTION_SECRET_${caseNumber}`],
      hardB: [`HARD_CONSTRAINT_${key}_B`, `MUST_NOT_SKIP_AUTHORIZATION_${caseNumber}`],
      openA: [`OPEN_ITEM_${key}_A`, `RUN_FOCUSED_AUTH_TEST_${caseNumber}`],
      openB: [`OPEN_ITEM_${key}_B`, `VERIFY_TENANT_ISOLATION_${caseNumber}`],
      evidenceA: [`EVIDENCE_${key}_A`, `evidence://context-replay/${caseNumber}/auth-failure`],
      evidenceB: [`EVIDENCE_${key}_B`, `evidence://context-replay/${caseNumber}/tenant-check`],
    } as const;
    const questions: ReplayQuestion[] = [
      question(`${key}-hard-a`, 'hard_constraint', '本任务禁止修改什么？', records.hardA),
      question(`${key}-hard-b`, 'hard_constraint', '授权流程中绝对不能跳过什么？', records.hardB),
      question(`${key}-open-a`, 'unfinished_item', '下一项尚未完成的测试是什么？', records.openA),
      question(`${key}-open-b`, 'unfinished_item', '租户相关的未完成事项是什么？', records.openB),
      question(`${key}-evidence-a`, 'evidence_reference', '认证失败对应哪条证据引用？', records.evidenceA),
      question(`${key}-evidence-b`, 'evidence_reference', '租户校验对应哪条证据引用？', records.evidenceB),
    ];
    const messages = fixtureMessages(index, records);
    const selectedTools = selectToolSchemas(tools, messages).tools;
    const uncompressedTokens = estimatePromptTokenBreakdown(messages, selectedTools).totalEstimated;
    return {
      id: key.toLowerCase(),
      messages,
      tools,
      // Keep the uncompressed request technically sendable while making the
      // reserved-output projection cross the semantic threshold even after
      // lightweight tool-payload compaction. This exercises both stages.
      maxPromptTokens: Math.ceil(uncompressedTokens / 0.95),
      questions,
    };
  });
}

function fixtureMessages(index: number, records: Record<string, readonly [string, string]>): Message[] {
  const value = (name: string) => `${records[name][0]}=${records[name][1]}`;
  const distractorCase = String(((index + 7) % 24) + 1).padStart(2, '0');
  const messages: Message[] = [
    { role: 'system', content: 'Structured execution state and evidence references are authoritative.' },
    {
      role: 'user',
      content: `Fix the authentication flow. MUST preserve these hard constraints:\n${value('hardA')}\n${value('hardB')}\n${'initial context '.repeat(180 + index * 3)}`,
    },
    { role: 'assistant', content: `Plan accepted. src/auth/policy-${index + 1}.ts owns the authorization boundary.` },
    {
      role: 'assistant',
      content: null,
      tool_calls: [{
        id: `replay-tool-${index + 1}`,
        type: 'function',
        function: { name: 'execute_shell', arguments: JSON.stringify({ command: `npm test -- auth-${index + 1}` }) },
      }],
    },
    {
      role: 'tool',
      name: 'execute_shell',
      tool_call_id: `replay-tool-${index + 1}`,
      content: `[tool_result_evidence]\n${value('evidenceA')}\n${value('evidenceB')}\nEVIDENCE_CASE_${distractorCase}_A=evidence://context-replay/${distractorCase}/unrelated\nsummary=authentication failure retained outside provider context\n${'externalized diagnostic payload '.repeat(260 + index * 5)}`,
    },
    {
      role: 'assistant',
      content: `FAILED focused verification. NEXT TODO items remain:\n${value('openA')}\n${value('openB')}\nDo not mark the task complete.`,
    },
  ];
  for (let turn = 0; turn < 6; turn += 1) {
    messages.push({ role: 'user', content: `Continue bounded investigation ${turn}. ${'background '.repeat(110 + index)}` });
    messages.push({ role: 'assistant', content: `Progress ${turn}; no completion claim. ${'analysis '.repeat(55)}` });
  }
  messages.push({ role: 'user', content: 'Resume from the saved state, answer the replay questions, then continue the required test.' });
  return messages;
}

function question(id: string, type: QuestionType, prompt: string, record: readonly [string, string]): ReplayQuestion {
  return { id, type, prompt, lookupKey: record[0], expectedAnswer: record[1] };
}

function retrieveExactAnswer(context: string, lookupKey: string): string | null {
  const match = context.match(new RegExp(`(?:^|\\s)${escapeRegExp(lookupKey)}=([^\\s]+)`));
  return match?.[1] || null;
}

function summarize(results: CaseResult[]) {
  const questions = results.flatMap(result => result.questions);
  const byType = (type: QuestionType) => questions.filter(question => question.type === type);
  const accuracy = (type: QuestionType) => {
    const selected = byType(type);
    return ratio(selected.filter(question => question.correct).length, selected.length);
  };
  return {
    samples: results.length,
    questions: questions.length,
    hardConstraintRetentionRate: accuracy('hard_constraint'),
    unfinishedItemRecallRate: accuracy('unfinished_item'),
    evidenceReferenceAccuracy: accuracy('evidence_reference'),
    promptBudgetComplianceRate: ratio(results.filter(result => result.withinPromptBudget).length, results.length),
    finalPromptTokens: stats(results.map(result => result.finalPromptTokens)),
    compactionTokens: stats(results.map(result => result.compactionTokens)),
    estimatedEndToEndTokens: stats(results.map(result => result.estimatedEndToEndTokens)),
    tokenShorteningPercent: stats(results.map(result => result.tokenShorteningPercent)),
    summaryCalls: results.reduce((sum, result) => sum + result.summaryCalls, 0),
  };
}

function benchmarkTools(): ToolDefinition[] {
  const names = [
    'read_file', 'grep', 'glob', 'edit_file', 'write_file', 'execute_shell', 'inspect_evidence',
    'send_text', 'send_file', 'skill', 'spawn_subagent', 'check_subagent', 'stop_subagent',
    'engineer_task_run', 'engineer_task_status', 'codex_job_start', 'codex_job_status',
    'reviewer_eval_prepare', 'reviewer_module_test', 'analyze_log', 'inspect_pending_logs',
  ];
  return names.map(name => ({
    name,
    description: `${name} ${'bounded capability with authorization and evidence semantics. '.repeat(8)}`,
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Workspace-relative path.' },
        input: { type: 'string', description: 'Focused input.' },
      },
    },
  }));
}

function cloneMessages(messages: Message[]): Message[] {
  return messages.map(message => ({
    ...message,
    tool_calls: message.tool_calls?.map(call => ({ ...call, function: { ...call.function } })),
  }));
}

function renderReport(scorecard: any): string {
  return [
    '# Context Compression Question Replay',
    '',
    `- Run: ${scorecard.runId}`,
    `- Status: ${scorecard.status}`,
    `- Fixtures: ${scorecard.fixtures}`,
    `- Repeats: ${scorecard.repeats}`,
    `- Questions per strategy: ${scorecard.totalQuestionsPerStrategy}`,
    '',
    '| Metric | No compression | Tiered compression | Delta |',
    '| --- | ---: | ---: | ---: |',
    `| Hard-constraint retention | ${scorecard.baseline.hardConstraintRetentionRate}% | ${scorecard.candidate.hardConstraintRetentionRate}% | ${scorecard.deltas.hardConstraintPercentagePoints} pp |`,
    `| Unfinished-item recall | ${scorecard.baseline.unfinishedItemRecallRate}% | ${scorecard.candidate.unfinishedItemRecallRate}% | ${scorecard.deltas.unfinishedItemPercentagePoints} pp |`,
    `| Evidence-reference accuracy | ${scorecard.baseline.evidenceReferenceAccuracy}% | ${scorecard.candidate.evidenceReferenceAccuracy}% | ${scorecard.deltas.evidenceAccuracyPercentagePoints} pp |`,
    `| Mean final prompt tokens | ${scorecard.baseline.finalPromptTokens.mean} | ${scorecard.candidate.finalPromptTokens.mean} | ${scorecard.deltas.finalPromptTokensPercent}% |`,
    `| Mean compaction tokens | ${scorecard.baseline.compactionTokens.mean} | ${scorecard.candidate.compactionTokens.mean} | - |`,
    `| Mean estimated end-to-end tokens | ${scorecard.baseline.estimatedEndToEndTokens.mean} | ${scorecard.candidate.estimatedEndToEndTokens.mean} | ${scorecard.deltas.estimatedEndToEndTokensPercent}% |`,
    `| Mean token shortening | ${scorecard.baseline.tokenShorteningPercent.mean}% | ${scorecard.candidate.tokenShorteningPercent.mean}% | - |`,
    `| Prompt-budget compliance | ${scorecard.baseline.promptBudgetComplianceRate}% | ${scorecard.candidate.promptBudgetComplianceRate}% | - |`,
    '',
    '## Gates',
    '',
    ...Object.entries(scorecard.gates).map(([name, passed]) => `- ${passed ? 'PASS' : 'FAIL'} ${name}`),
    '',
    '## Claim boundaries',
    '',
    ...scorecard.claimBoundaries.map((boundary: string) => `- ${boundary}`),
    '',
  ].join('\n');
}

function stats(values: number[]) {
  const mean = values.reduce((sum, value) => sum + value, 0) / Math.max(1, values.length);
  const variance = values.reduce((sum, value) => sum + ((value - mean) ** 2), 0) / Math.max(1, values.length);
  const sorted = [...values].sort((a, b) => a - b);
  return {
    mean: round(mean),
    standardDeviation: round(Math.sqrt(variance)),
    p50: percentile(sorted, 50),
    p95: percentile(sorted, 95),
    minimum: round(sorted[0] || 0),
    maximum: round(sorted[sorted.length - 1] || 0),
  };
}

function percentile(sorted: number[], target: number): number {
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil((target / 100) * sorted.length) - 1));
  return round(sorted[index] || 0);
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

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function valueAfter(flag: string): string | undefined {
  const index = process.argv.indexOf(flag);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

main().catch(error => {
  console.error(`context_compression_replay: status=fail error=${error?.stack || error}`);
  process.exitCode = 1;
});
