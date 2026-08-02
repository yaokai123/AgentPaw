#!/usr/bin/env tsx
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { performance } from 'node:perf_hooks';
import { AgentSession } from '../src/core/agent-session';
import type { ChatResponse, Message } from '../src/types';
import type { Tool, ToolDefinition, ToolEvidenceReference } from '../src/types/tool';
import { ToolManager } from '../src/tools/tool-manager';
import { Logger } from '../src/utils/logger';
import { closeRuntimeResources } from '../src/utils/runtime-resource-manager';

type BenchmarkOptions = {
  concurrencyLevels: number[];
  tasksPerLevel: number;
  repeats: number;
  providerDelayMs: number;
  toolDelayMs: number;
  payloadChars: number;
  maxMsPerLevel: number;
  outDir: string;
  required: boolean;
};

type TaskResult = {
  taskId: string;
  durationMs: number;
  ok: boolean;
  error?: string;
  providerCalls: number;
  toolExecutions: number;
  evidenceComplete: boolean;
  evidenceReference?: ToolEvidenceReference;
};

const originalCwd = process.cwd();
const originalEnv = { ...process.env };
const startedAt = new Date().toISOString();
const options = parseArgs(process.argv.slice(2));
const runId = `agent-session-load-${startedAt.replace(/[:.]/g, '-')}-${randomId()}`;
const runDir = path.resolve(options.outDir, runId);
const workspaceDir = path.join(runDir, 'workspace');
const evidenceRoot = path.join(workspaceDir, 'data', 'evidence');

async function main(): Promise<void> {
  fs.mkdirSync(workspaceDir, { recursive: true });
  process.chdir(workspaceDir);
  process.env.XIAOBA_STATE_BACKEND = 'local';
  process.env.XIAOBA_SESSION_BACKEND = 'filesystem';
  process.env.XIAOBA_TASK_BACKEND = 'filesystem';
  process.env.XIAOBA_REQUIRE_DISTRIBUTED_STATE = 'false';
  process.env.XIAOBA_EVIDENCE_BACKEND = 'filesystem';
  process.env.XIAOBA_EVIDENCE_ROOT = evidenceRoot;
  process.env.XIAOBA_TOOL_EVIDENCE = '1';
  process.env.XIAOBA_EVIDENCE_MYSQL_ENABLED = '0';
  process.env.XIAOBA_MEMORY_MYSQL_ENABLED = '0';
  process.env.XIAOBA_COST_BACKEND = 'jsonl';
  process.env.XIAOBA_COST_LOG_ROOT = path.join(workspaceDir, 'data', 'cost-events');
  process.env.XIAOBA_CONTEXT_GENERATIVE_COMPRESSION_ENABLED = 'false';
  Logger.setSilentMode(true);

  const levels = [];
  for (const concurrency of options.concurrencyLevels) {
    const level = await runLevel(concurrency);
    levels.push(level);
    console.log(
      `agent_session_load_level: concurrency=${concurrency}`
      + ` completed=${level.completedTasks}/${level.totalTasks}`
      + ` throughput=${level.throughputTasksPerSecond}`
      + ` p95_ms=${level.p95LatencyMs}`
      + ` p99_ms=${level.p99LatencyMs}`
      + ` errors=${level.errorCount}`
      + ` duplicates=${level.duplicateToolExecutions}`
      + ` evidence=${level.evidenceCompleteTasks}/${level.totalTasks}`,
    );
  }

  const status = levels.every(level => level.status === 'pass') ? 'pass' : 'fail';
  const report = {
    schemaVersion: 1,
    suite: 'agent-session-e2e-load',
    runId,
    status,
    startedAt,
    completedAt: new Date().toISOString(),
    environment: {
      platform: process.platform,
      release: os.release(),
      arch: process.arch,
      node: process.version,
      cpuModel: os.cpus()[0]?.model || 'unknown',
      logicalCpus: os.cpus().length,
      totalMemoryBytes: os.totalmem(),
    },
    configuration: options,
    path: 'AgentSession -> ProviderStub -> ConversationRunner -> ToolManager -> EvidenceStore',
    levels,
    gates: {
      allTasksCompleted: levels.every(level => level.completedTasks === level.totalTasks),
      zeroErrors: levels.every(level => level.errorCount === 0),
      zeroDuplicateToolExecutions: levels.every(level => level.duplicateToolExecutions === 0),
      evidenceCompleteness100Percent: levels.every(level => level.evidenceCompletenessPercent === 100),
    },
    claimBoundaries: [
      'Provider calls are deterministic local stubs; no remote model or network latency is included.',
      'The benchmark uses the real AgentSession, ConversationRunner, ToolManager, session logging, and filesystem EvidenceStore paths.',
      'Every task uses a unique session id, so this lane measures parallel independent turns rather than same-session lease contention.',
      'Throughput and latency apply only to this machine, payload size, delays, and named benchmark configuration.',
      'Evidence completeness requires raw, ledger, and canvas references to exist for the recorded tool result.',
    ],
  };

  const reportJsonPath = path.join(runDir, 'report.json');
  const reportMdPath = path.join(runDir, 'report.md');
  fs.writeFileSync(reportJsonPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
  fs.writeFileSync(reportMdPath, renderMarkdown(report), 'utf8');

  console.log(
    `agent_session_load: status=${status}`
    + ` run_id=${runId}`
    + ` report=${path.relative(originalCwd, reportJsonPath)}`,
  );
  if (status !== 'pass' && options.required) process.exitCode = 1;
}

async function runLevel(concurrency: number) {
  const taskExecutions = new Map<string, number>();
  const tool = createBenchmarkTool(taskExecutions);
  const results: TaskResult[] = [];
  const levelStarted = performance.now();

  for (let repeat = 1; repeat <= options.repeats; repeat += 1) {
    const repeatResults = await runPool(options.tasksPerLevel, concurrency, index => (
      runTask({ concurrency, repeat, index: index + 1, tool, taskExecutions })
    ));
    results.push(...repeatResults);
  }

  const elapsedMs = performance.now() - levelStarted;
  const durations = results.map(result => result.durationMs);
  const duplicateToolExecutions = Array.from(taskExecutions.values())
    .reduce((sum, count) => sum + Math.max(0, count - 1), 0);
  const completedTasks = results.filter(result => result.ok).length;
  const evidenceCompleteTasks = results.filter(result => result.evidenceComplete).length;
  const errorCount = results.length - completedTasks;
  const timedOut = elapsedMs > options.maxMsPerLevel;
  const status = !timedOut
    && errorCount === 0
    && duplicateToolExecutions === 0
    && evidenceCompleteTasks === results.length
    ? 'pass' as const
    : 'fail' as const;

  return {
    concurrency,
    status,
    repeats: options.repeats,
    tasksPerRepeat: options.tasksPerLevel,
    totalTasks: results.length,
    completedTasks,
    elapsedMs: round(elapsedMs),
    throughputTasksPerSecond: round(results.length / (elapsedMs / 1000)),
    p50LatencyMs: percentile(durations, 50),
    p95LatencyMs: percentile(durations, 95),
    p99LatencyMs: percentile(durations, 99),
    errorCount,
    errorRatePercent: percent(errorCount, results.length),
    expectedToolExecutions: results.length,
    actualToolExecutions: Array.from(taskExecutions.values()).reduce((sum, count) => sum + count, 0),
    duplicateToolExecutions,
    duplicateToolExecutionRatePercent: percent(duplicateToolExecutions, results.length),
    evidenceCompleteTasks,
    evidenceCompletenessPercent: percent(evidenceCompleteTasks, results.length),
    providerCalls: results.reduce((sum, result) => sum + result.providerCalls, 0),
    timedOut,
    errors: results.filter(result => !result.ok).slice(0, 10).map(result => ({
      taskId: result.taskId,
      error: result.error,
      providerCalls: result.providerCalls,
      toolExecutions: result.toolExecutions,
      evidenceComplete: result.evidenceComplete,
    })),
  };
}

async function runTask(input: {
  concurrency: number;
  repeat: number;
  index: number;
  tool: Tool;
  taskExecutions: Map<string, number>;
}): Promise<TaskResult> {
  const taskId = `c${input.concurrency}-r${input.repeat}-t${input.index}`;
  const provider = new BenchmarkProvider(taskId, options.providerDelayMs);
  const toolManager = new ToolManager(workspaceDir, {}, [input.tool]);
  const session = new AgentSession(`load:${taskId}`, {
    aiService: provider as any,
    toolManager,
    skillManager: new EmptySkillManager() as any,
    roleName: 'bench-cat',
  }, 'load', {
    maxTurns: 4,
    identity: {
      tenantId: `tenant-${((input.index - 1) % 10) + 1}`,
      workspaceId: 'load-benchmark',
      userId: `user-${input.index}`,
      agentId: 'agent-session-load-benchmark',
      taskId,
      roleName: 'bench-cat',
    },
  });
  const started = performance.now();
  let evidenceReference: ToolEvidenceReference | undefined;

  try {
    const result = await session.handleMessage(
      `Call benchmark_evidence exactly once for task ${taskId}, then finish.`,
      {
        onToolResult: (_name, _toolUseId, toolResult) => {
          evidenceReference = toolResult.evidenceReference;
        },
      },
    );
    const evidenceComplete = evidenceReference ? verifyEvidenceReference(evidenceReference) : false;
    const toolExecutions = input.taskExecutions.get(taskId) || 0;
    const finalMatches = result.text === `benchmark complete ${taskId}`;
    return {
      taskId,
      durationMs: round(performance.now() - started),
      ok: finalMatches && toolExecutions === 1 && evidenceComplete,
      ...(!finalMatches ? { error: `unexpected final response: ${result.text}` } : {}),
      providerCalls: provider.calls,
      toolExecutions,
      evidenceComplete,
      evidenceReference,
    };
  } catch (error) {
    return {
      taskId,
      durationMs: round(performance.now() - started),
      ok: false,
      error: error instanceof Error ? error.message : String(error),
      providerCalls: provider.calls,
      toolExecutions: input.taskExecutions.get(taskId) || 0,
      evidenceComplete: evidenceReference ? verifyEvidenceReference(evidenceReference) : false,
      evidenceReference,
    };
  }
}

function createBenchmarkTool(executions: Map<string, number>): Tool {
  return {
    definition: {
      name: 'benchmark_evidence',
      description: 'Emit deterministic benchmark output for one named load-test task.',
      parameters: {
        type: 'object',
        properties: {
          taskId: { type: 'string', description: 'Unique benchmark task id.' },
        },
        required: ['taskId'],
      },
    },
    async execute(args: { taskId?: string }) {
      const taskId = String(args.taskId || 'missing');
      executions.set(taskId, (executions.get(taskId) || 0) + 1);
      if (options.toolDelayMs > 0) await delay(options.toolDelayMs);
      const marker = `task=${taskId};status=completed;`;
      const payload = `${marker}${'evidence-payload|'.repeat(Math.ceil(options.payloadChars / 17))}`
        .slice(0, options.payloadChars);
      return payload;
    },
  };
}

class BenchmarkProvider {
  calls = 0;

  constructor(
    private readonly taskId: string,
    private readonly responseDelayMs: number,
  ) {}

  async chat(messages: Message[], tools?: ToolDefinition[]): Promise<ChatResponse> {
    return this.respond(messages, tools);
  }

  async chatStream(messages: Message[], tools?: ToolDefinition[]): Promise<ChatResponse> {
    return this.respond(messages, tools);
  }

  private async respond(messages: Message[], tools: ToolDefinition[] = []): Promise<ChatResponse> {
    this.calls += 1;
    if (this.responseDelayMs > 0) await delay(this.responseDelayMs);
    const toolResultSeen = messages.some(message => (
      message.role === 'tool'
      && message.name === 'benchmark_evidence'
      && message.tool_call_id === `call-${this.taskId}`
    ));
    if (!toolResultSeen) {
      if (!tools.some(tool => tool.name === 'benchmark_evidence')) {
        throw new Error('benchmark_evidence schema was not visible to Provider Stub');
      }
      return {
        content: null,
        toolCalls: [{
          id: `call-${this.taskId}`,
          type: 'function',
          function: {
            name: 'benchmark_evidence',
            arguments: JSON.stringify({ taskId: this.taskId }),
          },
        }],
        usage: { promptTokens: 32, completionTokens: 8, totalTokens: 40 },
      };
    }
    return {
      content: `benchmark complete ${this.taskId}`,
      usage: { promptTokens: 48, completionTokens: 8, totalTokens: 56 },
    };
  }
}

class EmptySkillManager {
  async loadSkills(): Promise<void> {}
  getAllSkills(): any[] { return []; }
  getUserInvocableSkills(): any[] { return []; }
  getSkill(): undefined { return undefined; }
  findAutoInvocableSkillByText(): undefined { return undefined; }
}

function verifyEvidenceReference(reference: ToolEvidenceReference): boolean {
  const paths = [reference.rawPath, reference.ledgerPath, reference.canvasPath]
    .map(item => path.isAbsolute(item) ? item : path.resolve(workspaceDir, item));
  if (!paths.every(item => fs.existsSync(item))) return false;
  try {
    const raw = JSON.parse(fs.readFileSync(paths[0], 'utf8'));
    const ledger = fs.readFileSync(paths[1], 'utf8');
    const canvas = fs.readFileSync(paths[2], 'utf8');
    return raw.tool_call_id
      && raw.node_id === reference.nodeId
      && ledger.includes(reference.nodeId)
      && canvas.includes(reference.nodeId.replace(/[^A-Za-z0-9_.-]+/g, '_'));
  } catch {
    return false;
  }
}

async function runPool<T>(total: number, concurrency: number, worker: (index: number) => Promise<T>): Promise<T[]> {
  const results = new Array<T>(total);
  let next = 0;
  const workers = Array.from({ length: Math.min(total, concurrency) }, async () => {
    while (next < total) {
      const index = next;
      next += 1;
      results[index] = await worker(index);
    }
  });
  await Promise.all(workers);
  return results;
}

function parseArgs(args: string[]): BenchmarkOptions {
  const numberValue = (flag: string, fallback: number): number => {
    const index = args.indexOf(flag);
    if (index < 0) return fallback;
    const value = Number(args[index + 1]);
    if (!Number.isFinite(value) || value <= 0) throw new Error(`${flag} must be a positive number`);
    return Math.floor(value);
  };
  const stringValue = (flag: string, fallback: string): string => {
    const index = args.indexOf(flag);
    return index < 0 ? fallback : String(args[index + 1] || fallback);
  };
  const levels = stringValue('--concurrency', '1,4,8,16')
    .split(',')
    .map(value => Number(value.trim()))
    .filter(value => Number.isFinite(value) && value > 0)
    .map(value => Math.floor(value));
  if (levels.length === 0) throw new Error('--concurrency must contain at least one positive integer');
  return {
    concurrencyLevels: Array.from(new Set(levels)),
    tasksPerLevel: numberValue('--tasks-per-level', 100),
    repeats: numberValue('--repeats', 3),
    providerDelayMs: numberValue('--provider-delay-ms', 2),
    toolDelayMs: numberValue('--tool-delay-ms', 2),
    payloadChars: numberValue('--payload-chars', 4096),
    maxMsPerLevel: numberValue('--max-ms-per-level', 120000),
    outDir: stringValue('--out', path.join(originalCwd, 'data', 'agent-session-load')),
    required: args.includes('--required'),
  };
}

function percentile(values: number[], requested: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.max(0, Math.ceil((requested / 100) * sorted.length) - 1);
  return round(sorted[index]);
}

function percent(numerator: number, denominator: number): number {
  return denominator <= 0 ? 0 : round((numerator / denominator) * 100);
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}

function randomId(): string {
  return Math.random().toString(16).slice(2, 10);
}

function delay(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function renderMarkdown(report: any): string {
  const rows = report.levels.map((level: any) => (
    `| ${level.concurrency} | ${level.completedTasks}/${level.totalTasks} | ${level.throughputTasksPerSecond} | `
    + `${level.p50LatencyMs} | ${level.p95LatencyMs} | ${level.p99LatencyMs} | ${level.errorRatePercent}% | `
    + `${level.duplicateToolExecutions} | ${level.evidenceCompletenessPercent}% | ${level.status} |`
  ));
  return [
    '# AgentSession End-to-End Load Benchmark',
    '',
    `- Status: ${report.status}`,
    `- Run id: ${report.runId}`,
    `- Path: ${report.path}`,
    `- Tasks per level: ${report.configuration.tasksPerLevel}`,
    `- Repeats: ${report.configuration.repeats}`,
    `- Payload chars: ${report.configuration.payloadChars}`,
    '',
    '| Concurrency | Completed | Tasks/s | P50 ms | P95 ms | P99 ms | Error rate | Duplicate tools | Evidence complete | Status |',
    '| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |',
    ...rows,
    '',
    '## Claim boundaries',
    '',
    ...report.claimBoundaries.map((item: string) => `- ${item}`),
    '',
  ].join('\n');
}

main().catch(error => {
  const message = error instanceof Error ? error.stack || error.message : String(error);
  console.error(`agent_session_load: status=fail error=${JSON.stringify(message)}`);
  process.exitCode = 1;
}).finally(async () => {
  await closeRuntimeResources({ resetSingletons: true }).catch(() => undefined);
  Logger.setSilentMode(false);
  process.chdir(originalCwd);
  process.env = { ...originalEnv };
});
