#!/usr/bin/env node

import * as fs from 'fs';
import * as http from 'http';
import * as os from 'os';
import * as path from 'path';
import { CostEventStore } from '../src/utils/cost-event-store';
import { deliverCostAlert } from '../src/utils/cost-alert-delivery';
import { evaluateCostBudgetPolicy, saveCostBudgetPolicyDocument } from '../src/utils/cost-budget-policy';
import type { RuntimeIdentityContext } from '../src/types/runtime-identity';

interface SoakOptions {
  turns: number;
  tenants: number;
  concurrency: number;
  maxMs: number;
  required: boolean;
  outDir: string;
}

interface AlertSink {
  server: http.Server;
  url: string;
  payloads: unknown[];
}

const startedAt = Date.now();
const options = parseArgs(process.argv.slice(2));
const runId = `p4-stability-${new Date().toISOString().replace(/[:.]/g, '-')}-${randomId()}`;
const runDir = path.resolve(options.outDir, runId);
const reportJsonPath = path.join(runDir, 'report.json');
const reportMdPath = path.join(runDir, 'report.md');
const previousEnv = { ...process.env };

main().catch(error => {
  const message = error instanceof Error ? error.stack || error.message : String(error);
  console.error(`p4_stability_soak: status=fail error=${JSON.stringify(message)}`);
  process.exitCode = 1;
});

async function main(): Promise<void> {
  fs.mkdirSync(runDir, { recursive: true });
  const costRoot = path.join(runDir, 'cost-events');
  const policyPath = path.join(runDir, 'cost-budget.json');

  process.env.XIAOBA_COST_BACKEND = 'jsonl';
  process.env.XIAOBA_COST_LOG_ROOT = costRoot;
  process.env.XIAOBA_COST_BUDGET_POLICY_PATH = policyPath;
  process.env.XIAOBA_COST_PRICING_JSON = JSON.stringify({
    'deepseek/deepseek-chat': { inputPerMillion: 0.14, outputPerMillion: 0.28 },
    'openai/gpt-4.1-mini': { inputPerMillion: 0.4, outputPerMillion: 1.6 },
    default: { inputPerMillion: 0.2, outputPerMillion: 0.6 },
  });

  saveCostBudgetPolicyDocument({
    schema_version: 1,
    defaults: {
      perTurnEstimatedTokenLimit: 80,
      abnormalTurnThreshold: Math.max(3, Math.floor(options.turns / 2)),
      alertOnly: true,
    },
    tenants: Object.fromEntries(
      Array.from({ length: options.tenants }, (_unused, index) => [
        `tenant-${index + 1}`,
        { dailyTokenLimit: 900 + index * 200, alertOnly: true },
      ]),
    ),
  });

  const sink = await startAlertSink();
  process.env.XIAOBA_COST_ALERT_WEBHOOK_URL = sink.url;
  process.env.XIAOBA_COST_ALERT_WEBHOOK_TIMEOUT_MS = '1000';

  const errors: string[] = [];
  const turnDurations: number[] = [];
  let budgetDecisionCount = 0;
  let providerUsageCount = 0;
  let evidenceReferenceCount = 0;
  let alertAttemptCount = 0;
  let alertOkCount = 0;

  await runPool(options.turns, options.concurrency, async index => {
    const turnStartedAt = Date.now();
    try {
      const turn = index + 1;
      const identity = identityForTurn(turn, options.tenants);
      const provider = turn % 2 === 0 ? 'deepseek' : 'openai';
      const model = provider === 'deepseek' ? 'deepseek-chat' : 'gpt-4.1-mini';
      const estimatedPromptTokens = 110 + (turn % 5) * 17;
      const promptTokens = 150 + (turn % 9) * 23;
      const completionTokens = 40 + (turn % 7) * 11;
      const skillName = turn % 3 === 0 ? 'engineer-task-runner' : 'tool-policy';

      const budget = await evaluateCostBudgetPolicy({
        identity,
        provider,
        model,
        estimatedPromptTokens,
        turn,
      });

      for (const decision of budget.decisions.filter(item => item.level !== 'allow')) {
        budgetDecisionCount += 1;
        await CostEventStore.record({
          eventType: 'budget_decision',
          provider,
          model,
          phase: 'p4-soak',
          skillName,
          estimatedPromptTokens,
          budgetDecision: `${decision.level}:${decision.code}`,
          identity,
          turn,
          metadata: {
            runId,
            decision,
            budgetPath: path.relative(process.cwd(), budget.path),
          },
        });
        const delivery = await deliverCostAlert({
          decision,
          tenantId: identity.tenantId,
          provider,
          model,
          turn,
          identity,
          metadata: { runId, phase: 'p4-soak' },
        });
        if (delivery.attempted) alertAttemptCount += 1;
        if (delivery.ok) alertOkCount += 1;
      }

      await CostEventStore.record({
        eventType: 'provider_usage',
        provider,
        model,
        phase: 'p4-soak',
        skillName,
        promptTokens,
        completionTokens,
        cacheHit: turn % 4 === 0,
        identity,
        sessionType: 'synthetic',
        turn,
        metadata: { runId, lane: 'p4-stability' },
      });
      providerUsageCount += 1;

      await CostEventStore.record({
        eventType: 'evidence_reference',
        provider,
        model,
        phase: 'p4-soak',
        skillName,
        rawChars: 2200 + turn * 3,
        referenceChars: 180,
        savedChars: 2020 + turn * 3,
        identity,
        sessionType: 'synthetic',
        turn,
        metadata: {
          runId,
          evidenceRef: `synthetic://p4/${runId}/${turn}`,
        },
      });
      evidenceReferenceCount += 1;
    } catch (error) {
      errors.push(`turn ${index + 1}: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      turnDurations.push(Date.now() - turnStartedAt);
    }
  });

  const query = await CostEventStore.query({ limit: 500 });
  const elapsedMs = Date.now() - startedAt;
  const status = determineStatus({
    elapsedMs,
    errors,
    queryTotal: query.total,
    providerUsageCount,
    evidenceReferenceCount,
    alertAttemptCount,
    alertOkCount,
    budgetDecisionCount,
    alertPayloadCount: sink.payloads.length,
    options,
  });

  const report = {
    schema_version: 1,
    runId,
    status,
    startedAt: new Date(startedAt).toISOString(),
    completedAt: new Date().toISOString(),
    durationMs: elapsedMs,
    options,
    runDir,
    costRoot,
    policyPath,
    metrics: {
      turns: options.turns,
      tenants: options.tenants,
      concurrency: options.concurrency,
      eventsTotal: query.total,
      providerUsageCount,
      evidenceReferenceCount,
      budgetDecisionCount,
      alertAttemptCount,
      alertOkCount,
      alertPayloadCount: sink.payloads.length,
      totalTokens: query.aggregates.totals.totalTokens,
      estimatedCostUsd: query.aggregates.totals.estimatedCostUsd,
      savedChars: query.aggregates.totals.savedChars,
      p95TurnDurationMs: percentile(turnDurations, 0.95),
    },
    aggregates: query.aggregates,
    errors,
  };

  fs.writeFileSync(reportJsonPath, `${JSON.stringify(report, null, 2)}\n`, 'utf-8');
  fs.writeFileSync(reportMdPath, renderMarkdown(report), 'utf-8');

  await new Promise<void>(resolve => sink.server.close(() => resolve()));
  await CostEventStore.close();
  process.env = { ...previousEnv };

  console.log(`p4_stability_soak: status=${status} run_dir=${path.relative(process.cwd(), runDir)} report=${path.relative(process.cwd(), reportJsonPath)} turns=${options.turns} events=${query.total} alerts=${alertOkCount}/${alertAttemptCount} duration_ms=${elapsedMs}`);
  if (status !== 'pass' && options.required) {
    process.exitCode = 1;
  }
}

function parseArgs(args: string[]): SoakOptions {
  const getNumber = (flag: string, fallback: number): number => {
    const index = args.indexOf(flag);
    if (index < 0) return fallback;
    const parsed = Number(args[index + 1]);
    return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : fallback;
  };
  const getString = (flag: string, fallback: string): string => {
    const index = args.indexOf(flag);
    const value = index >= 0 ? String(args[index + 1] || '').trim() : '';
    return value || fallback;
  };
  return {
    turns: getNumber('--turns', 60),
    tenants: Math.max(1, getNumber('--tenants', 3)),
    concurrency: Math.max(1, getNumber('--concurrency', 4)),
    maxMs: getNumber('--max-ms', 30000),
    required: args.includes('--required'),
    outDir: getString('--out', path.join('data', 'p4-stability')),
  };
}

function identityForTurn(turn: number, tenantCount: number): RuntimeIdentityContext {
  const tenantIndex = ((turn - 1) % tenantCount) + 1;
  return {
    tenantId: `tenant-${tenantIndex}`,
    workspaceId: `workspace-${tenantIndex}`,
    userId: `user-${((turn - 1) % 5) + 1}`,
    agentId: 'p4-stability-agent',
    sessionId: `p4-session-${tenantIndex}-${Math.ceil(turn / tenantCount)}`,
    taskId: `p4-task-${turn}`,
    roleName: turn % 2 === 0 ? 'engineer-cat' : 'reviewer-cat',
  };
}

async function startAlertSink(): Promise<AlertSink> {
  const payloads: unknown[] = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', chunk => { body += chunk; });
    req.on('end', () => {
      try {
        payloads.push(JSON.parse(body || '{}'));
      } catch {
        payloads.push({ raw: body });
      }
      res.statusCode = 204;
      res.end();
    });
  });
  server.listen(0, '127.0.0.1');
  await new Promise<void>((resolve, reject) => {
    server.once('listening', resolve);
    server.once('error', reject);
  });
  const address = server.address();
  if (!address || typeof address !== 'object') {
    throw new Error('alert sink did not bind to a TCP port');
  }
  return { server, url: `http://127.0.0.1:${address.port}/cost-alert`, payloads };
}

async function runPool(total: number, concurrency: number, worker: (index: number) => Promise<void>): Promise<void> {
  let next = 0;
  const workers = Array.from({ length: Math.min(total, concurrency) }, async () => {
    while (next < total) {
      const index = next;
      next += 1;
      await worker(index);
    }
  });
  await Promise.all(workers);
}

function determineStatus(input: {
  elapsedMs: number;
  errors: string[];
  queryTotal: number;
  providerUsageCount: number;
  evidenceReferenceCount: number;
  alertAttemptCount: number;
  alertOkCount: number;
  budgetDecisionCount: number;
  alertPayloadCount: number;
  options: SoakOptions;
}): 'pass' | 'fail' {
  if (input.errors.length > 0) return 'fail';
  if (input.providerUsageCount !== input.options.turns) return 'fail';
  if (input.evidenceReferenceCount !== input.options.turns) return 'fail';
  if (input.queryTotal < input.options.turns * 2) return 'fail';
  if (input.budgetDecisionCount <= 0) return 'fail';
  if (input.alertAttemptCount !== input.budgetDecisionCount) return 'fail';
  if (input.alertOkCount !== input.alertAttemptCount) return 'fail';
  if (input.alertPayloadCount !== input.alertAttemptCount) return 'fail';
  if (input.elapsedMs > input.options.maxMs) return 'fail';
  return 'pass';
}

function percentile(values: number[], p: number): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * p) - 1));
  return sorted[index];
}

function renderMarkdown(report: any): string {
  return [
    `# P4 Stability Soak Report`,
    ``,
    `- Status: ${report.status}`,
    `- Run id: ${report.runId}`,
    `- Duration: ${report.durationMs} ms`,
    `- Turns: ${report.metrics.turns}`,
    `- Tenants: ${report.metrics.tenants}`,
    `- Concurrency: ${report.metrics.concurrency}`,
    `- Events: ${report.metrics.eventsTotal}`,
    `- Provider usage events: ${report.metrics.providerUsageCount}`,
    `- Evidence reference events: ${report.metrics.evidenceReferenceCount}`,
    `- Budget decisions: ${report.metrics.budgetDecisionCount}`,
    `- Alert deliveries: ${report.metrics.alertOkCount}/${report.metrics.alertAttemptCount}`,
    `- Total tokens: ${report.metrics.totalTokens}`,
    `- Estimated cost USD: ${report.metrics.estimatedCostUsd}`,
    `- Saved chars: ${report.metrics.savedChars}`,
    `- P95 turn duration ms: ${report.metrics.p95TurnDurationMs}`,
    ``,
    `## Top Aggregates`,
    ``,
    `- By tenant: ${JSON.stringify(report.aggregates.byTenant)}`,
    `- By model: ${JSON.stringify(report.aggregates.byModel)}`,
    `- By role: ${JSON.stringify(report.aggregates.byRole)}`,
    `- By event type: ${JSON.stringify(report.aggregates.byEventType)}`,
    ``,
    `## Errors`,
    ``,
    report.errors.length ? report.errors.map((error: string) => `- ${error}`).join('\n') : `- None`,
    ``,
  ].join(os.EOL);
}

function randomId(): string {
  return Math.random().toString(16).slice(2, 10);
}
