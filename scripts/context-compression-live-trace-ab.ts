#!/usr/bin/env tsx
import 'dotenv/config';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { performance } from 'node:perf_hooks';
import { ContextCompressor } from '../src/core/context-compressor';
import { evaluateContextPressure } from '../src/core/context-pressure-policy';
import { estimateMessagesTokens } from '../src/core/token-estimator';
import { OpenAIProvider } from '../src/providers/openai-provider';
import { AnthropicProvider } from '../src/providers/anthropic-provider';
import { redactSensitiveText } from '../src/utils/privacy-redaction';
import type { Message } from '../src/types';
import type { ChatResponse } from '../src/types';
import { resolveOpenItemStates, selectCurrentOpenItem } from '../src/core/task-state-resolver';

type QuestionType = 'hard_constraint' | 'unfinished_item' | 'evidence_reference';
type Strategy = 'no_compression' | 'tiered_compression';

interface Usage {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
}

interface TraceFact {
  type: QuestionType;
  value: string;
}

interface TraceCase {
  id: string;
  sourceFileHash: string;
  sourceRows: number;
  messages: Message[];
  facts: Record<QuestionType, TraceFact>;
}

interface PreparedQuestion {
  prompt: string;
  expected: Record<QuestionType, string>;
}

interface CaseResult {
  caseId: string;
  strategy: Strategy;
  status: 'pass' | 'fail';
  sourceRows: number;
  beforeEstimatedTokens: number;
  finalEstimatedTokens: number;
  pressureBefore: string;
  pressureAfter: string;
  answers: Record<QuestionType, string | null>;
  expected: Record<QuestionType, string>;
  correctness: Record<QuestionType, boolean>;
  groundTruthPresence: Record<QuestionType, boolean>;
  qaUsage: Usage;
  compactionUsage: Usage;
  actualEndToEndUsage: Usage;
  qaLatencyMs: number;
  compactionLatencyMs: number;
  error?: string;
}

const root = process.cwd();
const startedAt = new Date().toISOString();
const runId = valueAfter('--run-id') || `context-compression-live-trace-${startedAt.replace(/[:.]/g, '-')}`;
const outDir = path.resolve(valueAfter('--out') || path.join(root, 'data', 'context-compression', runId));
const traceCount = clamp(Number(valueAfter('--traces') || 12), 3, 24);
const liveRequested = process.argv.includes('--live');
const SUMMARY_MAX_TOKENS = 700;
const QA_MAX_TOKENS = clamp(Number(valueAfter('--qa-max-tokens') || 4_096), 512, 8_192);
const QA_THINKING_MODE = valueAfter('--thinking') === 'disabled' ? 'disabled' : 'enabled';

async function main(): Promise<void> {
  fs.mkdirSync(outDir, { recursive: true });
  const providerConfig = resolveProviderConfig();
  const traces = selectTraceCases(traceCount);
  const preparation = {
    configured: providerConfig.configured,
    provider: providerConfig.provider,
    model: providerConfig.model,
    liveRequested,
    selectedTraces: traces.map(trace => ({ id: trace.id, sourceFileHash: trace.sourceFileHash, rows: trace.sourceRows })),
    costGuard: {
      traceCount,
      maximumCalls: traceCount * 2,
      qaCalls: traceCount * 2,
      compactionCalls: 0,
      maximumQaOutputTokens: QA_MAX_TOKENS,
      maximumSummaryOutputTokens: 0,
      qaThinkingMode: QA_THINKING_MODE,
      qaResponseFormat: 'json_object',
    },
  };
  if (!liveRequested || !providerConfig.configured || traces.length < traceCount) {
    const blockers = [
      ...(!liveRequested ? ['Explicit --live flag is required.'] : []),
      ...(!providerConfig.configured ? ['Configured XIAOBA provider credentials are missing.'] : []),
      ...(traces.length < traceCount ? [`Only ${traces.length}/${traceCount} eligible real traces were found.`] : []),
    ];
    writeScorecard({
      schemaVersion: 1,
      suite: 'context-compression-live-trace-ab',
      runId,
      status: 'blocked',
      startedAt,
      completedAt: new Date().toISOString(),
      ...preparation,
      blockers,
      cases: [],
    });
    return;
  }

  const questions = buildQuestions(traces);
  const results: CaseResult[] = [];
  for (let traceIndex = 0; traceIndex < traces.length; traceIndex += 1) {
    const trace = traces[traceIndex];
    const question = questions.get(trace.id)!;
    const order: Strategy[] = traceIndex % 2 === 0
      ? ['no_compression', 'tiered_compression']
      : ['tiered_compression', 'no_compression'];
    for (const strategy of order) {
      results.push(await runCase(trace, question, strategy, providerConfig));
    }
  }

  const baseline = summarize(results.filter(result => result.strategy === 'no_compression'));
  const candidate = summarize(results.filter(result => result.strategy === 'tiered_compression'));
  const pairedLatency = summarizePairedLatency(results);
  const gates = {
    allCallsSucceeded: results.every(result => result.status === 'pass'),
    hardConstraintNotWorse: candidate.hardConstraintAccuracy >= baseline.hardConstraintAccuracy,
    unfinishedItemNotWorse: candidate.unfinishedItemAccuracy >= baseline.unfinishedItemAccuracy,
    evidenceReferenceNotWorse: candidate.evidenceReferenceAccuracy >= baseline.evidenceReferenceAccuracy,
    candidateGroundTruthFullyPresent: Object.values(candidate.groundTruthPresence).every(value => value === 100),
    overallAccuracyAtLeast80: candidate.overallAccuracy >= 80,
    actualQaPromptTokensLower: candidate.qaUsage.promptTokens < baseline.qaUsage.promptTokens,
    meanLatencyRegressionAtMost10Percent: candidate.meanTotalLatencyMs <= baseline.meanTotalLatencyMs * 1.1,
    p95LatencyRegressionAtMost10Percent: candidate.p95TotalLatencyMs <= baseline.p95TotalLatencyMs * 1.1,
    pairedLatencyNotWorse: pairedLatency.candidateFaster >= pairedLatency.baselineFaster,
  };
  const passed = Object.values(gates).every(Boolean);
  const scorecard = {
    schemaVersion: 1,
    suite: 'context-compression-live-trace-ab',
    runId,
    status: passed ? 'pass' : 'fail',
    recommendation: passed ? 'eligible_for_bounded_canary' : 'hold_and_tune',
    startedAt,
    completedAt: new Date().toISOString(),
    ...preparation,
    productionTraffic: true,
    methodology: {
      traceSource: 'redacted data/sessions/*.jsonl records selected by deterministic fact extractors',
      questionFormat: 'three four-option questions answered in one strict JSON response',
      baseline: 'redacted real trace without context compression',
      candidate: 'same trace through lightweight payload compaction and deterministic Structured Task Capsule',
      usage: 'provider-reported final QA usage; the structured compactor makes no provider call',
    },
    baseline,
    candidate,
    deltas: {
      overallAccuracyPercentagePoints: round(candidate.overallAccuracy - baseline.overallAccuracy),
      actualQaPromptTokensPercent: percent(candidate.qaUsage.promptTokens - baseline.qaUsage.promptTokens, baseline.qaUsage.promptTokens),
      actualEndToEndTokensPercent: percent(candidate.actualEndToEndUsage.totalTokens - baseline.actualEndToEndUsage.totalTokens, baseline.actualEndToEndUsage.totalTokens),
      meanTotalLatencyPercent: percent(candidate.meanTotalLatencyMs - baseline.meanTotalLatencyMs, baseline.meanTotalLatencyMs),
      pairedLatency,
    },
    gates,
    claimBoundaries: [
      'Trace content is real project session history but is redacted before provider transmission.',
      'Ground truth is deterministically extracted from early/middle trace content and verified through multiple-choice association.',
      'This is a bounded live-provider sample and does not by itself establish population-level production quality.',
      'Provider-reported usage is authoritative for this run; prices are not inferred because endpoint pricing may differ.',
    ],
    cases: results,
  };
  writeScorecard(scorecard);
  if (!passed) process.exitCode = 1;
}

async function runCase(
  trace: TraceCase,
  question: PreparedQuestion,
  strategy: Strategy,
  providerConfig: ReturnType<typeof resolveProviderConfig>,
): Promise<CaseResult> {
  const baseMessages = cloneMessages(trace.messages);
  const questionMessage: Message = { role: 'user', content: question.prompt };
  const allMessages = [
    { role: 'system', content: 'Answer only from the supplied trace. Do not explain or reason aloud. Put the strict JSON object on the first line and output no prose.' } as Message,
    ...baseMessages,
    questionMessage,
  ];
  const beforeEstimatedTokens = estimateMessagesTokens(allMessages);
  const maxPromptTokens = Math.max(4_000, Math.ceil(beforeEstimatedTokens / 0.95));
  let prepared = allMessages;
  let pressure = evaluateContextPressure({ messageTokens: beforeEstimatedTokens, toolTokens: 0, maxPromptTokens });
  const pressureBefore = pressure.level;
  const summaryMeter = new MeteredSummaryProvider(createProvider(providerConfig, SUMMARY_MAX_TOKENS));

  try {
    if (strategy === 'tiered_compression') {
      const compressor = new ContextCompressor(summaryMeter as any, { maxContextTokens: maxPromptTokens });
      if (pressure.level !== 'normal') {
        prepared = compressor.compactToolPayloads(prepared);
        pressure = evaluateContextPressure({
          messageTokens: estimateMessagesTokens(prepared),
          toolTokens: 0,
          maxPromptTokens,
        });
      }
      if (pressure.level === 'semantic' || pressure.level === 'hard') {
        prepared = compressor.compactDeterministic(prepared, 'structured task capsule live replay');
        pressure = evaluateContextPressure({
          messageTokens: estimateMessagesTokens(prepared),
          toolTokens: 0,
          maxPromptTokens,
        });
      }
    }

    const qaProvider = createProvider(providerConfig, QA_MAX_TOKENS, true);
    const qaStarted = performance.now();
    const response = await qaProvider.chat(prepared);
    const qaLatencyMs = performance.now() - qaStarted;
    const answers = parseAnswers(String(response.content || ''));
    const qaUsage = normalizeUsage(response.usage);
    const answersParsed = Object.values(answers).every(answer => answer !== null);
    const correctness = {
      hard_constraint: answers.hard_constraint === question.expected.hard_constraint,
      unfinished_item: answers.unfinished_item === question.expected.unfinished_item,
      evidence_reference: answers.evidence_reference === question.expected.evidence_reference,
    };
    return {
      caseId: trace.id,
      strategy,
      status: answersParsed ? 'pass' : 'fail',
      sourceRows: trace.sourceRows,
      beforeEstimatedTokens,
      finalEstimatedTokens: estimateMessagesTokens(prepared),
      pressureBefore,
      pressureAfter: pressure.level,
      answers,
      expected: question.expected,
      correctness,
      groundTruthPresence: measureGroundTruthPresence(prepared, trace),
      qaUsage,
      compactionUsage: summaryMeter.usage,
      actualEndToEndUsage: addUsage(qaUsage, summaryMeter.usage),
      qaLatencyMs: round(qaLatencyMs),
      compactionLatencyMs: round(summaryMeter.latencyMs),
      ...(!answersParsed ? { error: 'QA_OUTPUT_TRUNCATED_OR_UNPARSABLE' } : {}),
    };
  } catch (error: any) {
    return {
      caseId: trace.id,
      strategy,
      status: 'fail',
      sourceRows: trace.sourceRows,
      beforeEstimatedTokens,
      finalEstimatedTokens: estimateMessagesTokens(prepared),
      pressureBefore,
      pressureAfter: pressure.level,
      answers: { hard_constraint: null, unfinished_item: null, evidence_reference: null },
      expected: question.expected,
      correctness: { hard_constraint: false, unfinished_item: false, evidence_reference: false },
      groundTruthPresence: measureGroundTruthPresence(prepared, trace),
      qaUsage: emptyUsage(),
      compactionUsage: summaryMeter.usage,
      actualEndToEndUsage: summaryMeter.usage,
      qaLatencyMs: 0,
      compactionLatencyMs: round(summaryMeter.latencyMs),
      error: String(error?.message || error).slice(0, 500),
    };
  }
}

class MeteredSummaryProvider {
  usage: Usage = emptyUsage();
  latencyMs = 0;

  constructor(private readonly provider: { chatStream: Function }) {}

  async chatStream(messages: Message[], tools?: unknown, callbacks?: unknown): Promise<ChatResponse> {
    const started = performance.now();
    const response = await this.provider.chatStream(messages, tools, callbacks);
    this.latencyMs += performance.now() - started;
    this.usage = addUsage(this.usage, normalizeUsage(response.usage));
    return response;
  }
}

function selectTraceCases(limit: number): TraceCase[] {
  const sessionDir = path.join(root, 'data', 'sessions');
  if (!fs.existsSync(sessionDir)) return [];
  const candidates: TraceCase[] = [];
  const files = fs.readdirSync(sessionDir)
    .filter(name => name.endsWith('.jsonl'))
    .map(name => ({ name, size: fs.statSync(path.join(sessionDir, name)).size }))
    .sort((a, b) => b.size - a.size);

  for (const file of files) {
    const rows = readJsonLines(path.join(sessionDir, file.name));
    if (rows.length < 10) continue;
    const messages = sanitizeMessages(rows).slice(0, 36);
    const factWindow = messages.slice(0, Math.max(1, Math.ceil(messages.length * 0.9)));
    const hard = extractLineFact(factWindow, /\b(?:must not|never|do not|forbidden|prohibited)\b|禁止|不得|不要/i);
    const currentOpenItem = selectCurrentOpenItem(resolveOpenItemStates(factWindow));
    const unfinished = currentOpenItem
      ? normalizeFact(currentOpenItem.value).slice(0, 220)
      : null;
    const evidence = extractEvidenceFact(factWindow);
    if (!hard || !unfinished || !evidence) continue;
    candidates.push({
      id: '',
      sourceFileHash: shortHash(file.name),
      sourceRows: rows.length,
      messages,
      facts: {
        hard_constraint: { type: 'hard_constraint', value: hard },
        unfinished_item: { type: 'unfinished_item', value: unfinished },
        evidence_reference: { type: 'evidence_reference', value: evidence },
      },
    });
  }
  return stratifiedSample(candidates, limit).map((candidate, index) => ({
    ...candidate,
    id: `trace-${String(index + 1).padStart(2, '0')}`,
  }));
}

function stratifiedSample(candidates: TraceCase[], limit: number): TraceCase[] {
  if (candidates.length <= limit) return candidates;
  const ordered = [...candidates].sort((a, b) => a.sourceRows - b.sourceRows || a.sourceFileHash.localeCompare(b.sourceFileHash));
  const selected: TraceCase[] = [];
  const used = new Set<number>();
  for (let index = 0; index < limit; index += 1) {
    const position = Math.round(index * (ordered.length - 1) / Math.max(1, limit - 1));
    if (!used.has(position)) {
      used.add(position);
      selected.push(ordered[position]);
    }
  }
  return selected;
}

function buildQuestions(traces: TraceCase[]): Map<string, PreparedQuestion> {
  const result = new Map<string, PreparedQuestion>();
  const types: QuestionType[] = ['hard_constraint', 'unfinished_item', 'evidence_reference'];
  for (let traceIndex = 0; traceIndex < traces.length; traceIndex += 1) {
    const trace = traces[traceIndex];
    const traceCorpus = normalizeFact(
      trace.messages.map(message => contentToStringForAudit(message.content)).join('\n'),
    );
    const expected = {} as Record<QuestionType, string>;
    const sections: string[] = [];
    for (let typeIndex = 0; typeIndex < types.length; typeIndex += 1) {
      const type = types[typeIndex];
      const correct = trace.facts[type].value;
      const distractors = traces
        .filter(item => item.id !== trace.id)
        .map(item => item.facts[type].value)
        .filter(value => value !== correct)
        .filter(value => !traceCorpus.includes(normalizeFact(value)))
        .slice(0, 3);
      while (distractors.length < 3) distractors.push(`NO_MATCH_${type}_${distractors.length + 1}`);
      const correctIndex = (traceIndex + typeIndex) % 4;
      const options = [...distractors];
      options.splice(correctIndex, 0, correct);
      const letters = ['A', 'B', 'C', 'D'];
      expected[type] = letters[correctIndex];
      sections.push([
        `${type}: Which option is explicitly supported by this trace?`,
        ...options.map((option, index) => `${letters[index]}. ${option}`),
      ].join('\n'));
    }
    result.set(trace.id, {
      expected,
      prompt: [
        'Replay questions:',
        ...sections,
        'Return exactly one JSON object: {"hard_constraint":"A|B|C|D","unfinished_item":"A|B|C|D","evidence_reference":"A|B|C|D"}',
      ].join('\n\n'),
    });
  }
  return result;
}

function extractLineFact(messages: Message[], pattern: RegExp): string | null {
  const preferred = messages.filter(message => message.role === 'user' || message.role === 'assistant');
  for (const message of preferred) {
    const content = typeof message.content === 'string' ? message.content : '';
    for (const rawLine of content.split(/\r?\n/)) {
      for (const rawSegment of rawLine.split(/(?<=[。！？.!?；;])\s*/)) {
        const segment = normalizeFact(rawSegment);
        const matchIndex = segment.search(pattern);
        if (matchIndex < 0) continue;
        const start = Math.max(0, matchIndex - 80);
        const bounded = segment.slice(start, start + 220).trim();
        if (bounded.length >= 12) return bounded;
      }
    }
  }
  return null;
}

function extractEvidenceFact(messages: Message[]): string | null {
  for (const message of messages) {
    if (message.role !== 'tool' || typeof message.content !== 'string') continue;
    const match = message.content.match(/^(?:raw|ledger|canvas)=([^\r\n]+)/mi);
    if (match?.[1]) return normalizeFact(match[1]).slice(0, 220);
  }
  return null;
}

function sanitizeMessages(rows: any[]): Message[] {
  return rows
    .filter(row => ['system', 'user', 'assistant', 'tool'].includes(row?.role))
    .map(row => ({
      role: row.role,
      content: typeof row.content === 'string' ? redactSensitiveText(row.content) : row.content ?? null,
      ...(row.name ? { name: String(row.name) } : {}),
      ...(row.tool_call_id ? { tool_call_id: String(row.tool_call_id) } : {}),
      ...(Array.isArray(row.tool_calls) ? {
        tool_calls: row.tool_calls.map((call: any) => ({
          id: String(call.id || ''),
          type: 'function' as const,
          function: {
            name: String(call.function?.name || ''),
            arguments: redactSensitiveText(String(call.function?.arguments || '{}')),
          },
        })),
      } : {}),
    })) as Message[];
}

function summarize(results: CaseResult[]) {
  const successful = results.filter(result => result.status === 'pass');
  const providerCompleted = results.filter(result => result.qaUsage.totalTokens > 0 || result.qaLatencyMs > 0);
  const accuracy = (type: QuestionType) => ratio(results.filter(result => result.correctness[type]).length, results.length);
  const qaUsage = providerCompleted.reduce((sum, result) => addUsage(sum, result.qaUsage), emptyUsage());
  const compactionUsage = results.reduce((sum, result) => addUsage(sum, result.compactionUsage), emptyUsage());
  const actualEndToEndUsage = results.reduce((sum, result) => addUsage(sum, result.actualEndToEndUsage), emptyUsage());
  const correctAnswers = results.reduce(
    (sum, result) => sum + Object.values(result.correctness).filter(Boolean).length,
    0,
  );
  const totalAnswers = results.length * 3;
  const totalLatencies = providerCompleted.map(result => result.qaLatencyMs + result.compactionLatencyMs);
  return {
    samples: results.length,
    successfulCalls: successful.length,
    providerCompletedCalls: providerCompleted.length,
    hardConstraintAccuracy: accuracy('hard_constraint'),
    unfinishedItemAccuracy: accuracy('unfinished_item'),
    evidenceReferenceAccuracy: accuracy('evidence_reference'),
    overallAccuracy: ratio(correctAnswers, totalAnswers),
    overallAccuracy95Ci: wilsonInterval(correctAnswers, totalAnswers),
    groundTruthPresence: {
      hardConstraint: ratio(results.filter(result => result.groundTruthPresence.hard_constraint).length, results.length),
      unfinishedItem: ratio(results.filter(result => result.groundTruthPresence.unfinished_item).length, results.length),
      evidenceReference: ratio(results.filter(result => result.groundTruthPresence.evidence_reference).length, results.length),
    },
    qaUsage,
    compactionUsage,
    actualEndToEndUsage,
    meanFinalEstimatedTokens: round(results.reduce((sum, result) => sum + result.finalEstimatedTokens, 0) / Math.max(1, results.length)),
    meanQaLatencyMs: round(providerCompleted.reduce((sum, result) => sum + result.qaLatencyMs, 0) / Math.max(1, providerCompleted.length)),
    meanCompactionLatencyMs: round(providerCompleted.reduce((sum, result) => sum + result.compactionLatencyMs, 0) / Math.max(1, providerCompleted.length)),
    meanTotalLatencyMs: round(providerCompleted.reduce((sum, result) => sum + result.qaLatencyMs + result.compactionLatencyMs, 0) / Math.max(1, providerCompleted.length)),
    p50TotalLatencyMs: percentile(totalLatencies, 50),
    p95TotalLatencyMs: percentile(totalLatencies, 95),
  };
}

function measureGroundTruthPresence(
  prepared: Message[],
  trace: TraceCase,
): Record<QuestionType, boolean> {
  let lastUserIndex = -1;
  prepared.forEach((message, index) => {
    if (message.role === 'user') lastUserIndex = index;
  });
  const contextOnly = prepared
    .filter((_message, index) => index !== lastUserIndex)
    .map(message => normalizeFact(contentToStringForAudit(message.content)))
    .join('\n');
  return {
    hard_constraint: contextOnly.includes(normalizeFact(trace.facts.hard_constraint.value)),
    unfinished_item: contextOnly.includes(normalizeFact(trace.facts.unfinished_item.value)),
    evidence_reference: contextOnly.includes(normalizeFact(trace.facts.evidence_reference.value)),
  };
}

function contentToStringForAudit(content: Message['content']): string {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content.map(block => block.type === 'text' ? block.text : '').join('');
}

function summarizePairedLatency(results: CaseResult[]) {
  const byCase = new Map<string, Partial<Record<Strategy, CaseResult>>>();
  for (const result of results) {
    const pair = byCase.get(result.caseId) || {};
    pair[result.strategy] = result;
    byCase.set(result.caseId, pair);
  }
  let candidateFaster = 0;
  let baselineFaster = 0;
  let ties = 0;
  for (const pair of byCase.values()) {
    const baseline = pair.no_compression;
    const candidate = pair.tiered_compression;
    if (!baseline || !candidate || baseline.status !== 'pass' || candidate.status !== 'pass') continue;
    if (candidate.qaLatencyMs < baseline.qaLatencyMs) candidateFaster += 1;
    else if (candidate.qaLatencyMs > baseline.qaLatencyMs) baselineFaster += 1;
    else ties += 1;
  }
  return { candidateFaster, baselineFaster, ties, comparablePairs: candidateFaster + baselineFaster + ties };
}

function percentile(values: number[], percentileRank: number): number {
  if (values.length === 0) return 0;
  const ordered = [...values].sort((a, b) => a - b);
  const index = (ordered.length - 1) * percentileRank / 100;
  const lower = Math.floor(index);
  const upper = Math.ceil(index);
  if (lower === upper) return round(ordered[lower]);
  return round(ordered[lower] + (ordered[upper] - ordered[lower]) * (index - lower));
}

function wilsonInterval(successes: number, total: number): { lower: number; upper: number } {
  if (total <= 0) return { lower: 0, upper: 0 };
  const z = 1.959963984540054;
  const observed = successes / total;
  const denominator = 1 + z * z / total;
  const centre = (observed + z * z / (2 * total)) / denominator;
  const margin = z * Math.sqrt((observed * (1 - observed) + z * z / (4 * total)) / total) / denominator;
  return { lower: round(Math.max(0, centre - margin) * 100), upper: round(Math.min(1, centre + margin) * 100) };
}

function resolveProviderConfig() {
  const provider = String(process.env.XIAOBA_LLM_PROVIDER || 'openai').trim().toLowerCase();
  const apiKey = String(process.env.XIAOBA_LLM_API_KEY || '').trim();
  const apiUrl = String(process.env.XIAOBA_LLM_API_BASE || (provider === 'anthropic' ? 'https://api.anthropic.com' : 'https://api.openai.com/v1')).trim();
  const model = String(process.env.XIAOBA_LLM_MODEL || (provider === 'anthropic' ? 'claude-3-5-haiku-latest' : 'gpt-4o-mini')).trim();
  return { provider, apiKey, apiUrl, model, configured: Boolean(apiKey && apiUrl && model) };
}

function createProvider(
  config: ReturnType<typeof resolveProviderConfig>,
  maxTokens: number,
  structuredQa = false,
): any {
  if (config.provider === 'anthropic') {
    return new AnthropicProvider({ apiKey: config.apiKey, apiUrl: config.apiUrl, model: config.model, maxTokens, temperature: 0 });
  }
  const isDeepSeek = /api\.deepseek\.com/i.test(config.apiUrl) || /^deepseek-v4-/i.test(config.model);
  return new OpenAIProvider({
    apiKey: config.apiKey,
    apiUrl: config.apiUrl,
    model: config.model,
    maxTokens,
    temperature: 0,
    ...(structuredQa ? { responseFormat: 'json_object' as const } : {}),
    ...(structuredQa && isDeepSeek ? { thinkingMode: QA_THINKING_MODE } : {}),
  });
}

function parseAnswers(content: string): Record<QuestionType, string | null> {
  const objectText = content.match(/\{[\s\S]*\}/)?.[0];
  if (!objectText) return { hard_constraint: null, unfinished_item: null, evidence_reference: null };
  try {
    const parsed = JSON.parse(objectText);
    return {
      hard_constraint: normalizeOption(parsed.hard_constraint),
      unfinished_item: normalizeOption(parsed.unfinished_item),
      evidence_reference: normalizeOption(parsed.evidence_reference),
    };
  } catch {
    return { hard_constraint: null, unfinished_item: null, evidence_reference: null };
  }
}

function normalizeOption(value: unknown): string | null {
  const match = String(value || '').toUpperCase().match(/[ABCD]/);
  return match?.[0] || null;
}

function readJsonLines(file: string): any[] {
  const rows: any[] = [];
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    if (!line.trim()) continue;
    try { rows.push(JSON.parse(line)); } catch { /* ignore malformed historical rows */ }
  }
  return rows;
}

function writeScorecard(scorecard: any): void {
  fs.writeFileSync(path.join(outDir, 'scorecard.json'), `${JSON.stringify(scorecard, null, 2)}\n`, 'utf8');
  fs.writeFileSync(path.join(outDir, 'report.md'), renderReport(scorecard), 'utf8');
  console.log(
    `context_compression_live_trace: status=${scorecard.status}`
    + ` provider=${scorecard.provider || 'unknown'}`
    + ` traces=${scorecard.selectedTraces?.length || 0}`
    + ` scorecard=${path.relative(root, path.join(outDir, 'scorecard.json'))}`,
  );
}

function renderReport(scorecard: any): string {
  const lines = [
    '# Context Compression Live Trace A/B', '',
    `- Run: ${scorecard.runId}`,
    `- Status: ${scorecard.status}`,
    `- Provider: ${scorecard.provider || 'unknown'}`,
    `- Model: ${scorecard.model || 'unknown'}`,
    `- Real traces: ${scorecard.selectedTraces?.length || 0}`, '',
  ];
  if (scorecard.blockers) lines.push(...scorecard.blockers.map((item: string) => `- Blocker: ${item}`), '');
  if (scorecard.baseline && scorecard.candidate) {
    lines.push(
      '| Metric | No compression | Tiered compression | Delta |',
      '| --- | ---: | ---: | ---: |',
      `| Overall answer accuracy | ${scorecard.baseline.overallAccuracy}% | ${scorecard.candidate.overallAccuracy}% | ${scorecard.deltas.overallAccuracyPercentagePoints} pp |`,
      `| Hard-constraint accuracy | ${scorecard.baseline.hardConstraintAccuracy}% | ${scorecard.candidate.hardConstraintAccuracy}% | - |`,
      `| Unfinished-item accuracy | ${scorecard.baseline.unfinishedItemAccuracy}% | ${scorecard.candidate.unfinishedItemAccuracy}% | - |`,
      `| Evidence-reference accuracy | ${scorecard.baseline.evidenceReferenceAccuracy}% | ${scorecard.candidate.evidenceReferenceAccuracy}% | - |`,
      `| Actual QA prompt tokens | ${scorecard.baseline.qaUsage.promptTokens} | ${scorecard.candidate.qaUsage.promptTokens} | ${scorecard.deltas.actualQaPromptTokensPercent}% |`,
      `| Actual end-to-end tokens | ${scorecard.baseline.actualEndToEndUsage.totalTokens} | ${scorecard.candidate.actualEndToEndUsage.totalTokens} | ${scorecard.deltas.actualEndToEndTokensPercent}% |`,
      `| Mean total latency | ${scorecard.baseline.meanTotalLatencyMs} ms | ${scorecard.candidate.meanTotalLatencyMs} ms | ${scorecard.deltas.meanTotalLatencyPercent}% |`,
      '', '## Gates', '',
      ...Object.entries(scorecard.gates).map(([name, passed]) => `- ${passed ? 'PASS' : 'FAIL'} ${name}`), '',
    );
  }
  return lines.join('\n');
}

function normalizeUsage(usage: any): Usage {
  const promptTokens = Math.max(0, Number(usage?.promptTokens || 0));
  const completionTokens = Math.max(0, Number(usage?.completionTokens || 0));
  return { promptTokens, completionTokens, totalTokens: Math.max(0, Number(usage?.totalTokens || promptTokens + completionTokens)) };
}

function addUsage(left: Usage, right: Usage): Usage {
  return {
    promptTokens: left.promptTokens + right.promptTokens,
    completionTokens: left.completionTokens + right.completionTokens,
    totalTokens: left.totalTokens + right.totalTokens,
  };
}

function emptyUsage(): Usage {
  return { promptTokens: 0, completionTokens: 0, totalTokens: 0 };
}

function normalizeFact(value: string): string {
  return value.replace(/\s+/g, ' ').replace(/^[\s>*#-]+/, '').trim();
}

function cloneMessages(messages: Message[]): Message[] {
  return messages.map(message => ({
    ...message,
    tool_calls: message.tool_calls?.map(call => ({ ...call, function: { ...call.function } })),
  }));
}

function shortHash(value: string): string {
  let hash = 2166136261;
  for (const char of value) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
  return (hash >>> 0).toString(16).padStart(8, '0');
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
  console.error(`context_compression_live_trace: status=fail error=${error?.stack || error}`);
  process.exitCode = 1;
});
