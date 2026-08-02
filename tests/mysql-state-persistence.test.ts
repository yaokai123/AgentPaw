import { describe, test } from 'node:test';
import * as assert from 'node:assert';
import {
  buildEvidenceRow,
  buildMemoryRows,
  MysqlStatePersistence,
} from '../src/utils/mysql-state-persistence';
import {
  buildToolAuditRows,
  ToolAuditStore,
} from '../src/utils/tool-audit-store';
import type { MemoryFinalizationResult } from '../src/utils/memory-finalizer';

describe('MySQL state persistence mapping', () => {
  test('maps long-term memory records into stable relational rows', () => {
    const result: MemoryFinalizationResult = {
      version: 1,
      sessionKeyHash: 'hash-1',
      sessionType: 'cli',
      identity: {
        tenantId: 'tenant-a',
        workspaceId: 'workspace-a',
        userId: 'user-a',
        agentId: 'agent-a',
        taskId: 'task-a',
        roleName: 'memory-cat',
      },
      source: 'session_close',
      updatedAt: '2026-06-05T00:00:00.000Z',
      memoryPath: 'memory/sessions/hash-1/MEMORY.md',
      added: [],
      totalRecords: 1,
      records: [
        {
          id: 'preference-abc',
          kind: 'preference',
          text: 'User prefers concise Chinese replies.',
          source: { kind: 'transcript', messageIndex: 1, role: 'user' },
          confidence: 'high',
          firstSeenAt: '2026-06-05T00:00:00.000Z',
          updatedAt: '2026-06-05T00:00:01.000Z',
        },
      ],
    };

    assert.deepEqual(buildMemoryRows(result), [
      {
        sessionKeyHash: 'hash-1',
        memoryId: 'preference-abc',
        kind: 'preference',
        text: 'User prefers concise Chinese replies.',
        confidence: 'high',
        sourceJson: '{"kind":"transcript","messageIndex":1,"role":"user"}',
        firstSeenAt: '2026-06-05 00:00:00.000',
        updatedAt: '2026-06-05 00:00:01.000',
        tenantId: 'tenant-a',
        workspaceId: 'workspace-a',
        userId: 'user-a',
        agentId: 'agent-a',
        taskId: 'task-a',
        roleName: 'memory-cat',
        metadataJson: '{"identity":{"tenantId":"tenant-a","workspaceId":"workspace-a","userId":"user-a","agentId":"agent-a","taskId":"task-a","roleName":"memory-cat"}}',
      },
    ]);
  });

  test('maps long-term memory without identity into nullable metadata columns', () => {
    const result: MemoryFinalizationResult = {
      version: 1,
      sessionKeyHash: 'hash-local',
      sessionType: 'cli',
      source: 'session_close',
      updatedAt: '2026-06-05T00:00:00.000Z',
      memoryPath: 'memory/sessions/hash-local/MEMORY.md',
      added: [],
      totalRecords: 1,
      records: [
        {
          id: 'fact-local',
          kind: 'fact',
          text: 'User name is Demo.',
          source: { kind: 'transcript', messageIndex: 1, role: 'user' },
          confidence: 'high',
          firstSeenAt: '2026-06-05T00:00:00.000Z',
          updatedAt: '2026-06-05T00:00:00.000Z',
        },
      ],
    };

    const [row] = buildMemoryRows(result);
    assert.equal(row.tenantId, null);
    assert.equal(row.workspaceId, null);
    assert.equal(row.userId, null);
    assert.equal(row.metadataJson, '{}');
  });

  test('maps session log entries into structured evidence rows', () => {
    const row = buildEvidenceRow({
      schema_version: 2,
      entry_type: 'runtime',
      event_id: 'runtime-1',
      timestamp: '2026-06-05T00:00:00.000Z',
      session_id: 'user:demo',
      session_type: 'feishu',
      level: 'INFO',
      message: 'handled',
    });

    assert.equal(row.eventId, 'runtime-1');
    assert.equal(row.entryType, 'runtime');
    assert.equal(row.sessionId, 'user:demo');
    assert.equal(row.sessionType, 'feishu');
    assert.equal(row.timestamp, '2026-06-05 00:00:00.000');
    assert.equal(row.tenantId, null);
    assert.equal(row.metadataJson, '{}');
    assert.match(row.payloadJson, /"message":"handled"/);
  });

  test('extracts runtime identity metadata from tool audit evidence', () => {
    const row = buildEvidenceRow({
      schema_version: 2,
      entry_type: 'turn',
      turn_id: 'turn-1',
      timestamp: '2026-06-05T00:00:00.000Z',
      session_id: 'user:demo',
      session_type: 'feishu',
      user_input: 'run task',
      assistant: {
        text: 'done',
        tool_calls: [
          {
            name: 'execute_shell',
            arguments: '{}',
            result_preview: 'ok',
            status: 'success',
            audit_evidence: {
              decision: 'allow',
              reason: 'allowed',
              policy: 'env',
              identity: {
                tenantId: 'tenant-a',
                workspaceId: 'workspace-a',
                userId: 'user-a',
                agentId: 'engineer-cat',
                taskId: 'task-a',
                roleName: 'engineer-cat',
              },
            },
          },
        ],
      },
    } as any);

    assert.equal(row.tenantId, 'tenant-a');
    assert.equal(row.workspaceId, 'workspace-a');
    assert.equal(row.userId, 'user-a');
    assert.equal(row.agentId, 'engineer-cat');
    assert.equal(row.taskId, 'task-a');
    assert.equal(row.roleName, 'engineer-cat');
    assert.match(row.metadataJson, /"tenantId":"tenant-a"/);
  });

  test('maps tool authorization audit evidence into queryable MySQL audit rows', () => {
    const [row] = buildToolAuditRows({
      schema_version: 2,
      entry_type: 'turn',
      turn_id: 'turn-audit-1',
      turn: 3,
      timestamp: '2026-06-20T01:00:00.000Z',
      session_id: 'user:demo',
      session_type: 'feishu',
      user: { text: 'run' },
      assistant: {
        text: '',
        tool_calls: [{
          id: 'call-a',
          name: 'execute_shell',
          arguments: {},
          result: 'blocked',
          status: 'blocked',
          error_code: 'POLICY_DENIED',
          audit_evidence: {
            type: 'tool_authorization',
            decision: 'denied',
            toolName: 'execute_shell',
            policyId: 'tenant-rbac:tenant:tenant-a:deny',
            risk: 'high',
            tenantId: 'tenant-a',
            workspaceId: 'workspace-a',
            userId: 'user-a',
            roleName: 'engineer-cat',
            resourceScope: 'command:echo ok',
            reason: 'denied by policy',
            timestamp: '2026-06-20T01:00:01.000Z',
          },
        }],
      },
      tokens: { prompt: 1, completion: 1 },
    });

    assert.equal(row.decision, 'denied');
    assert.equal(row.toolName, 'execute_shell');
    assert.equal(row.tenantId, 'tenant-a');
    assert.equal(row.userId, 'user-a');
    assert.equal(row.policyId, 'tenant-rbac:tenant:tenant-a:deny');
    assert.equal(row.timestamp, '2026-06-20 01:00:01.000');
    assert.equal(row.turn, 3);
  });

  test('bounded persistence queue drains asynchronous evidence writes', async () => {
    const previousEnabled = process.env.XIAOBA_EVIDENCE_MYSQL_ENABLED;
    const previousDsn = process.env.XIAOBA_MYSQL_DSN;
    process.env.XIAOBA_EVIDENCE_MYSQL_ENABLED = 'true';
    process.env.XIAOBA_MYSQL_DSN = 'mysql://user:pass@127.0.0.1:3306/xiaoba';
    const executions: Array<{ sql: string; params?: unknown[] }> = [];
    MysqlStatePersistence.setMysqlModuleForTest({
      createPool: () => ({
        execute: async (sql: string, params?: unknown[]) => {
          executions.push({ sql, params });
          return [];
        },
      }),
    });

    try {
      MysqlStatePersistence.persistEvidence({
        schema_version: 2,
        entry_type: 'runtime',
        event_id: 'queued-runtime-1',
        timestamp: '2026-06-07T00:00:00.000Z',
        session_id: 'user:queue',
        session_type: 'test',
        level: 'INFO',
        message: 'queued',
      });
      assert.equal(await MysqlStatePersistence.flush(2000), true);
      assert.equal(MysqlStatePersistence.getQueueStats().queued, 0);
      assert.equal(executions.length, 1);
      assert.match(executions[0].sql, /INSERT INTO xiaoba_structured_evidence/);
    } finally {
      MysqlStatePersistence.setMysqlModuleForTest(null);
      if (previousEnabled === undefined) delete process.env.XIAOBA_EVIDENCE_MYSQL_ENABLED;
      else process.env.XIAOBA_EVIDENCE_MYSQL_ENABLED = previousEnabled;
      if (previousDsn === undefined) delete process.env.XIAOBA_MYSQL_DSN;
      else process.env.XIAOBA_MYSQL_DSN = previousDsn;
    }
  });

  test('structured evidence persistence also writes tool authorization audit rows', async () => {
    const previousEnabled = process.env.XIAOBA_EVIDENCE_MYSQL_ENABLED;
    const previousDsn = process.env.XIAOBA_MYSQL_DSN;
    process.env.XIAOBA_EVIDENCE_MYSQL_ENABLED = 'true';
    process.env.XIAOBA_MYSQL_DSN = 'mysql://user:pass@127.0.0.1:3306/xiaoba';
    const executions: Array<{ sql: string; params?: unknown[] }> = [];
    const mysqlModule = {
      createPool: () => ({
        execute: async (sql: string, params?: unknown[]) => {
          executions.push({ sql, params });
          return [];
        },
      }),
    };
    MysqlStatePersistence.setMysqlModuleForTest(mysqlModule);
    ToolAuditStore.setMysqlModuleForTest(mysqlModule);

    try {
      MysqlStatePersistence.persistEvidence({
        schema_version: 2,
        entry_type: 'turn',
        turn_id: 'queued-turn-audit',
        turn: 1,
        timestamp: '2026-06-20T01:00:00.000Z',
        session_id: 'user:audit',
        session_type: 'test',
        user: { text: 'run' },
        assistant: {
          text: '',
          tool_calls: [{
            id: 'call-audit',
            name: 'execute_shell',
            arguments: {},
            result: 'blocked',
            status: 'blocked',
            audit_evidence: {
              type: 'tool_authorization',
              decision: 'denied',
              toolName: 'execute_shell',
              policyId: 'tenant-rbac:tenant:tenant-a:deny',
              risk: 'high',
              tenantId: 'tenant-a',
              timestamp: '2026-06-20T01:00:01.000Z',
            },
          }],
        },
        tokens: { prompt: 1, completion: 1 },
      });
      assert.equal(await MysqlStatePersistence.flush(2000), true);
      assert.ok(executions.some(item => /INSERT INTO xiaoba_structured_evidence/.test(item.sql)));
      assert.ok(executions.some(item => /INSERT INTO xiaoba_tool_authorization_audit/.test(item.sql)));
    } finally {
      MysqlStatePersistence.setMysqlModuleForTest(null);
      await ToolAuditStore.close();
      ToolAuditStore.setMysqlModuleForTest(null);
      if (previousEnabled === undefined) delete process.env.XIAOBA_EVIDENCE_MYSQL_ENABLED;
      else process.env.XIAOBA_EVIDENCE_MYSQL_ENABLED = previousEnabled;
      if (previousDsn === undefined) delete process.env.XIAOBA_MYSQL_DSN;
      else process.env.XIAOBA_MYSQL_DSN = previousDsn;
    }
  });
});
