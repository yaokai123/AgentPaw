import { afterEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {
  evaluateCostBudgetPolicy,
  loadCostBudgetPolicyDocument,
  saveCostBudgetPolicyDocument,
} from '../src/utils/cost-budget-policy';
import { CostEventStore } from '../src/utils/cost-event-store';

const previousEnv = { ...process.env };

describe('Cost budget policy', () => {
  afterEach(async () => {
    await CostEventStore.close();
    process.env = { ...previousEnv };
    CostEventStore.setMysqlModuleForTest(null);
  });

  test('blocks tenant daily token budgets before another model call', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'xiaoba-cost-budget-'));
    process.env.XIAOBA_COST_BACKEND = 'jsonl';
    process.env.XIAOBA_COST_LOG_ROOT = path.join(root, 'events');
    process.env.XIAOBA_COST_BUDGET_POLICY_PATH = path.join(root, 'policy.json');

    saveCostBudgetPolicyDocument({
      schema_version: 1,
      tenants: {
        'tenant-a': { dailyTokenLimit: 100 },
      },
    });
    await CostEventStore.record({
      eventType: 'provider_usage',
      provider: 'deepseek',
      model: 'deepseek-chat',
      promptTokens: 90,
      completionTokens: 0,
      identity: { tenantId: 'tenant-a' },
    });

    const result = await evaluateCostBudgetPolicy({
      identity: { tenantId: 'tenant-a' },
      provider: 'deepseek',
      model: 'deepseek-chat',
      estimatedPromptTokens: 20,
      turn: 1,
    });

    assert.equal(result.allowed, false);
    assert.equal(result.decisions[0].level, 'block');
    assert.equal(result.decisions[0].code, 'tenant_daily_token_limit');

    fs.rmSync(root, { recursive: true, force: true });
  });

  test('supports alert-only model thresholds and abnormal turn warnings', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'xiaoba-cost-budget-'));
    process.env.XIAOBA_COST_BACKEND = 'jsonl';
    process.env.XIAOBA_COST_LOG_ROOT = path.join(root, 'events');
    process.env.XIAOBA_COST_BUDGET_POLICY_PATH = path.join(root, 'policy.json');

    saveCostBudgetPolicyDocument({
      schema_version: 1,
      defaults: { abnormalTurnThreshold: 2 },
      models: {
        'deepseek/deepseek-chat': {
          perTurnEstimatedTokenLimit: 10,
          alertOnly: true,
        },
      },
    });

    const result = await evaluateCostBudgetPolicy({
      identity: { tenantId: 'tenant-a' },
      provider: 'deepseek',
      model: 'deepseek-chat',
      estimatedPromptTokens: 20,
      turn: 3,
    });

    assert.equal(result.allowed, true);
    assert.deepEqual(result.decisions.map(decision => decision.level), ['warn', 'warn']);
    assert.deepEqual(
      result.decisions.map(decision => decision.code).sort(),
      ['abnormal_turn_count', 'per_turn_estimated_token_limit'],
    );

    fs.rmSync(root, { recursive: true, force: true });
  });

  test('loads a default empty policy when no policy file exists', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'xiaoba-cost-budget-'));
    process.env.XIAOBA_COST_BUDGET_POLICY_PATH = path.join(root, 'missing.json');

    const loaded = loadCostBudgetPolicyDocument();
    assert.equal(loaded.exists, false);
    assert.equal(loaded.document.schema_version, 1);
    assert.deepEqual(loaded.document.tenants, {});

    fs.rmSync(root, { recursive: true, force: true });
  });
});
