import { afterEach, describe, test } from 'node:test';
import * as assert from 'node:assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { FileSystemTaskStore, RedisTaskStore, TaskStore } from '../src/utils/task-store';

const originalCwd = process.cwd();

afterEach(() => {
  process.chdir(originalCwd);
  TaskStore.setInstanceForTest(null);
});

describe('TaskStore', () => {
  test('filesystem backend persists async task operations', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'xiaoba-task-store-'));
    process.chdir(root);
    try {
      const store = new FileSystemTaskStore();
      await store.saveTask('engineer', 'case-1', { id: 'case-1', status: 'running' });
      assert.deepStrictEqual(
        await store.loadTask('engineer', 'case-1'),
        { id: 'case-1', status: 'running' },
      );
      assert.deepStrictEqual(await store.listTasks('engineer'), [{ id: 'case-1', status: 'running' }]);
      await store.deleteTask('engineer', 'case-1');
      assert.strictEqual(await store.loadTask('engineer', 'case-1'), undefined);
    } finally {
      process.chdir(originalCwd);
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  test('filesystem backend stores runtime identity in task metadata sidecar', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'xiaoba-task-metadata-'));
    process.chdir(root);
    try {
      const store = new FileSystemTaskStore();
      await store.saveTask(
        'engineer',
        'case-identity',
        { id: 'case-identity', status: 'running' },
        {
          identity: {
            tenantId: 'tenant-a',
            workspaceId: 'workspace-a',
            userId: 'user-a',
            agentId: 'engineer-cat',
            taskId: 'case-identity',
            roleName: 'engineer-cat',
          },
        },
      );

      const metadata = await store.loadTaskMetadata('engineer', 'case-identity');
      assert.equal(metadata?.type, 'engineer');
      assert.equal(metadata?.id, 'case-identity');
      assert.equal(metadata?.identity?.tenantId, 'tenant-a');
      assert.equal(metadata?.identity?.taskId, 'case-identity');

      await store.deleteTask('engineer', 'case-identity');
      assert.equal(await store.loadTaskMetadata('engineer', 'case-identity'), undefined);
    } finally {
      process.chdir(originalCwd);
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  test('filesystem backend blocks cross-tenant task load and filters task list', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'xiaoba-task-tenant-guard-'));
    process.chdir(root);
    try {
      const store = new FileSystemTaskStore();
      await store.saveTask(
        'engineer',
        'case-a',
        { id: 'case-a', status: 'running' },
        { identity: { tenantId: 'tenant-a', workspaceId: 'workspace-a' } },
      );
      await store.saveTask(
        'engineer',
        'case-b',
        { id: 'case-b', status: 'running' },
        { identity: { tenantId: 'tenant-b', workspaceId: 'workspace-a' } },
      );

      await assert.rejects(
        () => store.loadTask('engineer', 'case-b', { identity: { tenantId: 'tenant-a', workspaceId: 'workspace-a' } }),
        /CROSS_TENANT_STATE_ACCESS/,
      );
      assert.deepStrictEqual(
        await store.loadTask('engineer', 'case-a', { identity: { tenantId: 'tenant-a', workspaceId: 'workspace-a' } }),
        { id: 'case-a', status: 'running' },
      );
      assert.deepStrictEqual(
        await store.listTasks<{ id: string }>('engineer', { identity: { tenantId: 'tenant-a', workspaceId: 'workspace-a' } }),
        [{ id: 'case-a', status: 'running' }],
      );
    } finally {
      process.chdir(originalCwd);
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  test('filesystem task claims enforce owner tokens and expire for failover', async () => {
    const store = new FileSystemTaskStore();
    const first = await store.acquireTaskClaim('codex', 'job-claim', 'owner-a', 20);
    assert.ok(first);
    assert.strictEqual(await store.acquireTaskClaim('codex', 'job-claim', 'owner-b', 20), null);
    assert.strictEqual(await store.renewTaskClaim({ ...first!, ownerId: 'owner-b' }, 20), false);
    assert.strictEqual(await store.releaseTaskClaim({ ...first!, token: 'wrong' }), false);
    assert.strictEqual(await store.renewTaskClaim(first!, 20), true);
    await new Promise(resolve => setTimeout(resolve, 25));
    const takeover = await store.acquireTaskClaim('codex', 'job-claim', 'owner-b', 20);
    assert.ok(takeover);
    assert.strictEqual(takeover?.ownerId, 'owner-b');
  });

  test('filesystem queue claims eligible tasks in FIFO order and completes them', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'xiaoba-task-queue-'));
    process.chdir(root);
    try {
      const store = new FileSystemTaskStore();
      const now = Date.now();
      await store.enqueueTask('engineer', 'task-b', { order: 2 }, { availableAt: now });
      await new Promise(resolve => setTimeout(resolve, 2));
      await store.enqueueTask('engineer', 'task-a', { order: 1 }, { availableAt: now });

      const first = await store.claimNextTask<{ order: number }>('engineer', 'worker-a', 1000);
      assert.strictEqual(first?.task.id, 'task-b');
      assert.strictEqual(first?.task.attempts, 1);
      assert.strictEqual(await store.completeQueuedTask(first!, { ok: true }), true);

      const second = await store.claimNextTask<{ order: number }>('engineer', 'worker-b', 1000);
      assert.strictEqual(second?.task.id, 'task-a');
      assert.strictEqual(await store.completeQueuedTask(second!), true);

      const tasks = await store.listQueuedTasks<{ order: number }>('engineer');
      assert.deepStrictEqual(tasks.map(task => task.status), ['completed', 'completed']);
      assert.deepStrictEqual(tasks[0].result, { ok: true });
    } finally {
      process.chdir(originalCwd);
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  test('filesystem queue delays retries and dead-letters exhausted tasks', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'xiaoba-task-retry-'));
    process.chdir(root);
    try {
      const store = new FileSystemTaskStore();
      await store.enqueueTask('review', 'task-1', { action: 'review' }, { maxAttempts: 2 });

      const first = await store.claimNextTask('review', 'worker-a', 1000);
      assert.ok(first);
      const retry = await store.failQueuedTask(first!, 'temporary', 30);
      assert.strictEqual(retry?.status, 'retry_wait');
      assert.strictEqual(await store.claimNextTask('review', 'worker-b', 1000), null);

      await new Promise(resolve => setTimeout(resolve, 35));
      const second = await store.claimNextTask('review', 'worker-b', 1000);
      assert.strictEqual(second?.task.attempts, 2);
      const dead = await store.failQueuedTask(second!, 'permanent');
      assert.strictEqual(dead?.status, 'dead_letter');
      assert.strictEqual(dead?.lastError, 'permanent');
      assert.strictEqual(await store.claimNextTask('review', 'worker-c', 1000), null);
    } finally {
      process.chdir(originalCwd);
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  test('filesystem queue recovers running work after its owner lease expires', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'xiaoba-task-recover-'));
    process.chdir(root);
    try {
      const store = new FileSystemTaskStore();
      await store.enqueueTask('recovery', 'task-1', { action: 'recover' }, { maxAttempts: 3 });
      const abandoned = await store.claimNextTask('recovery', 'worker-a', 20);
      assert.strictEqual(abandoned?.task.attempts, 1);
      await new Promise(resolve => setTimeout(resolve, 25));

      const recovered = await store.claimNextTask('recovery', 'worker-b', 1000);
      assert.strictEqual(recovered?.task.id, 'task-1');
      assert.strictEqual(recovered?.task.attempts, 2);
      assert.strictEqual(recovered?.task.lastError, 'owner lease expired');
      assert.strictEqual(await store.completeQueuedTask(recovered!), true);
    } finally {
      process.chdir(originalCwd);
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  test('filesystem queue requeues only retry/dead-letter work and resets execution state', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'xiaoba-task-requeue-'));
    process.chdir(root);
    try {
      const store = new FileSystemTaskStore();
      await store.enqueueTask('requeue', 'task-1', { secret: 'private request' }, { maxAttempts: 1 });
      assert.strictEqual(await store.requeueQueuedTask('requeue', 'task-1'), null);

      const claimed = await store.claimNextTask('requeue', 'worker-a', 1000);
      assert.ok(claimed);
      const dead = await store.failQueuedTask(claimed!, 'provider failed');
      assert.strictEqual(dead?.status, 'dead_letter');

      const requeued = await store.requeueQueuedTask<{ secret: string }>(
        'requeue',
        'task-1',
        { maxAttempts: 4 },
      );
      assert.strictEqual(requeued?.status, 'pending');
      assert.strictEqual(requeued?.attempts, 0);
      assert.strictEqual(requeued?.maxAttempts, 4);
      assert.strictEqual(requeued?.requeueCount, 1);
      assert.strictEqual(requeued?.lastError, undefined);
      assert.strictEqual(requeued?.ownerId, undefined);
      assert.deepStrictEqual(requeued?.payload, { secret: 'private request' });

      const replay = await store.claimNextTask('requeue', 'worker-b', 1000);
      assert.strictEqual(replay?.task.id, 'task-1');
      assert.strictEqual(replay?.task.attempts, 1);
      assert.strictEqual(await store.completeQueuedTask(replay!), true);
      assert.strictEqual(await store.requeueQueuedTask('requeue', 'task-1'), null);
    } finally {
      process.chdir(originalCwd);
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  test('Redis backend restores and lists tasks from a fresh store without KEYS', async () => {
    const data = new Map<string, string>();
    const client = {
      isOpen: true,
      async get(key: string) {
        return data.get(key) ?? null;
      },
      async eval(_script: string, input: { keys: string[]; arguments: string[] }) {
        const [taskKey, indexKey] = input.keys;
        const [id, payload] = input.arguments;
        const ids = JSON.parse(data.get(indexKey) || '[]') as string[];
        if (payload !== undefined) {
          if (!ids.includes(id)) ids.push(id);
          data.set(taskKey, payload);
          data.set(indexKey, JSON.stringify(ids));
          return 1;
        }
        data.delete(taskKey);
        if (input.keys[2]) data.delete(input.keys[2]);
        const remaining = ids.filter(item => item !== id);
        if (remaining.length > 0) data.set(indexKey, JSON.stringify(remaining));
        else data.delete(indexKey);
        return 1;
      },
      async set(key: string, value: string, options?: { NX?: boolean }) {
        if (options?.NX && data.has(key)) return null;
        data.set(key, value);
        return 'OK';
      },
      async close() {},
    };

    const writer = new RedisTaskStore('redis://unused', 'test:task:', () => client);
    await writer.saveTask('codex', 'job-1', { id: 'job-1', status: 'completed' }, {
      identity: { tenantId: 'tenant-r', taskId: 'job-1' },
    });

    const reader = new RedisTaskStore('redis://unused', 'test:task:', () => client);
    assert.deepStrictEqual(
      await reader.loadTask('codex', 'job-1'),
      { id: 'job-1', status: 'completed' },
    );
    assert.deepStrictEqual(
      await reader.listTasks('codex'),
      [{ id: 'job-1', status: 'completed' }],
    );
    assert.equal((await reader.loadTaskMetadata('codex', 'job-1'))?.identity?.tenantId, 'tenant-r');

    await reader.deleteTask('codex', 'job-1');
    assert.strictEqual(await reader.loadTask('codex', 'job-1'), undefined);
    assert.strictEqual(await reader.loadTaskMetadata('codex', 'job-1'), undefined);
    assert.deepStrictEqual(await reader.listTasks('codex'), []);
  });

  test('Redis backend blocks cross-tenant task load and filters task list', async () => {
    const data = new Map<string, string>();
    const client = {
      isOpen: true,
      async get(key: string) {
        return data.get(key) ?? null;
      },
      async eval(_script: string, input: { keys: string[]; arguments: string[] }) {
        const [taskKey, indexKey] = input.keys;
        const [id, payload] = input.arguments;
        const ids = JSON.parse(data.get(indexKey) || '[]') as string[];
        if (payload !== undefined) {
          if (!ids.includes(id)) ids.push(id);
          data.set(taskKey, payload);
          data.set(indexKey, JSON.stringify(ids));
          return 1;
        }
        return 1;
      },
      async set(key: string, value: string) {
        data.set(key, value);
        return 'OK';
      },
      async close() {},
    };

    const store = new RedisTaskStore('redis://unused', 'test:tenant-task:', () => client);
    await store.saveTask('codex', 'job-a', { id: 'job-a' }, {
      identity: { tenantId: 'tenant-a', workspaceId: 'workspace-a' },
    });
    await store.saveTask('codex', 'job-b', { id: 'job-b' }, {
      identity: { tenantId: 'tenant-b', workspaceId: 'workspace-a' },
    });

    await assert.rejects(
      () => store.loadTask('codex', 'job-b', { identity: { tenantId: 'tenant-a', workspaceId: 'workspace-a' } }),
      /CROSS_TENANT_STATE_ACCESS/,
    );
    assert.deepStrictEqual(
      await store.listTasks<{ id: string }>('codex', { identity: { tenantId: 'tenant-a', workspaceId: 'workspace-a' } }),
      [{ id: 'job-a' }],
    );
  });

  test('Redis task claims validate owner and token', async () => {
    const data = new Map<string, string>();
    const client = {
      isOpen: true,
      async get(key: string) {
        return data.get(key) ?? null;
      },
      async set(key: string, value: string, options?: { NX?: boolean }) {
        if (options?.NX && data.has(key)) return null;
        data.set(key, value);
        return 'OK';
      },
      async eval(script: string, input: { keys: string[]; arguments: string[] }) {
        const key = input.keys[0];
        const current = data.get(key);
        if (!current) return 0;
        const decoded = JSON.parse(current);
        const [token, ownerId] = input.arguments;
        if (decoded.token !== token || decoded.ownerId !== ownerId) return 0;
        if (script.includes("redis.call('DEL'")) {
          data.delete(key);
          return 1;
        }
        decoded.expiresAt = Number(input.arguments[2]);
        data.set(key, JSON.stringify(decoded));
        return 1;
      },
      async close() {},
    };
    const store = new RedisTaskStore('redis://unused', 'test:claim:', () => client);
    const claim = await store.acquireTaskClaim('codex', 'job-1', 'owner-a', 1000);
    assert.ok(claim);
    assert.strictEqual(await store.acquireTaskClaim('codex', 'job-1', 'owner-b', 1000), null);
    assert.strictEqual(await store.renewTaskClaim({ ...claim!, ownerId: 'owner-b' }, 1000), false);
    assert.strictEqual(await store.renewTaskClaim(claim!, 1000), true);
    assert.strictEqual(await store.releaseTaskClaim({ ...claim!, token: 'wrong' }), false);
    assert.strictEqual(await store.releaseTaskClaim(claim!), true);
    assert.ok(await store.acquireTaskClaim('codex', 'job-1', 'owner-b', 1000));
  });
});
