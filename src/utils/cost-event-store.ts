import * as fs from 'fs';
import * as path from 'path';
import { createHash } from 'crypto';
import { resolveStateBackendConfig } from './state-backend-config';
import { clampOffset, clampPositiveInteger } from './pagination';
import {
  normalizeRuntimeIdentity,
  runtimeIdentityRecord,
  type RuntimeIdentityContext,
} from '../types/runtime-identity';

type MysqlPool = {
  execute: (sql: string, params?: unknown[]) => Promise<any>;
  end?: () => Promise<void>;
};

type MysqlModule = {
  createPool: (config: string | Record<string, unknown>) => MysqlPool;
};

let mysqlModuleForTest: MysqlModule | null = null;
let pool: MysqlPool | null = null;

export type CostEventType =
  | 'provider_usage'
  | 'prompt_estimate'
  | 'tool_schema_selection'
  | 'evidence_reference'
  | 'context_pressure'
  | 'budget_decision';

export interface CostEventInput {
  eventId?: string;
  eventType: CostEventType;
  timestamp?: string;
  provider?: string;
  model?: string;
  phase?: string;
  skillName?: string;
  promptTokens?: number;
  completionTokens?: number;
  totalTokens?: number;
  estimatedPromptTokens?: number;
  toolDefinitionTokens?: number;
  selectedToolDefinitionTokens?: number;
  savedToolDefinitionTokens?: number;
  rawChars?: number;
  referenceChars?: number;
  savedChars?: number;
  estimatedCostUsd?: number | null;
  budgetDecision?: string;
  cacheHit?: boolean | null;
  identity?: RuntimeIdentityContext;
  runId?: string;
  sessionType?: string;
  turn?: number;
  metadata?: Record<string, unknown>;
}

export interface CostEventRow {
  eventId: string;
  timestamp: string;
  eventType: CostEventType | string;
  provider: string | null;
  model: string | null;
  phase: string | null;
  skillName: string | null;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  estimatedPromptTokens: number;
  toolDefinitionTokens: number;
  selectedToolDefinitionTokens: number;
  savedToolDefinitionTokens: number;
  rawChars: number;
  referenceChars: number;
  savedChars: number;
  estimatedCostUsd: number | null;
  budgetDecision: string | null;
  cacheHit: boolean | null;
  tenantId: string | null;
  workspaceId: string | null;
  userId: string | null;
  agentId: string | null;
  sessionId: string | null;
  sessionType: string | null;
  taskId: string | null;
  runId: string | null;
  roleName: string | null;
  turn: number | null;
  metadataJson: string;
}

export interface CostEventQuery {
  tenantId?: string;
  workspaceId?: string;
  userId?: string;
  provider?: string;
  model?: string;
  eventType?: string;
  roleName?: string;
  skillName?: string;
  runId?: string;
  from?: string;
  to?: string;
  limit?: number;
  offset?: number;
}

export interface CostEventQueryResult {
  backend: 'mysql' | 'jsonl';
  events: CostEventRow[];
  total: number;
  limit: number;
  offset: number;
  fallbackReason?: string;
  aggregates: {
    totals: {
      promptTokens: number;
      completionTokens: number;
      totalTokens: number;
      actualProviderTokens: number;
      providerUsageEvents: number;
      estimatedPromptTokens: number;
      savedToolDefinitionTokens: number;
      savedChars: number;
      estimatedCostUsd: number;
    };
    byProvider: Record<string, number>;
    byModel: Record<string, number>;
    byTenant: Record<string, number>;
    byEventType: Record<string, number>;
    byRole: Record<string, number>;
    bySkill: Record<string, number>;
  };
}

const DEFAULT_COST_LOG_ROOT = path.join('data', 'cost', 'events');

export class CostEventStore {
  static setMysqlModuleForTest(module: MysqlModule | null): void {
    mysqlModuleForTest = module;
    pool = null;
  }

  static async record(input: CostEventInput): Promise<CostEventRow> {
    const row = buildCostEventRow(input);
    if (shouldUseMysql()) {
      const client = await ensurePool();
      await client.execute(
        `INSERT INTO xiaoba_cost_events
          (event_id, occurred_at, event_type, provider, model, phase, skill_name,
           prompt_tokens, completion_tokens, total_tokens, estimated_prompt_tokens,
           tool_definition_tokens, selected_tool_definition_tokens, saved_tool_definition_tokens,
           raw_chars, reference_chars, saved_chars, estimated_cost_usd, budget_decision, cache_hit,
           tenant_id, workspace_id, user_id, agent_id, session_id, session_type, task_id, run_id, role_name,
           turn_number, metadata_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CAST(? AS JSON))
         ON DUPLICATE KEY UPDATE
           occurred_at = VALUES(occurred_at),
           prompt_tokens = VALUES(prompt_tokens),
           completion_tokens = VALUES(completion_tokens),
           total_tokens = VALUES(total_tokens),
           estimated_prompt_tokens = VALUES(estimated_prompt_tokens),
           tool_definition_tokens = VALUES(tool_definition_tokens),
           selected_tool_definition_tokens = VALUES(selected_tool_definition_tokens),
           saved_tool_definition_tokens = VALUES(saved_tool_definition_tokens),
           raw_chars = VALUES(raw_chars),
           reference_chars = VALUES(reference_chars),
           saved_chars = VALUES(saved_chars),
           estimated_cost_usd = VALUES(estimated_cost_usd),
           metadata_json = VALUES(metadata_json)`,
        [
          row.eventId, row.timestamp, row.eventType, row.provider, row.model, row.phase, row.skillName,
          row.promptTokens, row.completionTokens, row.totalTokens, row.estimatedPromptTokens,
          row.toolDefinitionTokens, row.selectedToolDefinitionTokens, row.savedToolDefinitionTokens,
          row.rawChars, row.referenceChars, row.savedChars, row.estimatedCostUsd, row.budgetDecision,
          row.cacheHit === null ? null : row.cacheHit ? 1 : 0,
          row.tenantId, row.workspaceId, row.userId, row.agentId, row.sessionId, row.sessionType,
          row.taskId, row.runId, row.roleName, row.turn, row.metadataJson,
        ],
      );
      return row;
    }
    appendLocalCostEvent(row);
    return row;
  }

  static recordAsync(input: CostEventInput): void {
    void this.record(input).catch(error => {
      const message = error instanceof Error ? error.message : String(error);
      console.error(`[CostEventStore] record failed: ${message}`);
    });
  }

  static async query(query: CostEventQuery = {}): Promise<CostEventQueryResult> {
    if (shouldUseMysql()) {
      try {
        return await queryMysql(query);
      } catch (error: any) {
        if (process.env.XIAOBA_COST_QUERY_FALLBACK === '0') throw error;
        const fallback = queryLocal(query);
        return {
          ...fallback,
          fallbackReason: error?.message || String(error),
        };
      }
    }
    return queryLocal(query);
  }

  static async close(): Promise<void> {
    await pool?.end?.();
    pool = null;
  }
}

export function buildCostEventRow(input: CostEventInput): CostEventRow {
  const identity = runtimeIdentityRecord(normalizeRuntimeIdentity(input.identity));
  const runId = nullableText(input.runId) || nullableText((input.metadata || {}).runId);
  const promptTokens = positiveInt(input.promptTokens);
  const completionTokens = positiveInt(input.completionTokens);
  const totalTokens = positiveInt(input.totalTokens) || promptTokens + completionTokens;
  const estimatedCostUsd = input.estimatedCostUsd ?? estimateCostUsd(input.provider, input.model, promptTokens, completionTokens);
  const timestamp = toMysqlDateTime(input.timestamp || new Date().toISOString());
  const metadata = {
    ...(input.metadata || {}),
    identity: identity || undefined,
  };
  return {
    eventId: input.eventId || stableCostEventId(input, timestamp),
    timestamp,
    eventType: input.eventType,
    provider: nullableText(input.provider),
    model: nullableText(input.model),
    phase: nullableText(input.phase),
    skillName: nullableText(input.skillName),
    promptTokens,
    completionTokens,
    totalTokens,
    estimatedPromptTokens: positiveInt(input.estimatedPromptTokens),
    toolDefinitionTokens: positiveInt(input.toolDefinitionTokens),
    selectedToolDefinitionTokens: positiveInt(input.selectedToolDefinitionTokens),
    savedToolDefinitionTokens: positiveInt(input.savedToolDefinitionTokens),
    rawChars: positiveInt(input.rawChars),
    referenceChars: positiveInt(input.referenceChars),
    savedChars: positiveInt(input.savedChars),
    estimatedCostUsd,
    budgetDecision: nullableText(input.budgetDecision),
    cacheHit: typeof input.cacheHit === 'boolean' ? input.cacheHit : null,
    tenantId: identity?.tenantId || null,
    workspaceId: identity?.workspaceId || null,
    userId: identity?.userId || null,
    agentId: identity?.agentId || null,
    sessionId: identity?.sessionId || null,
    sessionType: nullableText(input.sessionType),
    taskId: identity?.taskId || null,
    runId,
    roleName: identity?.roleName || null,
    turn: typeof input.turn === 'number' ? input.turn : null,
    metadataJson: JSON.stringify(metadata),
  };
}

export function costRowsToCsv(rows: CostEventRow[]): string {
  const headers = [
    'timestamp', 'eventType', 'tenantId', 'workspaceId', 'userId', 'roleName', 'provider', 'model',
    'promptTokens', 'completionTokens', 'totalTokens', 'estimatedPromptTokens',
    'savedToolDefinitionTokens', 'savedChars', 'estimatedCostUsd', 'sessionType', 'sessionId', 'turn',
  ];
  return [headers.join(','), ...rows.map(row => headers.map(header => csvCell((row as any)[header])).join(','))].join('\n');
}

async function queryMysql(query: CostEventQuery): Promise<CostEventQueryResult> {
  const client = await ensurePool();
  const limit = clampPositiveInteger(query.limit, 100, 500);
  const offset = clampOffset(query.offset);
  const { where, params } = buildWhereClause(query);
  const [rows] = await client.execute(
    `SELECT SQL_CALC_FOUND_ROWS *
     FROM xiaoba_cost_events
     ${where}
     ORDER BY occurred_at DESC, event_id DESC
     LIMIT ? OFFSET ?`,
    [...params, limit, offset],
  );
  const [countRows] = await client.execute('SELECT FOUND_ROWS() AS total');
  const events = Array.isArray(rows) ? rows.map(mysqlRowToCostRow) : [];
  const total = Array.isArray(countRows) ? Number((countRows[0] as any)?.total || events.length) : events.length;
  return {
    backend: 'mysql',
    events,
    total,
    limit,
    offset,
    aggregates: {
      totals: await queryTotals(client, where, params),
      byProvider: await queryAggregate(client, 'provider', where, params),
      byModel: await queryAggregate(client, 'model', where, params),
      byTenant: await queryAggregate(client, 'tenant_id', where, params),
      byEventType: await queryAggregate(client, 'event_type', where, params),
      byRole: await queryAggregate(client, 'role_name', where, params),
      bySkill: await queryAggregate(client, 'skill_name', where, params),
    },
  };
}

function queryLocal(query: CostEventQuery): CostEventQueryResult {
  const limit = clampPositiveInteger(query.limit, 100, 500);
  const offset = clampOffset(query.offset);
  const events = readLocalCostEvents().filter(row => costRowMatches(row, query));
  events.sort((a, b) => String(b.timestamp).localeCompare(String(a.timestamp)));
  return {
    backend: 'jsonl',
    events: events.slice(offset, offset + limit),
    total: events.length,
    limit,
    offset,
    aggregates: aggregateCostRows(events),
  };
}

function shouldUseMysql(): boolean {
  const backend = String(process.env.XIAOBA_COST_BACKEND || '').trim().toLowerCase();
  if (backend === 'jsonl' || backend === 'local' || backend === 'filesystem') return false;
  const config = resolveStateBackendConfig();
  return backend === 'mysql' || config.mode === 'mysql' || config.mode === 'hybrid' || Boolean(config.mysqlDsn);
}

async function ensurePool(): Promise<MysqlPool> {
  if (pool) return pool;
  const config = resolveStateBackendConfig();
  if (!config.mysqlDsn) throw new Error('Cost event MySQL backend requires XIAOBA_MYSQL_DSN or MYSQL_HOST/MYSQL_USER/MYSQL_DATABASE.');
  const mysqlModule = mysqlModuleForTest || require('mysql2/promise');
  const nextPool = mysqlModule.createPool(createPoolConfig(config.mysqlDsn));
  pool = nextPool;
  return nextPool;
}

function appendLocalCostEvent(row: CostEventRow): void {
  const root = path.resolve(process.env.XIAOBA_COST_LOG_ROOT || DEFAULT_COST_LOG_ROOT);
  const day = row.timestamp.slice(0, 10);
  const file = path.join(root, `${day}.jsonl`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.appendFileSync(file, `${JSON.stringify(row)}\n`, 'utf-8');
}

function readLocalCostEvents(): CostEventRow[] {
  const root = path.resolve(process.env.XIAOBA_COST_LOG_ROOT || DEFAULT_COST_LOG_ROOT);
  if (!fs.existsSync(root)) return [];
  const rows: CostEventRow[] = [];
  const visit = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) visit(full);
      else if (entry.isFile() && entry.name.endsWith('.jsonl')) {
        for (const line of fs.readFileSync(full, 'utf-8').split(/\r?\n/).filter(Boolean)) {
          try { rows.push(JSON.parse(line)); } catch {}
        }
      }
    }
  };
  visit(root);
  return rows;
}

function buildWhereClause(query: CostEventQuery): { where: string; params: unknown[] } {
  const clauses: string[] = [];
  const params: unknown[] = [];
  const equals: Array<[keyof CostEventQuery, string]> = [
    ['tenantId', 'tenant_id'],
    ['workspaceId', 'workspace_id'],
    ['userId', 'user_id'],
    ['runId', 'run_id'],
    ['provider', 'provider'],
    ['model', 'model'],
    ['eventType', 'event_type'],
    ['roleName', 'role_name'],
    ['skillName', 'skill_name'],
  ];
  for (const [key, column] of equals) {
    const value = String(query[key] || '').trim();
    if (!value) continue;
    clauses.push(`${column} = ?`);
    params.push(value);
  }
  if (query.from) {
    clauses.push('occurred_at >= ?');
    params.push(toMysqlDateTime(String(query.from)));
  }
  if (query.to) {
    clauses.push('occurred_at <= ?');
    params.push(toMysqlDateTime(String(query.to)));
  }
  return { where: clauses.length ? `WHERE ${clauses.join(' AND ')}` : '', params };
}

async function queryTotals(client: MysqlPool, where: string, params: unknown[]): Promise<CostEventQueryResult['aggregates']['totals']> {
  const [rows] = await client.execute(
    `SELECT
       COALESCE(SUM(prompt_tokens), 0) AS promptTokens,
       COALESCE(SUM(completion_tokens), 0) AS completionTokens,
       COALESCE(SUM(total_tokens), 0) AS totalTokens,
       COALESCE(SUM(CASE WHEN event_type = 'provider_usage' THEN total_tokens ELSE 0 END), 0) AS actualProviderTokens,
       COALESCE(SUM(CASE WHEN event_type = 'provider_usage' THEN 1 ELSE 0 END), 0) AS providerUsageEvents,
       COALESCE(SUM(estimated_prompt_tokens), 0) AS estimatedPromptTokens,
       COALESCE(SUM(saved_tool_definition_tokens), 0) AS savedToolDefinitionTokens,
       COALESCE(SUM(saved_chars), 0) AS savedChars,
       COALESCE(SUM(estimated_cost_usd), 0) AS estimatedCostUsd
     FROM xiaoba_cost_events
     ${where}`,
    params,
  );
  return totalsFromRow(Array.isArray(rows) ? rows[0] : {});
}

async function queryAggregate(client: MysqlPool, column: string, where: string, params: unknown[]): Promise<Record<string, number>> {
  const [rows] = await client.execute(
    `SELECT ${column} AS label, COALESCE(SUM(total_tokens), 0) AS value
     FROM xiaoba_cost_events
     ${where}
     GROUP BY ${column}
     ORDER BY value DESC
     LIMIT 20`,
    params,
  );
  const result: Record<string, number> = {};
  if (!Array.isArray(rows)) return result;
  for (const row of rows as any[]) result[String(row.label || 'unknown')] = Number(row.value || 0);
  return result;
}

function aggregateCostRows(events: CostEventRow[]): CostEventQueryResult['aggregates'] {
  const totals = events.reduce((acc, row) => {
    acc.promptTokens += row.promptTokens;
    acc.completionTokens += row.completionTokens;
    acc.totalTokens += row.totalTokens;
    if (row.eventType === 'provider_usage') { acc.actualProviderTokens += row.totalTokens; acc.providerUsageEvents += 1; }
    acc.estimatedPromptTokens += row.estimatedPromptTokens;
    acc.savedToolDefinitionTokens += row.savedToolDefinitionTokens;
    acc.savedChars += row.savedChars;
    acc.estimatedCostUsd += row.estimatedCostUsd || 0;
    return acc;
  }, totalsFromRow({}));
  return {
    totals,
    byProvider: aggregateBy(events, 'provider'),
    byModel: aggregateBy(events, 'model'),
    byTenant: aggregateBy(events, 'tenantId'),
    byEventType: aggregateBy(events, 'eventType'),
    byRole: aggregateBy(events, 'roleName'),
    bySkill: aggregateBy(events, 'skillName'),
  };
}

function aggregateBy(events: CostEventRow[], key: keyof CostEventRow): Record<string, number> {
  const result: Record<string, number> = {};
  for (const row of events) {
    const label = String(row[key] || 'unknown');
    result[label] = (result[label] || 0) + row.totalTokens;
  }
  return Object.fromEntries(Object.entries(result).sort((a, b) => b[1] - a[1]).slice(0, 20));
}

function costRowMatches(row: CostEventRow, query: CostEventQuery): boolean {
  const fields: Array<[keyof CostEventQuery, keyof CostEventRow]> = [
    ['tenantId', 'tenantId'], ['workspaceId', 'workspaceId'], ['userId', 'userId'], ['runId', 'runId'],
    ['provider', 'provider'], ['model', 'model'], ['eventType', 'eventType'],
    ['roleName', 'roleName'], ['skillName', 'skillName'],
  ];
  for (const [queryKey, rowKey] of fields) {
    const expected = String(query[queryKey] || '').trim().toLowerCase();
    if (expected && String(row[rowKey] || '').toLowerCase() !== expected) return false;
  }
  if (query.from && row.timestamp < toMysqlDateTime(query.from)) return false;
  if (query.to && row.timestamp > toMysqlDateTime(query.to)) return false;
  return true;
}

function mysqlRowToCostRow(row: any): CostEventRow {
  return {
    eventId: String(row.event_id || ''),
    timestamp: toIsoish(row.occurred_at),
    eventType: String(row.event_type || ''),
    provider: nullableText(row.provider),
    model: nullableText(row.model),
    phase: nullableText(row.phase),
    skillName: nullableText(row.skill_name),
    promptTokens: Number(row.prompt_tokens || 0),
    completionTokens: Number(row.completion_tokens || 0),
    totalTokens: Number(row.total_tokens || 0),
    estimatedPromptTokens: Number(row.estimated_prompt_tokens || 0),
    toolDefinitionTokens: Number(row.tool_definition_tokens || 0),
    selectedToolDefinitionTokens: Number(row.selected_tool_definition_tokens || 0),
    savedToolDefinitionTokens: Number(row.saved_tool_definition_tokens || 0),
    rawChars: Number(row.raw_chars || 0),
    referenceChars: Number(row.reference_chars || 0),
    savedChars: Number(row.saved_chars || 0),
    estimatedCostUsd: row.estimated_cost_usd === null || row.estimated_cost_usd === undefined ? null : Number(row.estimated_cost_usd),
    budgetDecision: nullableText(row.budget_decision),
    cacheHit: row.cache_hit === null || row.cache_hit === undefined ? null : Boolean(row.cache_hit),
    tenantId: nullableText(row.tenant_id),
    workspaceId: nullableText(row.workspace_id),
    userId: nullableText(row.user_id),
    agentId: nullableText(row.agent_id),
    sessionId: nullableText(row.session_id),
    sessionType: nullableText(row.session_type),
    taskId: nullableText(row.task_id),
    runId: nullableText(row.run_id),
    roleName: nullableText(row.role_name),
    turn: row.turn_number === null || row.turn_number === undefined ? null : Number(row.turn_number),
    metadataJson: typeof row.metadata_json === 'string' ? row.metadata_json : JSON.stringify(row.metadata_json || {}),
  };
}

function totalsFromRow(row: any): CostEventQueryResult['aggregates']['totals'] {
  return {
    promptTokens: Number(row?.promptTokens || row?.prompt_tokens || 0),
    completionTokens: Number(row?.completionTokens || row?.completion_tokens || 0),
    totalTokens: Number(row?.totalTokens || row?.total_tokens || 0),
    actualProviderTokens: Number(row?.actualProviderTokens || row?.actual_provider_tokens || 0),
    providerUsageEvents: Number(row?.providerUsageEvents || row?.provider_usage_events || 0),
    estimatedPromptTokens: Number(row?.estimatedPromptTokens || row?.estimated_prompt_tokens || 0),
    savedToolDefinitionTokens: Number(row?.savedToolDefinitionTokens || row?.saved_tool_definition_tokens || 0),
    savedChars: Number(row?.savedChars || row?.saved_chars || 0),
    estimatedCostUsd: Number(row?.estimatedCostUsd || row?.estimated_cost_usd || 0),
  };
}

function estimateCostUsd(provider: unknown, model: unknown, promptTokens: number, completionTokens: number): number | null {
  const pricing = readPricingConfig();
  const key = `${String(provider || '').toLowerCase()}/${String(model || '').toLowerCase()}`;
  const modelPricing = pricing[key] || pricing[String(model || '').toLowerCase()] || pricing.default;
  if (!modelPricing) return null;
  const inputPerMillion = Number(modelPricing.inputPerMillion || modelPricing.promptPerMillion || 0);
  const outputPerMillion = Number(modelPricing.outputPerMillion || modelPricing.completionPerMillion || 0);
  if (!inputPerMillion && !outputPerMillion) return null;
  return Number(((promptTokens / 1_000_000) * inputPerMillion + (completionTokens / 1_000_000) * outputPerMillion).toFixed(8));
}

function readPricingConfig(): Record<string, any> {
  const raw = process.env.XIAOBA_COST_PRICING_JSON;
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch {
    return {};
  }
}

function stableCostEventId(input: CostEventInput, timestamp: string): string {
  return createHash('sha1').update(JSON.stringify({
    eventType: input.eventType,
    timestamp,
    provider: input.provider,
    model: input.model,
    turn: input.turn,
    identity: input.identity,
    metadata: input.metadata,
  })).digest('hex');
}

function createPoolConfig(dsn: string): Record<string, unknown> {
  const url = new URL(dsn);
  return {
    host: url.hostname,
    port: Number(url.port || 3306),
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    database: url.pathname.replace(/^\//, ''),
    waitForConnections: true,
    connectionLimit: Math.max(1, Number(process.env.XIAOBA_MYSQL_POOL_SIZE || 10)),
    queueLimit: Math.max(0, Number(process.env.XIAOBA_MYSQL_POOL_QUEUE_LIMIT || 100)),
    connectTimeout: Math.max(1, Number(process.env.XIAOBA_MYSQL_CONNECT_TIMEOUT_MS || 5000)),
    enableKeepAlive: true,
  };
}

function toMysqlDateTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return toMysqlDateTime(new Date().toISOString());
  return date.toISOString().replace('T', ' ').replace('Z', '').slice(0, 23);
}

function toIsoish(value: unknown): string {
  if (value instanceof Date) return value.toISOString();
  return String(value || '');
}

function positiveInt(value: unknown): number {
  const parsed = Number(value || 0);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : 0;
}

function nullableText(value: unknown): string | null {
  const text = String(value || '').trim();
  return text || null;
}

function csvCell(value: unknown): string {
  const text = String(value ?? '');
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}
