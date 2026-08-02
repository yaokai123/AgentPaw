import { afterEach, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import * as http from 'http';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { createCostCenterRouter } from '../src/dashboard/routes/api';
import { CostEventStore } from '../src/utils/cost-event-store';

const previousEnv = { ...process.env };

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

describe('Dashboard cost API', () => {
  let server: http.Server | null = null;
  let baseUrl = '';
  let mysqlCalls: Array<{ sql: string; params: unknown[] }> = [];

  beforeEach(async () => {
    process.env = { ...previousEnv };
    process.env.XIAOBA_COST_BUDGET_POLICY_PATH = pathForTestPolicy();
    process.env.XIAOBA_COST_PRESET_PATH = pathForTestPolicy();
    process.env.XIAOBA_COST_BACKEND = 'mysql';
    process.env.XIAOBA_MYSQL_DSN = 'mysql://user:pass@127.0.0.1:3306/xiaoba';
    mysqlCalls = [];
    CostEventStore.setMysqlModuleForTest({
      createPool: () => ({
        execute: async (sql: string, params: unknown[] = []) => {
          mysqlCalls.push({ sql, params });
          if (/SQL_CALC_FOUND_ROWS/.test(sql)) {
            return [[{
              event_id: 'cost-1',
              occurred_at: '2026-06-20 01:00:00.000',
              event_type: 'provider_usage',
              provider: 'deepseek',
              model: 'deepseek-chat',
              phase: 'chat',
              skill_name: null,
              prompt_tokens: 100,
              completion_tokens: 50,
              total_tokens: 150,
              estimated_prompt_tokens: 0,
              tool_definition_tokens: 0,
              selected_tool_definition_tokens: 0,
              saved_tool_definition_tokens: 12,
              raw_chars: 0,
              reference_chars: 0,
              saved_chars: 44,
              estimated_cost_usd: '0.0002',
              budget_decision: null,
              cache_hit: null,
              tenant_id: 'tenant-a',
              workspace_id: null,
              user_id: 'user-a',
              agent_id: null,
              session_id: 'session-a',
              session_type: 'feishu',
              task_id: null,
              role_name: 'engineer-cat',
              turn_number: 1,
              metadata_json: '{}',
            }]];
          }
          if (/FOUND_ROWS/.test(sql)) return [[{ total: 8 }]];
          if (/SUM\(prompt_tokens\)/.test(sql)) return [[{
            promptTokens: 100,
            completionTokens: 50,
            totalTokens: 150,
            actualProviderTokens: 150,
            providerUsageEvents: 1,
            estimatedPromptTokens: 90,
            savedToolDefinitionTokens: 12,
            savedChars: 44,
            estimatedCostUsd: 0.0002,
          }]];
          if (/GROUP BY provider/.test(sql)) return [[{ label: 'deepseek', value: 150 }]];
          if (/GROUP BY model/.test(sql)) return [[{ label: 'deepseek-chat', value: 150 }]];
          if (/GROUP BY tenant_id/.test(sql)) return [[{ label: 'tenant-a', value: 150 }]];
          if (/GROUP BY event_type/.test(sql)) return [[{ label: 'provider_usage', value: 150 }]];
          if (/GROUP BY role_name/.test(sql)) return [[{ label: 'engineer-cat', value: 150 }]];
          if (/GROUP BY skill_name/.test(sql)) return [[{ label: 'unknown', value: 150 }]];
          return [[]];
        },
      }),
    });
    const app = express();
    app.use(express.json());
    app.use('/api', createCostCenterRouter());
    const listening = await listen(app);
    server = listening.server;
    baseUrl = listening.baseUrl;
  });

  afterEach(async () => {
    if (server) await new Promise(resolve => server!.close(resolve));
    server = null;
    await CostEventStore.close();
    process.env = { ...previousEnv };
    CostEventStore.setMysqlModuleForTest(null);
  });

  test('lists aggregates paginates and exports cost events', async () => {
    const result = await fetch(`${baseUrl}/api/cost/events?tenantId=tenant-a&limit=1&offset=2`);
    assert.equal(result.status, 200);
    const body = await result.json() as any;
    assert.equal(body.backend, 'mysql');
    assert.equal(body.total, 8);
    assert.equal(body.events[0].provider, 'deepseek');
    assert.equal(body.aggregates.totals.totalTokens, 150);
    assert.equal(body.aggregates.totals.actualProviderTokens, 150);
    assert.equal(body.aggregates.byModel['deepseek-chat'], 150);
    assert.equal(body.aggregates.byRole['engineer-cat'], 150);

    const csv = await fetch(`${baseUrl}/api/cost/events?tenantId=tenant-a&format=csv`);
    assert.equal(csv.status, 200);
    assert.match(csv.headers.get('content-type') || '', /text\/csv/);
    assert.match(await csv.text(), /provider_usage/);
  });

  test('loads saves and validates budget policies', async () => {
    const initial = await fetch(`${baseUrl}/api/cost/budgets`);
    assert.equal(initial.status, 200);
    const initialBody = await initial.json() as any;
    assert.equal(initialBody.document.schema_version, 1);

    const saved = await fetch(`${baseUrl}/api/cost/budgets`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        schema_version: 1,
        tenants: {
          'tenant-a': { dailyTokenLimit: 1000, alertOnly: true },
        },
      }),
    });
    assert.equal(saved.status, 200);
    const savedBody = await saved.json() as any;
    assert.equal(savedBody.ok, true);
    assert.equal(savedBody.document.tenants['tenant-a'].dailyTokenLimit, 1000);

    const validated = await fetch(`${baseUrl}/api/cost/budgets/validate`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ schema_version: 1, defaults: { perTurnEstimatedTokenLimit: 250 } }),
    });
    assert.equal(validated.status, 200);
    assert.equal((await validated.json() as any).document.defaults.perTurnEstimatedTokenLimit, 250);
  });

  test('lists budget alerts through a dedicated route', async () => {
    const result = await fetch(`${baseUrl}/api/cost/alerts?tenantId=tenant-a`);
    assert.equal(result.status, 200);
    const body = await result.json() as any;
    assert.equal(body.backend, 'mysql');
  });

  test('exposes tool-schema selections as advisory strategy decisions', async () => {
    const result = await fetch(`${baseUrl}/api/cost/strategy-decisions?tenantId=tenant-a`);
    assert.equal(result.status, 200);
    const body = await result.json() as any;
    assert.equal(body.mode, 'advisory');
    assert.match(body.notice, /do not automatically change/);
    const pageQuery = mysqlCalls.find(call => /SQL_CALC_FOUND_ROWS/.test(call.sql));
    assert.ok(pageQuery);
    assert.ok(pageQuery.params.includes('tool_schema_selection'));
  });

  test('normalizes cost alert query limits and offsets', async () => {
    const result = await fetch(`${baseUrl}/api/cost/alerts?tenantId=tenant-a&limit=999999&offset=not-a-number&eventType=provider_usage`);
    assert.equal(result.status, 200);
    const body = await result.json() as any;
    assert.equal(body.backend, 'mysql');
    assert.equal(body.limit, 500);
    assert.equal(body.offset, 0);
    const pageQuery = mysqlCalls.find(call => /SQL_CALC_FOUND_ROWS/.test(call.sql));
    assert.ok(pageQuery);
    assert.deepEqual(pageQuery.params.slice(-3), ['budget_decision', 500, 0]);
  });

  test('manages cost report presets and serves skill quality rollups', async () => {
    const presets = await fetch(`${baseUrl}/api/cost/presets`);
    assert.equal(presets.status, 200);
    const presetBody = await presets.json() as any;
    assert.ok(presetBody.presets.some((preset: any) => preset.id === 'skill-quality-7d'));

    const saved = await fetch(`${baseUrl}/api/cost/presets`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify([{ id: 'tenant-a-week', label: 'Tenant A week', query: { tenantId: 'tenant-a', limit: 250 } }]),
    });
    assert.equal(saved.status, 200);
    const savedBody = await saved.json() as any;
    assert.equal(savedBody.ok, true);
    assert.equal(savedBody.presets[0].id, 'tenant-a-week');

    const filtered = await fetch(`${baseUrl}/api/cost/events?preset=tenant-a-week`);
    assert.equal(filtered.status, 200);
    assert.equal((await filtered.json() as any).backend, 'mysql');

    const quality = await fetch(`${baseUrl}/api/cost/reports/skill-quality?tenantId=tenant-a`);
    assert.equal(quality.status, 200);
    const qualityBody = await quality.json() as any;
    assert.equal(qualityBody.rows[0].roleName, 'engineer-cat');
    assert.equal(qualityBody.rows[0].totalTokens, 150);

    const kpis = await fetch(`${baseUrl}/api/cost/reports/kpis?tenantId=tenant-a`);
    assert.equal(kpis.status, 200);
    const kpiBody = await kpis.json() as any;
    assert.equal(kpiBody.kpis.totalTokens, 150);
    assert.equal(kpiBody.kpis.providerCalls, 1);
    assert.equal(kpiBody.kpis.topRole.label, 'engineer-cat');
    assert.equal(kpiBody.kpis.topModel.label, 'deepseek-chat');
  });
});

function pathForTestPolicy(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xiaoba-cost-api-'));
  return path.join(dir, 'policy.json');
}
