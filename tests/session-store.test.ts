import { afterEach, describe, test } from 'node:test';
import * as assert from 'node:assert';
import { randomUUID } from 'crypto';
import { FileSystemSessionStore, RedisSessionStore, SessionStore } from '../src/utils/session-store';
import type { Message } from '../src/types';

function system(content: string): Message {
  return { role: 'system', content };
}

describe('SessionStore', () => {
  const sessionKeys: string[] = [];

  afterEach(async () => {
    const store = SessionStore.getInstance();
    for (const key of sessionKeys.splice(0)) {
      await store.deleteSession(key);
    }
  });

  test('persists compacted runtime memory while dropping regenerated system prompts', async () => {
    const key = `test-session-store-${randomUUID()}`;
    sessionKeys.push(key);
    const store = SessionStore.getInstance();
    const messages: Message[] = [
      system('base system prompt regenerated at startup'),
      system('[surface:feishu:private] regenerated surface prompt'),
      system('[skill:demo]\nturn scoped skill prompt'),
      system('[compact_boundary] 10 older messages summarized.'),
      system('[session_memory]\n用户正在排查 runtime harness。'),
      system('[im_visible_transcript]\n最近用户已经看到的 IM 输出事实。'),
      system('[last_turn_anchor]\nUser Input:\n继续上次任务'),
      { role: 'user', content: '继续' },
      { role: 'user', content: 'transient', __injected: true },
    ];

    await store.saveContext(key, messages);
    const loaded = await store.loadContext(key);
    const loadedContent = loaded.map(message => String(message.content));

    assert.deepStrictEqual(
      loadedContent,
      [
        '[compact_boundary] 10 older messages summarized.',
        '[session_memory]\n用户正在排查 runtime harness。',
        '[im_visible_transcript]\n最近用户已经看到的 IM 输出事实。',
        '[last_turn_anchor]\nUser Input:\n继续上次任务',
        '继续',
      ],
    );
  });

  test('RedisSessionStore keeps the same durable session JSONL contract', async () => {
    const redisData = new Map<string, string>();
    const store = new SessionStore(new RedisSessionStore(
      'redis://127.0.0.1:6379/0',
      'test:session:',
      () => ({
        isOpen: true,
        set: async (key: string, value: string, options?: { NX?: boolean }) => {
          if (options?.NX && redisData.has(key)) return null;
          redisData.set(key, value);
          return 'OK';
        },
        get: async (key: string) => redisData.get(key) || null,
        exists: async (key: string) => redisData.has(key) ? 1 : 0,
        del: async (key: string) => {
          const existed = redisData.delete(key);
          return existed ? 1 : 0;
        },
        eval: async (script: string, options: { keys: string[]; arguments: string[] }) => {
          const key = options.keys[0];
          if (script.includes("version ~= tonumber")) {
            const current = redisData.get(key);
            const version = current ? JSON.parse(current).version : 0;
            const expected = Number(options.arguments[0]);
            if (version !== expected) return -1;
            redisData.set(key, options.arguments[1]);
            return expected + 1;
          }
          if (script.includes("decoded.state == 'pending'")) {
            const current = redisData.get(key);
            if (current && JSON.parse(current).state === 'pending') {
              redisData.delete(key);
              return 1;
            }
            return 0;
          }
          const token = options.arguments[0];
          if (redisData.get(key) !== token) return 0;
          if (script.includes("PEXPIRE")) return 1;
          return redisData.delete(key) ? 1 : 0;
        },
      }),
    ));

    const key = `redis-session-${randomUUID()}`;
    await store.saveContext(key, [
      system('regenerated prompt'),
      system('[session_memory]\nkeep this durable memory'),
      { role: 'user', content: 'restore me' },
      { role: 'assistant', content: 'restored' },
    ]);

    assert.equal(await store.hasSession(key), true);
    assert.deepEqual((await store.loadContext(key)).map(message => message.content), [
      '[session_memory]\nkeep this durable memory',
      'restore me',
      'restored',
    ]);

    await store.deleteSession(key);
    assert.equal(await store.hasSession(key), false);
  });

  test('session leases serialize writers and message claims are idempotent', async () => {
    const backend = new FileSystemSessionStore();
    const key = `lease-session-${randomUUID()}`;
    sessionKeys.push(key);

    const lease = await backend.acquireLease(key, 5000);
    assert.ok(lease);
    assert.equal(await backend.acquireLease(key, 5000), null);
    assert.equal(await backend.renewLease(lease!, 5000), true);

    assert.deepEqual(await backend.claimMessage(key, 'message-1'), { status: 'claimed' });
    assert.deepEqual(await backend.claimMessage(key, 'message-1'), { status: 'pending' });
    await backend.completeMessage(key, 'message-1', 'done');
    assert.deepEqual(await backend.claimMessage(key, 'message-1'), {
      status: 'completed',
      result: 'done',
    });

    await backend.releaseLease(lease!);
    assert.ok(await backend.acquireLease(key, 5000));
  });

  test('rejects stale durable session versions', async () => {
    const backend = new FileSystemSessionStore();
    const key = `version-session-${randomUUID()}`;
    sessionKeys.push(key);
    const version = await backend.saveContext(key, [{ role: 'user', content: 'v1' }], 0);
    assert.equal(version, 1);
    await assert.rejects(
      () => backend.saveContext(key, [{ role: 'user', content: 'stale' }], 0),
      /SESSION_VERSION_CONFLICT/,
    );
  });

  test('filesystem backend persists runtime identity metadata beside session context', async () => {
    const backend = new FileSystemSessionStore();
    const key = `identity-session-${randomUUID()}`;
    sessionKeys.push(key);

    await backend.saveContext(
      key,
      [{ role: 'user', content: 'remember identity' }],
      0,
      {
        identity: {
          tenantId: 'tenant-a',
          workspaceId: 'workspace-a',
          userId: 'user-a',
          agentId: 'agent-a',
          roleName: 'engineer-cat',
        },
      },
    );

    const snapshot = await backend.loadContext(key);
    assert.equal(snapshot.identity?.tenantId, 'tenant-a');
    assert.equal(snapshot.identity?.workspaceId, 'workspace-a');
    assert.equal(snapshot.identity?.userId, 'user-a');
    assert.equal(snapshot.identity?.agentId, 'agent-a');
    assert.equal(snapshot.identity?.roleName, 'engineer-cat');
  });

  test('filesystem backend blocks cross-tenant session restore when identity metadata conflicts', async () => {
    const backend = new FileSystemSessionStore();
    const key = `tenant-session-${randomUUID()}`;
    sessionKeys.push(key);

    await backend.saveContext(
      key,
      [{ role: 'user', content: 'tenant secret' }],
      0,
      { identity: { tenantId: 'tenant-a', workspaceId: 'workspace-a' } },
    );

    await assert.rejects(
      () => backend.loadContext(key, { identity: { tenantId: 'tenant-b', workspaceId: 'workspace-a' } }),
      /CROSS_TENANT_STATE_ACCESS/,
    );
    assert.deepEqual(
      (await backend.loadContext(key, { identity: { tenantId: 'tenant-a', workspaceId: 'workspace-a' } })).messages.map(item => item.content),
      ['tenant secret'],
    );
  });

  test('RedisSessionStore blocks cross-tenant session restore when envelope identity conflicts', async () => {
    const redisData = new Map<string, string>();
    const store = new RedisSessionStore(
      'redis://127.0.0.1:6379/0',
      'test:session-guard:',
      () => ({
        isOpen: true,
        set: async (key: string, value: string, options?: { NX?: boolean }) => {
          if (options?.NX && redisData.has(key)) return null;
          redisData.set(key, value);
          return 'OK';
        },
        get: async (key: string) => redisData.get(key) || null,
        exists: async (key: string) => redisData.has(key) ? 1 : 0,
        del: async (key: string) => {
          const existed = redisData.delete(key);
          return existed ? 1 : 0;
        },
        eval: async (script: string, options: { keys: string[]; arguments: string[] }) => {
          const key = options.keys[0];
          if (script.includes("version ~= tonumber")) {
            const current = redisData.get(key);
            const version = current ? JSON.parse(current).version : 0;
            const expected = Number(options.arguments[0]);
            if (version !== expected) return -1;
            redisData.set(key, options.arguments[1]);
            return expected + 1;
          }
          return 0;
        },
      }),
    );

    const key = `redis-tenant-session-${randomUUID()}`;
    await store.saveContext(
      key,
      [{ role: 'user', content: 'redis tenant secret' }],
      0,
      { identity: { tenantId: 'tenant-r', workspaceId: 'workspace-r' } },
    );

    await assert.rejects(
      () => store.loadContext(key, { identity: { tenantId: 'tenant-other', workspaceId: 'workspace-r' } }),
      /CROSS_TENANT_STATE_ACCESS/,
    );
    assert.deepEqual(
      (await store.loadContext(key, { identity: { tenantId: 'tenant-r', workspaceId: 'workspace-r' } })).messages.map(item => item.content),
      ['redis tenant secret'],
    );
  });
});
