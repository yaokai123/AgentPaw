import { afterEach, describe, test } from 'node:test';
import * as assert from 'node:assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { FileSystemTaskStore, TaskStore } from '../src/utils/task-store';
import { TaskQueueWorker } from '../src/utils/task-queue-worker';

const originalCwd = process.cwd();

afterEach(() => {
  process.chdir(originalCwd);
  TaskStore.setInstanceForTest(null);
});

describe('TaskQueueWorker', () => {
  test('completes a claimed task and persists its result', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'xiaoba-queue-worker-'));
    process.chdir(root);
    try {
      const store = new TaskStore(new FileSystemTaskStore());
      await store.enqueueTask('worker', 'task-1', { value: 2 });
      const worker = new TaskQueueWorker({
        queue: 'worker',
        taskStore: store,
        ownerId: 'worker-a',
        handler: async task => ({ value: task.payload.value * 2 }),
      });

      assert.strictEqual(await worker.runOnce(), true);
      const tasks = await store.listQueuedTasks<{ value: number }>('worker');
      assert.strictEqual(tasks[0].status, 'completed');
      assert.deepStrictEqual(tasks[0].result, { value: 4 });
    } finally {
      process.chdir(originalCwd);
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  test('moves repeated handler failures into dead-letter state', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'xiaoba-queue-worker-fail-'));
    process.chdir(root);
    try {
      const store = new TaskStore(new FileSystemTaskStore());
      await store.enqueueTask('worker', 'task-1', { value: 2 }, { maxAttempts: 2 });
      const worker = new TaskQueueWorker({
        queue: 'worker',
        taskStore: store,
        ownerId: 'worker-a',
        retryDelayMs: 0,
        handler: async () => {
          throw new Error('handler failed');
        },
      });

      assert.strictEqual(await worker.runOnce(), true);
      assert.strictEqual(await worker.runOnce(), true);
      const tasks = await store.listQueuedTasks('worker');
      assert.strictEqual(tasks[0].status, 'dead_letter');
      assert.strictEqual(tasks[0].attempts, 2);
      assert.strictEqual(tasks[0].lastError, 'handler failed');
    } finally {
      process.chdir(originalCwd);
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});
