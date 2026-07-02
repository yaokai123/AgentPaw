import * as fs from 'fs';
import * as path from 'path';
import { buildCostEventRow, CostEventStore } from './cost-event-store';
import { normalizeRuntimeIdentity, type RuntimeIdentityContext } from '../types/runtime-identity';

export interface CostBudgetRule {
  dailyTokenLimit?: number;
  dailyEstimatedCostUsd?: number;
  perTurnEstimatedTokenLimit?: number;
  perTurnEstimatedCostUsd?: number;
  abnormalTurnThreshold?: number;
  alertOnly?: boolean;
  disabled?: boolean;
}

export interface CostBudgetPolicyDocument {
  schema_version: 1;
  defaults?: CostBudgetRule;
  tenants?: Record<string, CostBudgetRule>;
  models?: Record<string, CostBudgetRule>;
  updatedAt?: string;
}

export interface CostBudgetEvaluationInput {
  identity?: RuntimeIdentityContext;
  provider?: string;
  model?: string;
  estimatedPromptTokens?: number;
  turn?: number;
  timestamp?: string;
}

export interface CostBudgetDecision {
  level: 'allow' | 'warn' | 'block';
  code: string;
  message: string;
  scope: 'default' | 'tenant' | 'model' | 'turn';
  threshold?: number;
  current?: number;
  projected?: number;
}

export interface CostBudgetEvaluationResult {
  allowed: boolean;
  enabled: boolean;
  path: string;
  tenantId: string;
  provider: string;
  model: string;
  estimatedPromptTokens: number;
  estimatedPromptCostUsd: number | null;
  daily: {
    from: string;
    to: string;
    totalTokens: number;
    estimatedCostUsd: number;
  };
  rule: CostBudgetRule;
  decisions: CostBudgetDecision[];
}

const DEFAULT_COST_BUDGET_POLICY_PATH = path.join('data', 'policies', 'cost-budget.json');

export function loadCostBudgetPolicyDocument(): { path: string; exists: boolean; document: CostBudgetPolicyDocument } {
  const policyPath = resolveCostBudgetPolicyPath();
  if (!fs.existsSync(policyPath)) {
    return { path: policyPath, exists: false, document: defaultCostBudgetPolicyDocument() };
  }
  const document = validateCostBudgetPolicyDocument(JSON.parse(fs.readFileSync(policyPath, 'utf-8')));
  return { path: policyPath, exists: true, document };
}

export function saveCostBudgetPolicyDocument(input: unknown): { path: string; exists: boolean; document: CostBudgetPolicyDocument } {
  const policyPath = resolveCostBudgetPolicyPath();
  const document = validateCostBudgetPolicyDocument(input);
  const saved = {
    ...document,
    updatedAt: new Date().toISOString(),
  };
  fs.mkdirSync(path.dirname(policyPath), { recursive: true });
  fs.writeFileSync(policyPath, `${JSON.stringify(saved, null, 2)}\n`, 'utf-8');
  return { path: policyPath, exists: true, document: saved };
}

export function validateCostBudgetPolicyDocument(input: unknown): CostBudgetPolicyDocument {
  const source = (input && typeof input === 'object' ? input : {}) as any;
  const document: CostBudgetPolicyDocument = {
    schema_version: 1,
    defaults: normalizeRule(source.defaults),
    tenants: normalizeRuleMap(source.tenants),
    models: normalizeRuleMap(source.models),
  };
  if (source.updatedAt && typeof source.updatedAt === 'string') document.updatedAt = source.updatedAt;
  return document;
}

export async function evaluateCostBudgetPolicy(input: CostBudgetEvaluationInput): Promise<CostBudgetEvaluationResult> {
  const loaded = loadCostBudgetPolicyDocument();
  const identity = normalizeRuntimeIdentity(input.identity, { tenantId: 'local' });
  const tenantId = identity.tenantId || 'local';
  const provider = String(input.provider || '').trim();
  const model = String(input.model || '').trim();
  const estimatedPromptTokens = positiveInt(input.estimatedPromptTokens);
  const timestamp = input.timestamp || new Date().toISOString();
  const dailyWindow = dayWindow(timestamp);
  const rule = resolveBudgetRule(loaded.document, tenantId, provider, model);
  const enabled = hasBudgetRule(rule);
  const estimatedPromptCostUsd = buildCostEventRow({
    eventType: 'prompt_estimate',
    provider,
    model,
    promptTokens: estimatedPromptTokens,
  }).estimatedCostUsd;
  const daily = await queryDailyUsage(tenantId, dailyWindow.from, dailyWindow.to);
  const decisions = evaluateDecisions({
    rule,
    daily,
    estimatedPromptTokens,
    estimatedPromptCostUsd,
    turn: input.turn,
  });
  const blocked = decisions.some(decision => decision.level === 'block');
  if (!decisions.length && enabled) {
    decisions.push({
      level: 'allow',
      code: 'budget_allowed',
      message: 'Cost budget checks passed.',
      scope: 'default',
    });
  }
  return {
    allowed: !blocked,
    enabled,
    path: loaded.path,
    tenantId,
    provider,
    model,
    estimatedPromptTokens,
    estimatedPromptCostUsd,
    daily,
    rule,
    decisions,
  };
}

function evaluateDecisions(input: {
  rule: CostBudgetRule;
  daily: CostBudgetEvaluationResult['daily'];
  estimatedPromptTokens: number;
  estimatedPromptCostUsd: number | null;
  turn?: number;
}): CostBudgetDecision[] {
  const decisions: CostBudgetDecision[] = [];
  const rule = input.rule;
  if (!hasBudgetRule(rule) || rule.disabled) return decisions;
  const blockedLevel = rule.alertOnly ? 'warn' : 'block';
  const projectedDailyTokens = input.daily.totalTokens + input.estimatedPromptTokens;
  const projectedDailyCost = input.daily.estimatedCostUsd + Number(input.estimatedPromptCostUsd || 0);
  addThresholdDecision(decisions, {
    enabled: rule.dailyTokenLimit,
    value: projectedDailyTokens,
    current: input.daily.totalTokens,
    code: 'tenant_daily_token_limit',
    scope: 'tenant',
    level: blockedLevel,
    unit: 'tokens',
  });
  addThresholdDecision(decisions, {
    enabled: rule.dailyEstimatedCostUsd,
    value: projectedDailyCost,
    current: input.daily.estimatedCostUsd,
    code: 'tenant_daily_cost_limit',
    scope: 'tenant',
    level: blockedLevel,
    unit: 'USD',
  });
  addThresholdDecision(decisions, {
    enabled: rule.perTurnEstimatedTokenLimit,
    value: input.estimatedPromptTokens,
    current: input.estimatedPromptTokens,
    code: 'per_turn_estimated_token_limit',
    scope: 'model',
    level: blockedLevel,
    unit: 'tokens',
  });
  addThresholdDecision(decisions, {
    enabled: rule.perTurnEstimatedCostUsd,
    value: Number(input.estimatedPromptCostUsd || 0),
    current: Number(input.estimatedPromptCostUsd || 0),
    code: 'per_turn_estimated_cost_limit',
    scope: 'model',
    level: blockedLevel,
    unit: 'USD',
  });
  addThresholdDecision(decisions, {
    enabled: rule.abnormalTurnThreshold,
    value: positiveInt(input.turn),
    current: positiveInt(input.turn),
    code: 'abnormal_turn_count',
    scope: 'turn',
    level: 'warn',
    unit: 'turns',
  });
  return decisions;
}

function addThresholdDecision(
  decisions: CostBudgetDecision[],
  input: {
    enabled: unknown;
    value: number;
    current: number;
    code: string;
    scope: CostBudgetDecision['scope'];
    level: CostBudgetDecision['level'];
    unit: string;
  },
): void {
  const threshold = Number(input.enabled || 0);
  if (!Number.isFinite(threshold) || threshold <= 0 || input.value <= threshold) return;
  decisions.push({
    level: input.level,
    code: input.code,
    scope: input.scope,
    threshold,
    current: input.current,
    projected: input.value,
    message: `${input.code}: projected ${input.value} ${input.unit} exceeds ${threshold} ${input.unit}.`,
  });
}

function resolveBudgetRule(
  document: CostBudgetPolicyDocument,
  tenantId: string,
  provider: string,
  model: string,
): CostBudgetRule {
  const providerModelKey = `${provider}/${model}`.toLowerCase();
  const modelKey = model.toLowerCase();
  return {
    ...(document.defaults || {}),
    ...(document.tenants?.[tenantId] || {}),
    ...(document.models?.[providerModelKey] || document.models?.[modelKey] || {}),
  };
}

function hasBudgetRule(rule: CostBudgetRule): boolean {
  return Boolean(
    rule.disabled
    || rule.dailyTokenLimit
    || rule.dailyEstimatedCostUsd
    || rule.perTurnEstimatedTokenLimit
    || rule.perTurnEstimatedCostUsd
    || rule.abnormalTurnThreshold
  );
}

async function queryDailyUsage(tenantId: string, from: string, to: string): Promise<CostBudgetEvaluationResult['daily']> {
  const result = await CostEventStore.query({
    tenantId,
    eventType: 'provider_usage',
    from,
    to,
    limit: 1,
    offset: 0,
  });
  return {
    from,
    to,
    totalTokens: Number(result.aggregates?.totals?.totalTokens || 0),
    estimatedCostUsd: Number(result.aggregates?.totals?.estimatedCostUsd || 0),
  };
}

function normalizeRuleMap(input: unknown): Record<string, CostBudgetRule> {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return {};
  const result: Record<string, CostBudgetRule> = {};
  for (const [key, value] of Object.entries(input as Record<string, unknown>)) {
    const normalizedKey = String(key || '').trim();
    if (!normalizedKey) continue;
    result[normalizedKey] = normalizeRule(value);
  }
  return result;
}

function normalizeRule(input: unknown): CostBudgetRule {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return {};
  const source = input as any;
  const rule: CostBudgetRule = {};
  for (const key of [
    'dailyTokenLimit',
    'dailyEstimatedCostUsd',
    'perTurnEstimatedTokenLimit',
    'perTurnEstimatedCostUsd',
    'abnormalTurnThreshold',
  ] as const) {
    const value = Number(source[key]);
    if (Number.isFinite(value) && value > 0) rule[key] = key.includes('Cost') ? value : Math.floor(value);
  }
  if (typeof source.alertOnly === 'boolean') rule.alertOnly = source.alertOnly;
  if (typeof source.disabled === 'boolean') rule.disabled = source.disabled;
  return rule;
}

function defaultCostBudgetPolicyDocument(): CostBudgetPolicyDocument {
  return { schema_version: 1, defaults: {}, tenants: {}, models: {} };
}

function dayWindow(timestamp: string): { from: string; to: string } {
  const date = new Date(timestamp);
  const safeDate = Number.isNaN(date.getTime()) ? new Date() : date;
  const fromDate = new Date(safeDate);
  fromDate.setHours(0, 0, 0, 0);
  const toDate = new Date(fromDate);
  toDate.setDate(toDate.getDate() + 1);
  return {
    from: fromDate.toISOString(),
    to: toDate.toISOString(),
  };
}

function resolveCostBudgetPolicyPath(): string {
  return path.resolve(process.env.XIAOBA_COST_BUDGET_POLICY_PATH || DEFAULT_COST_BUDGET_POLICY_PATH);
}

function positiveInt(value: unknown): number {
  const parsed = Number(value || 0);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : 0;
}
