import { afterEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { buildCostEventRow, CostEventStore } from '../src/utils/cost-event-store';

const previousEnv = { ...process.env };

describe('CostEventStore', () => {
  afterEach(async () => {
    await CostEventStore.close();
    process.env = { ...previousEnv };
    CostEventStore.setMysqlModuleForTest(null);
  });

  test('builds provider usage rows with identity and configured pricing', () => {
    process.env.XIAOBA_COST_PRICING_JSON = JSON.stringify({
      'openai/gpt-test': { inputPerMillion: 2, outputPerMillion: 8 },
    });
    const row = buildCostEventRow({
      eventType: 'provider_usage',
      provider: 'openai',
      model: 'gpt-test',
      promptTokens: 1000,
      completionTokens: 500,
      identity: {
        tenantId: 'tenant-a',
        workspaceId: 'workspace-a',
        userId: 'user-a',
        sessionId: 'session-a',
        roleName: 'engineer-cat',
      },
    });

    assert.equal(row.totalTokens, 1500);
    assert.equal(row.estimatedCostUsd, 0.006);
    assert.equal(row.tenantId, 'tenant-a');
    assert.equal(row.roleName, 'engineer-cat');
  });

  test('records and queries local cost events with aggregates', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'xiaoba-cost-events-'));
    process.env.XIAOBA_COST_BACKEND = 'jsonl';
    process.env.XIAOBA_COST_LOG_ROOT = root;

    await CostEventStore.record({
      eventType: 'provider_usage',
      provider: 'deepseek',
      model: 'deepseek-chat',
      promptTokens: 10,
      completionTokens: 5,
      identity: { tenantId: 'tenant-a', userId: 'user-a' },
    });
    await CostEventStore.record({
      eventType: 'tool_schema_selection',
      savedToolDefinitionTokens: 42,
      identity: { tenantId: 'tenant-a', userId: 'user-a' },
    });

    const result = await CostEventStore.query({ tenantId: 'tenant-a' });
    assert.equal(result.backend, 'jsonl');
    assert.equal(result.total, 2);
    assert.equal(result.aggregates.totals.totalTokens, 15);
    assert.equal(result.aggregates.totals.actualProviderTokens, 15);
    assert.equal(result.aggregates.totals.providerUsageEvents, 1);
    assert.equal(result.aggregates.totals.savedToolDefinitionTokens, 42);
    assert.equal(result.aggregates.byTenant['tenant-a'], 15);
    assert.equal(result.aggregates.byRole.unknown, 15);

    fs.rmSync(root, { recursive: true, force: true });
  });

  test('queries MySQL cost events with pagination and totals', async () => {
    process.env.XIAOBA_COST_BACKEND = 'mysql';
    process.env.XIAOBA_MYSQL_DSN = 'mysql://user:pass@127.0.0.1:3306/xiaoba';
    CostEventStore.setMysqlModuleForTest({
      createPool: () => ({
        execute: async (sql: string) => {
          if (/SQL_CALC_FOUND_ROWS/.test(sql)) {
            return [[{
              event_id: 'cost-1',
              occurred_at: '2026-06-20 01:00:00.000',
              event_type: 'provider_usage',
              provider: 'deepseek',
              model: 'deepseek-chat',
              phase: 'chat',
              skill_name: null,
              prompt_tokens: 20,
              completion_tokens: 10,
              total_tokens: 30,
              estimated_prompt_tokens: 0,
              tool_definition_tokens: 0,
              selected_tool_definition_tokens: 0,
              saved_tool_definition_tokens: 0,
              raw_chars: 0,
              reference_chars: 0,
              saved_chars: 0,
              estimated_cost_usd: '0.0001',
              budget_decision: null,
              cache_hit: null,
              tenant_id: 'tenant-a',
              workspace_id: null,
              user_id: 'user-a',
              agent_id: null,
              session_id: 'session-a',
              session_type: 'cli',
              task_id: null,
              role_name: 'engineer-cat',
              turn_number: 1,
              metadata_json: '{}',
            }]];
          }
          if (/FOUND_ROWS/.test(sql)) return [[{ total: 3 }]];
          if (/SUM\(prompt_tokens\)/.test(sql)) return [[{
            promptTokens: 20,
            completionTokens: 10,
            totalTokens: 30,
            actualProviderTokens: 30,
            providerUsageEvents: 1,
            estimatedPromptTokens: 100,
            savedToolDefinitionTokens: 7,
            savedChars: 9,
            estimatedCostUsd: 0.0001,
          }]];
          if (/GROUP BY provider/.test(sql)) return [[{ label: 'deepseek', value: 30 }]];
          if (/GROUP BY model/.test(sql)) return [[{ label: 'deepseek-chat', value: 30 }]];
          if (/GROUP BY tenant_id/.test(sql)) return [[{ label: 'tenant-a', value: 30 }]];
          if (/GROUP BY event_type/.test(sql)) return [[{ label: 'provider_usage', value: 30 }]];
          if (/GROUP BY role_name/.test(sql)) return [[{ label: 'engineer-cat', value: 30 }]];
          if (/GROUP BY skill_name/.test(sql)) return [[{ label: 'unknown', value: 30 }]];
          return [[]];
        },
      }),
    });

    const result = await CostEventStore.query({ tenantId: 'tenant-a', limit: 1, offset: 2 });
    assert.equal(result.backend, 'mysql');
    assert.equal(result.total, 3);
    assert.equal(result.limit, 1);
    assert.equal(result.offset, 2);
    assert.equal(result.events[0].totalTokens, 30);
    assert.equal(result.aggregates.totals.savedToolDefinitionTokens, 7);
    assert.equal(result.aggregates.byProvider.deepseek, 30);
    assert.equal(result.aggregates.byRole['engineer-cat'], 30);
  });

  test('falls back to local cost events when MySQL query is unavailable', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'xiaoba-cost-events-fallback-'));
    process.env.XIAOBA_COST_BACKEND = 'jsonl';
    process.env.XIAOBA_COST_LOG_ROOT = root;
    await CostEventStore.record({
      eventType: 'provider_usage',
      provider: 'deepseek',
      model: 'deepseek-chat',
      totalTokens: 12,
      identity: { tenantId: 'tenant-fallback' },
    });
    process.env.XIAOBA_COST_BACKEND = 'mysql';
    process.env.XIAOBA_MYSQL_DSN = 'mysql://user:pass@127.0.0.1:3306/xiaoba';
    CostEventStore.setMysqlModuleForTest({
      createPool: () => ({
        execute: async () => {
          throw new Error('mysql unavailable');
        },
      }),
    });

    const result = await CostEventStore.query({ tenantId: 'tenant-fallback' });

    assert.equal(result.backend, 'jsonl');
    assert.equal(result.total, 1);
    assert.match(result.fallbackReason || '', /mysql unavailable/);
    assert.equal(result.events[0].totalTokens, 12);

    fs.rmSync(root, { recursive: true, force: true });
  });

  test('clamps invalid local pagination offsets', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'xiaoba-cost-events-offset-'));
    process.env.XIAOBA_COST_BACKEND = 'jsonl';
    process.env.XIAOBA_COST_LOG_ROOT = root;
    await CostEventStore.record({
      eventType: 'provider_usage',
      provider: 'deepseek',
      model: 'deepseek-chat',
      totalTokens: 1,
    });

    const result = await CostEventStore.query({ limit: 9999, offset: Number.NaN });

    assert.equal(result.backend, 'jsonl');
    assert.equal(result.limit, 500);
    assert.equal(result.offset, 0);
    assert.equal(result.events.length, 1);

    fs.rmSync(root, { recursive: true, force: true });
  });
});
