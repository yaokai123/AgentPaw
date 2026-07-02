import { RedisTaskStore } from '../src/utils/task-store';
import {
  EngineerStagingEvent,
  EngineerStagingPayload,
} from '../src/roles/engineer-cat/utils/engineer-task-staging';

const command = process.argv[2] || 'drain';
const redisUrl = process.env.XIAOBA_REDIS_URL || process.env.REDIS_URL || '';
const queue = process.env.XIAOBA_ENGINEER_STAGING_QUEUE || '';
const keyPrefix = process.env.XIAOBA_ENGINEER_STAGING_KEY_PREFIX || 'xiaoba:staging:';
const workerId = process.env.XIAOBA_ENGINEER_STAGING_WORKER_ID || `staging-worker-${process.pid}`;
const claimTtlMs = positiveInteger(process.env.XIAOBA_ENGINEER_STAGING_CLAIM_TTL_MS, 750);

async function main(): Promise<void> {
  if (!redisUrl) throw new Error('missing XIAOBA_REDIS_URL or REDIS_URL');
  if (!queue) throw new Error('missing XIAOBA_ENGINEER_STAGING_QUEUE');

  const store = new RedisTaskStore(redisUrl, keyPrefix);
  const events: EngineerStagingEvent[] = [];
  try {
    if (command === 'hold-one') {
      const claimed = await store.claimNextTask<EngineerStagingPayload>(queue, workerId, claimTtlMs);
      if (!claimed) throw new Error('recovery worker could not claim a task');
      events.push(eventFor(claimed.task.id, 'claimed', claimed.task.attempts, claimed.task.payload.scenario));
      events.push(eventFor(claimed.task.id, 'held', claimed.task.attempts, claimed.task.payload.scenario));
      emit(events);
      return;
    }

    if (command !== 'drain') throw new Error(`unknown staging worker command: ${command}`);

    while (true) {
      const claimed = await store.claimNextTask<EngineerStagingPayload>(queue, workerId, claimTtlMs);
      if (!claimed) break;
      const { task } = claimed;
      events.push(eventFor(task.id, 'claimed', task.attempts, task.payload.scenario));

      if (task.payload.scenario === 'retry_once' && task.attempts === 1) {
        const failed = await store.failQueuedTask(claimed, 'synthetic retry-once failure', 0);
        if (!failed) throw new Error(`failed to record retry for ${task.id}`);
        events.push(eventFor(task.id, 'failed', task.attempts, task.payload.scenario));
        continue;
      }

      const result = task.payload.scenario === 'cancelled'
        ? { status: 'cancelled', skipped: true, workerId }
        : { status: 'completed', workerId };
      const completed = await store.completeQueuedTask(claimed, result);
      if (!completed) throw new Error(`completion rejected for ${task.id}`);
      events.push(eventFor(task.id, 'completed', task.attempts, task.payload.scenario));
    }

    emit(events);
  } finally {
    await store.close();
  }
}

function eventFor(
  taskId: string,
  action: EngineerStagingEvent['action'],
  attempt: number,
  scenario: EngineerStagingPayload['scenario'],
): EngineerStagingEvent {
  return { workerId, taskId, action, attempt, scenario };
}

function emit(events: EngineerStagingEvent[]): void {
  process.stdout.write(`${JSON.stringify({ event: 'engineer_staging_worker', workerId, events })}\n`);
}

function positiveInteger(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 1 ? Math.floor(parsed) : fallback;
}

main().catch(error => {
  process.stderr.write(`${error instanceof Error ? error.stack || error.message : String(error)}\n`);
  process.exitCode = 1;
});
