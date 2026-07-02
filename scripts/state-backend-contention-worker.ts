import { RedisSessionStore } from '../src/utils/session-store';
import { RedisTaskStore, TaskStore } from '../src/utils/task-store';
import { CodexJobStartTool } from '../src/roles/reviewer-cat/tools/codex-job-tools';
import { toolOutputContent } from '../src/utils/tool-result-evidence';

const command = process.argv[2] || '';
const redisUrl = process.env.XIAOBA_REDIS_URL || process.env.REDIS_URL || '';
const sessionKey = process.env.XIAOBA_CONTENTION_SESSION_KEY || 'integration:contention';
const messageId = process.env.XIAOBA_CONTENTION_MESSAGE_ID || 'integration-message';
const taskId = process.env.XIAOBA_CONTENTION_TASK_ID || 'integration-task';
const queueName = process.env.XIAOBA_CONTENTION_QUEUE || 'integration-queue';
const ownerId = process.env.XIAOBA_CONTENTION_OWNER_ID || `owner-${process.pid}`;

function emit(event: Record<string, unknown>): void {
  process.stdout.write(`${JSON.stringify(event)}\n`);
}

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function main(): Promise<void> {
  if (!redisUrl) throw new Error('missing XIAOBA_REDIS_URL or REDIS_URL');
  const store = new RedisSessionStore(redisUrl, process.env.XIAOBA_REDIS_KEY_PREFIX || 'xiaoba:session:');
  try {
    if (command === 'hold-lease') {
      const lease = await store.acquireLease(sessionKey, 10_000);
      emit({ event: 'lease_acquire', ok: Boolean(lease) });
      if (lease) {
        await sleep(Number(process.env.XIAOBA_CONTENTION_HOLD_MS || 1500));
        await store.releaseLease(lease);
        emit({ event: 'lease_release', ok: true });
      }
      return;
    }

    if (command === 'try-lease') {
      const lease = await store.acquireLease(sessionKey, 10_000);
      emit({ event: 'lease_try', acquired: Boolean(lease) });
      if (lease) await store.releaseLease(lease);
      return;
    }

    if (command === 'claim-message') {
      const claim = await store.claimMessage(sessionKey, messageId, 10_000);
      if (claim.status === 'claimed') {
        await store.completeMessage(sessionKey, messageId, 'worker-result', 10_000);
      }
      emit({ event: 'message_claim', ...claim });
      return;
    }

    if (command === 'save-task') {
      const taskStore = new RedisTaskStore(redisUrl);
      try {
        await taskStore.saveTask('integration', taskId, { taskId, state: 'persisted' });
        emit({ event: 'task_save', ok: true, taskId });
      } finally {
        await taskStore.close();
      }
      return;
    }

    if (command === 'read-task') {
      const taskStore = new RedisTaskStore(redisUrl);
      try {
        const task = await taskStore.loadTask<{ taskId: string; state: string }>('integration', taskId);
        const tasks = await taskStore.listTasks<{ taskId: string; state: string }>('integration');
        emit({
          event: 'task_read',
          loaded: task?.state === 'persisted',
          listed: tasks.some(item => item.taskId === taskId && item.state === 'persisted'),
        });
      } finally {
        await taskStore.close();
      }
      return;
    }

    if (command === 'delete-task') {
      const taskStore = new RedisTaskStore(redisUrl);
      try {
        await taskStore.deleteTask('integration', taskId);
        const task = await taskStore.loadTask('integration', taskId);
        emit({ event: 'task_delete', deleted: task === undefined });
      } finally {
        await taskStore.close();
      }
      return;
    }

    if (command === 'hold-task-claim') {
      const taskStore = new RedisTaskStore(redisUrl);
      try {
        const ttlMs = Number(process.env.XIAOBA_CONTENTION_CLAIM_TTL_MS || 1200);
        const claim = await taskStore.acquireTaskClaim('integration', taskId, ownerId, ttlMs);
        emit({ event: 'task_claim_acquire', acquired: Boolean(claim), ownerId });
        if (claim) {
          await sleep(Number(process.env.XIAOBA_CONTENTION_HOLD_MS || 500));
        }
      } finally {
        await taskStore.close();
      }
      return;
    }

    if (command === 'try-task-claim') {
      const taskStore = new RedisTaskStore(redisUrl);
      try {
        const claim = await taskStore.acquireTaskClaim(
          'integration',
          taskId,
          ownerId,
          Number(process.env.XIAOBA_CONTENTION_CLAIM_TTL_MS || 1200),
        );
        emit({ event: 'task_claim_try', acquired: Boolean(claim), ownerId });
        if (claim) await taskStore.releaseTaskClaim(claim);
      } finally {
        await taskStore.close();
      }
      return;
    }

    if (command === 'enqueue-queue-task') {
      const taskStore = new RedisTaskStore(redisUrl);
      try {
        const task = await taskStore.enqueueTask(
          queueName,
          taskId,
          { taskId, source: 'integration' },
          { maxAttempts: Number(process.env.XIAOBA_CONTENTION_MAX_ATTEMPTS || 3) },
        );
        emit({ event: 'queue_enqueue', ok: true, taskId: task.id, queue: task.queue });
      } finally {
        await taskStore.close();
      }
      return;
    }

    if (command === 'claim-complete-queue-task') {
      const taskStore = new RedisTaskStore(redisUrl);
      try {
        const claimed = await taskStore.claimNextTask<{ taskId: string }>(
          queueName,
          ownerId,
          Number(process.env.XIAOBA_CONTENTION_CLAIM_TTL_MS || 1200),
        );
        const completed = claimed
          ? await taskStore.completeQueuedTask(claimed, { worker: ownerId })
          : false;
        emit({
          event: 'queue_claim_complete',
          acquired: Boolean(claimed),
          completed,
          taskId: claimed?.task.id || null,
          ownerId,
        });
      } finally {
        await taskStore.close();
      }
      return;
    }

    if (command === 'claim-hold-queue-task') {
      const taskStore = new RedisTaskStore(redisUrl);
      try {
        const claimed = await taskStore.claimNextTask(
          queueName,
          ownerId,
          Number(process.env.XIAOBA_CONTENTION_CLAIM_TTL_MS || 1200),
        );
        emit({
          event: 'queue_claim_hold',
          acquired: Boolean(claimed),
          taskId: claimed?.task.id || null,
          ownerId,
        });
        if (claimed) await sleep(Number(process.env.XIAOBA_CONTENTION_HOLD_MS || 300));
      } finally {
        await taskStore.close();
      }
      return;
    }

    if (command === 'claim-fail-queue-task') {
      const taskStore = new RedisTaskStore(redisUrl);
      try {
        const claimed = await taskStore.claimNextTask(
          queueName,
          ownerId,
          Number(process.env.XIAOBA_CONTENTION_CLAIM_TTL_MS || 1200),
        );
        const failed = claimed
          ? await taskStore.failQueuedTask(
              claimed,
              process.env.XIAOBA_CONTENTION_FAILURE || 'integration failure',
              Number(process.env.XIAOBA_CONTENTION_RETRY_DELAY_MS || 0),
            )
          : null;
        emit({
          event: 'queue_claim_fail',
          acquired: Boolean(claimed),
          taskId: claimed?.task.id || null,
          status: failed?.status || null,
          attempts: failed?.attempts || 0,
          ownerId,
        });
      } finally {
        await taskStore.close();
      }
      return;
    }

    if (command === 'requeue-queue-task') {
      const taskStore = new RedisTaskStore(redisUrl);
      try {
        const task = await taskStore.requeueQueuedTask(
          queueName,
          taskId,
          { maxAttempts: Number(process.env.XIAOBA_CONTENTION_MAX_ATTEMPTS || 3) },
        );
        emit({
          event: 'queue_requeue',
          requeued: Boolean(task),
          taskId: task?.id || null,
          status: task?.status || null,
          attempts: task?.attempts ?? null,
          maxAttempts: task?.maxAttempts ?? null,
          requeueCount: task?.requeueCount ?? null,
        });
      } finally {
        await taskStore.close();
      }
      return;
    }

    if (command === 'save-codex-dispatch') {
      const taskStore = new RedisTaskStore(redisUrl);
      const cwd = process.env.XIAOBA_CONTENTION_CWD || process.cwd();
      try {
        await taskStore.saveTask('codex_job', taskId, {
          version: 1,
          jobId: taskId,
          kind: 'start',
          status: 'running',
          cwd,
          prompt: 'persisted dispatch',
          command: 'codex',
          args: [],
          sandbox: 'read-only',
          timeoutMs: 1000,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          startedAt: new Date().toISOString(),
          eventCount: 0,
          paths: {
            dir: `data/codex-jobs/${taskId}`,
            job: `data/codex-jobs/${taskId}/job.json`,
            events: `data/codex-jobs/${taskId}/events.jsonl`,
            stderr: `data/codex-jobs/${taskId}/stderr.log`,
            lastMessage: `data/codex-jobs/${taskId}/last-message.txt`,
          },
        });
        emit({ event: 'codex_dispatch_save', saved: true, taskId, cwd });
      } finally {
        await taskStore.close();
      }
      return;
    }

    if (command === 'reuse-codex-dispatch') {
      const cwd = process.env.XIAOBA_CONTENTION_CWD || process.cwd();
      try {
        const output = await new CodexJobStartTool().execute({
          message: 'recover persisted dispatch',
          job_id: taskId,
          reuse_existing: true,
          cwd,
          allow_edits: false,
          skip_git_repo_check: true,
        }, {
          workingDirectory: cwd,
          conversationHistory: [],
          roleName: 'engineer-cat',
        });
        const content = toolOutputContent(output);
        emit({
          event: 'codex_dispatch_reuse',
          reused: content.includes(`job_id=${taskId}`),
          taskId,
        });
      } finally {
        await TaskStore.getInstance().close();
      }
      return;
    }

    throw new Error(`unknown command: ${command}`);
  } finally {
    await store.close?.();
  }
}

main().catch(error => {
  emit({ event: 'worker_error', ok: false, error: error?.stack || String(error) });
  process.exitCode = 1;
});
