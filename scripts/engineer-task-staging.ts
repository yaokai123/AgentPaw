import { spawn } from 'child_process';
import { randomUUID } from 'crypto';
import * as fs from 'fs/promises';
import * as path from 'path';
import { createRequire } from 'module';
import { RedisTaskStore, QueuedTask } from '../src/utils/task-store';
import {
  EngineerStagingEvent,
  EngineerStagingPayload,
  evaluateEngineerStagingRun,
} from '../src/roles/engineer-cat/utils/engineer-task-staging';

const require = createRequire(import.meta.url);
const required = process.argv.includes('--required')
  || enabled(process.env.XIAOBA_ENGINEER_STAGING_REQUIRED);
const redisUrl = process.env.XIAOBA_REDIS_URL || process.env.REDIS_URL || '';
const taskCount = boundedInteger(process.env.XIAOBA_ENGINEER_STAGING_TASKS, 12, 4, 100);
const workerCount = boundedInteger(process.env.XIAOBA_ENGINEER_STAGING_WORKERS, 4, 2, 16);
const claimTtlMs = boundedInteger(process.env.XIAOBA_ENGINEER_STAGING_CLAIM_TTL_MS, 750, 250, 10_000);
const runId = `staging-${new Date().toISOString().replace(/[:.]/g, '-')}-${randomUUID().slice(0, 8)}`;
const queue = `engineer-${runId}`;
const keyPrefix = `xiaoba:staging:${runId}:`;
const reportDir = path.resolve('data', 'staging', 'engineer-task', runId);

interface WorkerResult {
  workerId: string;
  events: EngineerStagingEvent[];
}

async function main(): Promise<void> {
  if (!redisUrl) {
    if (required) throw new Error('missing XIAOBA_REDIS_URL or REDIS_URL');
    console.log('engineer_task_staging: status=skipped reason=redis_not_configured');
    return;
  }

  const startedAt = new Date().toISOString();
  const store = new RedisTaskStore(redisUrl, keyPrefix);
  const expectedTaskIds: string[] = [];
  const events: EngineerStagingEvent[] = [];
  let cleanupOk = false;

  try {
    for (let index = 0; index < taskCount - 2; index += 1) {
      const id = index === 0 ? `${runId}-retry` : `${runId}-normal-${index}`;
      const scenario: EngineerStagingPayload['scenario'] = index === 0 ? 'retry_once' : 'normal';
      await store.enqueueTask(queue, id, { scenario }, { maxAttempts: 3 });
      expectedTaskIds.push(id);
    }

    const cancelledId = `${runId}-cancelled`;
    await store.enqueueTask(queue, cancelledId, { scenario: 'cancelled' }, { maxAttempts: 2 });
    expectedTaskIds.push(cancelledId);

    const workerRuns = await Promise.all(
      Array.from({ length: workerCount }, (_, index) => runWorker('drain', `batch-${index + 1}`)),
    );
    for (const worker of workerRuns) events.push(...worker.events);

    const recoveryId = `${runId}-recovery`;
    await store.enqueueTask(queue, recoveryId, { scenario: 'recovery' }, { maxAttempts: 3 });
    expectedTaskIds.push(recoveryId);
    events.push(...(await runWorker('hold-one', 'recovery-holder')).events);
    await sleep(claimTtlMs + 150);
    events.push(...(await runWorker('drain', 'recovery-finisher')).events);

    const tasks = await store.listQueuedTasks<EngineerStagingPayload>(queue);
    cleanupOk = await cleanupQueue(store, queue, tasks);
    const evaluation = evaluateEngineerStagingRun(tasks, events, expectedTaskIds, cleanupOk);
    const completedAt = new Date().toISOString();
    const report = {
      schemaVersion: 1,
      runId,
      status: evaluation.status,
      startedAt,
      completedAt,
      config: {
        queue,
        taskCount,
        workerCount,
        claimTtlMs,
        realCodexEnabled: false,
      },
      counts: evaluation.counts,
      checks: evaluation.checks,
      tasks: tasks.map(task => ({
        id: task.id,
        scenario: task.payload.scenario,
        status: task.status,
        attempts: task.attempts,
      })),
      workers: summarizeWorkers(events),
      cleanup: { ok: cleanupOk },
    };

    await fs.mkdir(reportDir, { recursive: true });
    const jsonPath = path.join(reportDir, 'report.json');
    const markdownPath = path.join(reportDir, 'report.md');
    await fs.writeFile(jsonPath, `${JSON.stringify(report, null, 2)}\n`, 'utf-8');
    await fs.writeFile(markdownPath, renderMarkdown(report), 'utf-8');

    console.log(
      `engineer_task_staging: status=${report.status} tasks=${taskCount} workers=${workerCount} report=${path.relative(process.cwd(), jsonPath)}`,
    );
    if (report.status !== 'pass') process.exitCode = 1;
  } finally {
    if (!cleanupOk) {
      const remaining = await store.listQueuedTasks<EngineerStagingPayload>(queue).catch(() => []);
      await cleanupQueue(store, queue, remaining).catch(() => false);
    }
    await store.close();
  }
}

async function runWorker(command: 'drain' | 'hold-one', workerId: string): Promise<WorkerResult> {
  const tsxCli = require.resolve('tsx/cli');
  const script = path.resolve('scripts', 'engineer-task-staging-worker.ts');
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [tsxCli, script, command], {
      cwd: process.cwd(),
      env: {
        ...process.env,
        XIAOBA_REDIS_URL: redisUrl,
        XIAOBA_ENGINEER_STAGING_QUEUE: queue,
        XIAOBA_ENGINEER_STAGING_KEY_PREFIX: keyPrefix,
        XIAOBA_ENGINEER_STAGING_WORKER_ID: workerId,
        XIAOBA_ENGINEER_STAGING_CLAIM_TTL_MS: String(claimTtlMs),
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', chunk => { stdout += chunk.toString(); });
    child.stderr.on('data', chunk => { stderr += chunk.toString(); });
    child.on('error', reject);
    child.on('exit', code => {
      if (code !== 0) {
        reject(new Error(`staging worker ${workerId} failed (${code}): ${stderr || stdout}`));
        return;
      }
      const record = stdout
        .split(/\r?\n/)
        .filter(Boolean)
        .map(line => {
          try {
            return JSON.parse(line);
          } catch {
            return null;
          }
        })
        .find(item => item?.event === 'engineer_staging_worker');
      if (!record) {
        reject(new Error(`staging worker ${workerId} emitted no result: ${stdout}`));
        return;
      }
      resolve({ workerId, events: record.events || [] });
    });
  });
}

async function cleanupQueue(
  store: RedisTaskStore,
  queueName: string,
  tasks: Array<QueuedTask<EngineerStagingPayload>>,
): Promise<boolean> {
  const storageType = `queue_${queueName.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
  await Promise.all(tasks.map(task => store.deleteTask(storageType, task.id)));
  return (await store.listQueuedTasks(queueName)).length === 0;
}

function summarizeWorkers(events: EngineerStagingEvent[]): Array<{ id: string; events: number }> {
  const counts = new Map<string, number>();
  for (const event of events) counts.set(event.workerId, (counts.get(event.workerId) || 0) + 1);
  return [...counts.entries()]
    .map(([id, eventCount]) => ({ id, events: eventCount }))
    .sort((left, right) => left.id.localeCompare(right.id));
}

function renderMarkdown(report: {
  runId: string;
  status: string;
  startedAt: string;
  completedAt: string;
  config: { taskCount: number; workerCount: number; claimTtlMs: number; realCodexEnabled: boolean };
  checks: Array<{ id: string; ok: boolean; detail: string }>;
}): string {
  const checks = report.checks
    .map(check => `- [${check.ok ? 'x' : ' '}] \`${check.id}\`: ${check.detail}`)
    .join('\n');
  return `# EngineerTask Redis Staging Report

- Run: \`${report.runId}\`
- Status: **${report.status}**
- Started: ${report.startedAt}
- Completed: ${report.completedAt}
- Tasks: ${report.config.taskCount}
- Workers: ${report.config.workerCount}
- Claim TTL: ${report.config.claimTtlMs} ms
- Real Codex enabled: ${report.config.realCodexEnabled}

## Checks

${checks}
`;
}

function boundedInteger(
  value: string | undefined,
  fallback: number,
  minimum: number,
  maximum: number,
): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(maximum, Math.max(minimum, Math.floor(parsed)));
}

function enabled(value: string | undefined): boolean {
  return ['1', 'true', 'yes', 'on'].includes(String(value || '').trim().toLowerCase());
}

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

main().catch(async error => {
  await fs.mkdir(reportDir, { recursive: true }).catch(() => undefined);
  await fs.writeFile(
    path.join(reportDir, 'failure.txt'),
    `${error instanceof Error ? error.stack || error.message : String(error)}\n`,
    'utf-8',
  ).catch(() => undefined);
  console.error(`engineer_task_staging: status=fail error=${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
