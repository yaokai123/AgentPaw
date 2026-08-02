import { afterEach, beforeEach, describe, test } from 'node:test';
import * as assert from 'node:assert';
import express from 'express';
import * as fs from 'fs';
import * as http from 'http';
import * as os from 'os';
import * as path from 'path';
import { createToolPolicyRouter } from '../src/dashboard/routes/api';
import { ToolAuditStore } from '../src/utils/tool-audit-store';

const originalCwd = process.cwd();
const originalPolicyPath = process.env.XIAOBA_TOOL_POLICY_PATH;
const originalMysqlDsn = process.env.XIAOBA_MYSQL_DSN;

async function listen(app: express.Express): Promise<{ server: http.Server; baseUrl: string }> {
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve, reject) => {
    server.once('listening', resolve);
    server.once('error', reject);
  });
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  return { server, baseUrl: `http://127.0.0.1:${address.port}` };
}

describe('Dashboard policy API', () => {
  let testRoot = '';
  let server: http.Server | null = null;
  let baseUrl = '';

  beforeEach(async () => {
    testRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'xiaoba-dashboard-policy-'));
    process.chdir(testRoot);
    process.env.XIAOBA_TOOL_POLICY_PATH = path.join(testRoot, 'data', 'policies', 'tool-rbac.json');
    delete process.env.XIAOBA_MYSQL_DSN;
    const app = express();
    app.use(express.json({ limit: '1mb' }));
    app.use('/api', createToolPolicyRouter());
    const listening = await listen(app);
    server = listening.server;
    baseUrl = listening.baseUrl;
  });

  afterEach(async () => {
    if (server) await new Promise(resolve => server!.close(resolve));
    server = null;
    await ToolAuditStore.close();
    process.chdir(originalCwd);
    if (testRoot) fs.rmSync(testRoot, { recursive: true, force: true });
    if (originalPolicyPath === undefined) delete process.env.XIAOBA_TOOL_POLICY_PATH;
    else process.env.XIAOBA_TOOL_POLICY_PATH = originalPolicyPath;
    if (originalMysqlDsn === undefined) delete process.env.XIAOBA_MYSQL_DSN;
    else process.env.XIAOBA_MYSQL_DSN = originalMysqlDsn;
    ToolAuditStore.setMysqlModuleForTest(null);
  });

  test('creates, reads, updates, and deletes tenant tool policies', async () => {
    const headers = { 'content-type': 'application/json' };

    const create = await fetch(`${baseUrl}/api/policies/tools/tenants/tenant-a`, {
      method: 'PUT',
      headers,
      body: JSON.stringify({
        allow: ['read_file', 'grep'],
        roles: {
          'engineer-cat': { allow: ['execute_shell'] },
        },
        resources: [{
          id: 'block-prod',
          effect: 'deny',
          tools: ['read_file'],
          resourceIncludes: 'prod-secret',
        }],
      }),
    });
    assert.equal(create.status, 200);
    const created = await create.json() as any;
    assert.equal(created.ok, true);
    assert.equal(created.tenantId, 'tenant-a');
    assert.ok(fs.existsSync(process.env.XIAOBA_TOOL_POLICY_PATH!));

    const get = await fetch(`${baseUrl}/api/policies/tools/tenants/tenant-a`, { headers });
    assert.equal(get.status, 200);
    const loaded = await get.json() as any;
    assert.deepEqual(loaded.policy.allow, ['read_file', 'grep']);
    assert.deepEqual(loaded.policy.roles['engineer-cat'].allow, ['execute_shell']);

    const all = await fetch(`${baseUrl}/api/policies/tools`, { headers });
    assert.equal(all.status, 200);
    const document = await all.json() as any;
    assert.equal(document.exists, true);
    assert.ok(document.document.tenants['tenant-a']);

    const del = await fetch(`${baseUrl}/api/policies/tools/tenants/tenant-a`, {
      method: 'DELETE',
      headers,
    });
    assert.equal(del.status, 200);
    assert.equal((await del.json() as any).deleted, true);

    const missing = await fetch(`${baseUrl}/api/policies/tools/tenants/tenant-a`, { headers });
    assert.equal(missing.status, 404);
  });

  test('rejects invalid tenant policy documents', async () => {
    const result = await fetch(`${baseUrl}/api/policies/tools/tenants/bad%20tenant`, {
      method: 'PUT',
      headers: {
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        resources: [{ effect: 'deny', tools: ['read_file'] }],
      }),
    });
    assert.equal(result.status, 400);
  });

  test('lists tool authorization audit events from session logs', async () => {
    const logDir = path.join(testRoot, 'logs', 'sessions', 'chat', '2026-06-20');
    fs.mkdirSync(logDir, { recursive: true });
    fs.writeFileSync(path.join(logDir, 'chat_demo.jsonl'), `${JSON.stringify({
      schema_version: 2,
      entry_type: 'turn',
      turn_id: 'chat_demo.turn.1',
      turn: 1,
      timestamp: '2026-06-20T01:00:00.000Z',
      session_id: 'demo',
      session_type: 'chat',
      user: { text: 'run command' },
      assistant: {
        text: '',
        tool_calls: [{
          id: 'tool-1',
          tool_call_id: 'tool-1',
          name: 'execute_shell',
          arguments: { command: 'echo ok' },
          result: 'Execution blocked',
          status: 'blocked',
          error_code: 'POLICY_DENIED',
          audit_evidence: {
            type: 'tool_authorization',
            decision: 'denied',
            toolName: 'execute_shell',
            policyId: 'tenant-rbac:tenant:tenant-a:deny',
            risk: 'high',
            tenantId: 'tenant-a',
            userId: 'user-a',
            roleName: 'engineer-cat',
            resourceScope: 'command:echo ok',
            reason: 'denied by policy',
            timestamp: '2026-06-20T01:00:01.000Z',
          },
        }],
      },
      tokens: { prompt: 1, completion: 1 },
    })}\n`, 'utf-8');

    const result = await fetch(`${baseUrl}/api/policies/tools/audit/events?tenantId=tenant-a&decision=denied`);
    assert.equal(result.status, 200);
    const body = await result.json() as any;
    assert.equal(body.scannedFiles, 1);
    assert.equal(body.events.length, 1);
    assert.equal(body.events[0].toolName, 'execute_shell');
    assert.equal(body.events[0].tenantId, 'tenant-a');
    assert.equal(body.events[0].policyId, 'tenant-rbac:tenant:tenant-a:deny');
    assert.equal(body.events[0].errorCode, 'POLICY_DENIED');
  });

  test('lists, aggregates, paginates, and exports MySQL tool authorization audit events', async () => {
    process.env.XIAOBA_MYSQL_DSN = 'mysql://user:pass@127.0.0.1:3306/xiaoba';
    ToolAuditStore.setMysqlModuleForTest({
      createPool: () => ({
        execute: async (sql: string) => {
          if (/FROM xiaoba_tool_authorization_audit[\s\S]*ORDER BY occurred_at DESC/.test(sql)) {
            return [[{
              audit_id: 'audit-1',
              occurred_at: '2026-06-20 01:00:01.000',
              decision: 'denied',
              tool_name: 'execute_shell',
              requested_name: null,
              policy_id: 'tenant-rbac:tenant:tenant-a:deny',
              risk: 'high',
              reason: 'denied by policy',
              resource_scope: 'command:echo ok',
              resource_type: 'command',
              resource_action: 'execute',
              resource_sensitivity: null,
              args_preview: null,
              status: 'blocked',
              error_code: 'POLICY_DENIED',
              tenant_id: 'tenant-a',
              workspace_id: 'workspace-a',
              user_id: 'user-a',
              agent_id: null,
              session_id: 'user:audit',
              session_type: 'test',
              task_id: null,
              role_name: 'engineer-cat',
              turn_id: 'turn-1',
              turn_number: 1,
              tool_call_id: 'call-1',
              metadata_json: '{}',
            }]];
          }
          if (/SELECT COUNT\(\*\) AS total/.test(sql)) return [[{ total: 7 }]];
          if (/GROUP BY decision/.test(sql)) return [[{ label: 'denied', count: 6 }, { label: 'allowed', count: 1 }]];
          if (/GROUP BY tool_name/.test(sql)) return [[{ label: 'execute_shell', count: 6 }]];
          if (/GROUP BY policy_id/.test(sql)) return [[{ label: 'tenant-rbac:tenant:tenant-a:deny', count: 6 }]];
          return [[]];
        },
      }),
    });

    const result = await fetch(`${baseUrl}/api/policies/tools/audit/events?tenantId=tenant-a&limit=1&offset=2`);
    assert.equal(result.status, 200);
    const body = await result.json() as any;
    assert.equal(body.backend, 'mysql');
    assert.equal(body.total, 7);
    assert.equal(body.limit, 1);
    assert.equal(body.offset, 2);
    assert.equal(body.events[0].toolName, 'execute_shell');
    assert.equal(body.aggregates.byDecision.denied, 6);

    const csv = await fetch(`${baseUrl}/api/policies/tools/audit/events?tenantId=tenant-a&format=csv`);
    assert.equal(csv.status, 200);
    assert.match(csv.headers.get('content-type') || '', /text\/csv/);
    assert.match(await csv.text(), /execute_shell/);
  });

  test('manages tenant users roles and audit report presets', async () => {
    const headers = { 'content-type': 'application/json' };

    const role = await fetch(`${baseUrl}/api/policies/tools/tenants/tenant-a/roles/developer`, {
      method: 'PUT',
      headers,
      body: JSON.stringify({
        allow: ['read_file'],
        resources: [{ id: 'workspace-read', effect: 'allow', tools: ['read_file'], actions: ['read'], requireWorkspace: true }],
      }),
    });
    assert.equal(role.status, 200);
    assert.deepEqual((await role.json() as any).role.allow, ['read_file']);

    const user = await fetch(`${baseUrl}/api/policies/tools/tenants/tenant-a/users/user-a`, {
      method: 'PUT',
      headers,
      body: JSON.stringify({ status: 'active', roles: ['developer'] }),
    });
    assert.equal(user.status, 200);
    assert.deepEqual((await user.json() as any).user.roles, ['developer']);

    const presets = await fetch(`${baseUrl}/api/policies/tools/audit/presets`);
    assert.equal(presets.status, 200);
    assert.ok((await presets.json() as any).presets.some((preset: any) => preset.id === 'denied-24h'));

    const custom = await fetch(`${baseUrl}/api/policies/tools/audit/presets`, {
      method: 'PUT',
      headers,
      body: JSON.stringify([{ id: 'secret-week', label: 'Secret week', query: { resourceSensitivity: 'secret', limit: 50 } }]),
    });
    assert.equal(custom.status, 200);
    assert.equal((await custom.json() as any).presets[0].id, 'secret-week');

    const deleteUser = await fetch(`${baseUrl}/api/policies/tools/tenants/tenant-a/users/user-a`, { method: 'DELETE' });
    assert.equal(deleteUser.status, 200);
    assert.equal((await deleteUser.json() as any).deleted, true);

    const deleteRole = await fetch(`${baseUrl}/api/policies/tools/tenants/tenant-a/roles/developer`, { method: 'DELETE' });
    assert.equal(deleteRole.status, 200);
    assert.equal((await deleteRole.json() as any).deleted, true);
  });
});
