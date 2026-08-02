import { createHash } from 'crypto';
import { resolveStateBackendConfig } from './state-backend-config';
import { clampOffset, clampPositiveInteger } from './pagination';
import type { SessionLogEntry } from './session-turn-logger';

type MysqlPool = {
  execute: (sql: string, params?: unknown[]) => Promise<any>;
  end?: () => Promise<void>;
};

type MysqlModule = {
  createPool: (config: string | Record<string, unknown>) => MysqlPool;
};

let mysqlModuleForTest: MysqlModule | null = null;
let pool: MysqlPool | null = null;

export interface ToolAuditRow {
  auditId: string;
  timestamp: string;
  decision: string;
  toolName: string;
  requestedName: string | null;
  policyId: string;
  risk: string;
  reason: string | null;
  resourceScope: string | null;
  resourceType: string | null;
  resourceAction: string | null;
  resourceSensitivity: string | null;
  argsPreview: string | null;
  status: string | null;
  errorCode: string | null;
  tenantId: string | null;
  workspaceId: string | null;
  userId: string | null;
  agentId: string | null;
  sessionId: string;
  sessionType: string;
  taskId: string | null;
  runId: string | null;
  roleName: string | null;
  turnId: string;
  turn: number | null;
  toolCallId: string;
  metadataJson: string;
}

export interface ToolAuditQuery {
  tenantId?: string;
  workspaceId?: string;
  userId?: string;
  toolName?: string;
  decision?: string;
  policyId?: string;
  resourceType?: string;
  resourceAction?: string;
  resourceSensitivity?: string;
  runId?: string;
  from?: string;
  to?: string;
  limit?: number;
  offset?: number;
}

export interface ToolAuditQueryResult {
  backend: 'mysql';
  events: ToolAuditRow[];
  total: number;
  limit: number;
  offset: number;
  aggregates: {
    byDecision: Record<string, number>;
    byTool: Record<string, number>;
    byPolicy: Record<string, number>;
  };
}

export class ToolAuditStore {
  static setMysqlModuleForTest(module: MysqlModule | null): void {
    mysqlModuleForTest = module;
    pool = null;
  }

  static async persistFromSessionLog(entry: SessionLogEntry): Promise<void> {
    const rows = buildToolAuditRows(entry);
    if (!rows.length) return;
    const client = await ensurePool();
    for (const row of rows) {
      await client.execute(
        `INSERT INTO xiaoba_tool_authorization_audit
          (audit_id, occurred_at, decision, tool_name, requested_name, policy_id, risk,
           reason, resource_scope, resource_type, resource_action, resource_sensitivity, args_preview, status, error_code,
           tenant_id, workspace_id, user_id, agent_id, session_id, session_type,
           task_id, run_id, role_name, turn_id, turn_number, tool_call_id, metadata_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CAST(? AS JSON))
         ON DUPLICATE KEY UPDATE
           occurred_at = VALUES(occurred_at),
           decision = VALUES(decision),
           tool_name = VALUES(tool_name),
           requested_name = VALUES(requested_name),
           policy_id = VALUES(policy_id),
           risk = VALUES(risk),
           reason = VALUES(reason),
           resource_scope = VALUES(resource_scope),
           resource_type = VALUES(resource_type),
           resource_action = VALUES(resource_action),
           resource_sensitivity = VALUES(resource_sensitivity),
           args_preview = VALUES(args_preview),
           status = VALUES(status),
           error_code = VALUES(error_code),
           tenant_id = VALUES(tenant_id),
           workspace_id = VALUES(workspace_id),
           user_id = VALUES(user_id),
           agent_id = VALUES(agent_id),
           task_id = VALUES(task_id),
           role_name = VALUES(role_name),
           metadata_json = VALUES(metadata_json)`,
        [
          row.auditId,
          row.timestamp,
          row.decision,
          row.toolName,
          row.requestedName,
          row.policyId,
          row.risk,
          row.reason,
          row.resourceScope,
          row.resourceType,
          row.resourceAction,
          row.resourceSensitivity,
          row.argsPreview,
          row.status,
          row.errorCode,
          row.tenantId,
          row.workspaceId,
          row.userId,
          row.agentId,
          row.sessionId,
          row.sessionType,
          row.taskId,
          row.runId,
          row.roleName,
          row.turnId,
          row.turn,
          row.toolCallId,
          row.metadataJson,
        ],
      );
    }
  }

  static async query(query: ToolAuditQuery): Promise<ToolAuditQueryResult> {
    const limit = clampPositiveInteger(query.limit, 100, 500);
    const offset = clampOffset(query.offset);
    const client = await ensurePool();
    const { where, params } = buildWhereClause(query);
    const [rows] = await client.execute(
        `SELECT audit_id, occurred_at, decision, tool_name, requested_name, policy_id, risk,
        reason, resource_scope, resource_type, resource_action, resource_sensitivity, args_preview, status, error_code,
        tenant_id, workspace_id, user_id, agent_id, session_id, session_type,
        task_id, run_id, role_name, turn_id, turn_number, tool_call_id, metadata_json
       FROM xiaoba_tool_authorization_audit
       ${where}
       ORDER BY occurred_at DESC, audit_id DESC
       LIMIT ${limit} OFFSET ${offset}`,
      params,
    );
    const [countRows] = await client.execute(`SELECT COUNT(*) AS total FROM xiaoba_tool_authorization_audit ${where}`, params);
    const events = Array.isArray(rows) ? rows.map(mysqlRowToAuditRow) : [];
    const total = Array.isArray(countRows) ? Number((countRows[0] as any)?.total || events.length) : events.length;
    return {
      backend: 'mysql',
      events,
      total,
      limit,
      offset,
      aggregates: {
        byDecision: await queryAggregate(client, 'decision', where, params),
        byTool: await queryAggregate(client, 'tool_name', where, params),
        byPolicy: await queryAggregate(client, 'policy_id', where, params),
      },
    };
  }

  static async close(): Promise<void> {
    await pool?.end?.();
    pool = null;
  }
}

export function buildToolAuditRows(entry: SessionLogEntry): ToolAuditRow[] {
  if (entry.entry_type !== 'turn') return [];
  const rows: ToolAuditRow[] = [];
  const calls = entry.assistant?.tool_calls || [];
  calls.forEach((call: any, index: number) => {
    const audit = call.audit_evidence || call.auditEvidence;
    if (!audit || audit.type !== 'tool_authorization') return;
    const toolCallId = String(call.tool_call_id || call.id || `${entry.turn_id}.tool.${index + 1}`);
    const timestamp = toMysqlDateTime(audit.timestamp || entry.timestamp);
    const row: ToolAuditRow = {
      auditId: stableAuditId(entry.turn_id, toolCallId, audit.policyId, audit.timestamp || entry.timestamp),
      timestamp,
      decision: normalizeText(audit.decision, 'unknown'),
      toolName: normalizeText(audit.toolName || call.name, 'unknown'),
      requestedName: nullableText(audit.requestedName),
      policyId: normalizeText(audit.policyId, 'unknown'),
      risk: normalizeText(audit.risk, 'unknown'),
      reason: nullableText(audit.reason),
      resourceScope: nullableText(audit.resourceScope),
      resourceType: nullableText(audit.resourceType),
      resourceAction: nullableText(audit.resourceAction),
      resourceSensitivity: nullableText(audit.resourceSensitivity),
      argsPreview: nullableText(audit.argsPreview),
      status: nullableText(call.status),
      errorCode: nullableText(call.error_code || call.errorCode),
      tenantId: nullableText(audit.tenantId),
      workspaceId: nullableText(audit.workspaceId),
      userId: nullableText(audit.userId),
      agentId: nullableText(audit.agentId),
      sessionId: entry.session_id,
      sessionType: entry.session_type,
      taskId: nullableText(audit.taskId),
      runId: nullableText(audit.runId),
      roleName: nullableText(audit.roleName),
      turnId: entry.turn_id,
      turn: typeof entry.turn === 'number' ? entry.turn : null,
      toolCallId,
      metadataJson: JSON.stringify({
        runId: nullableText(audit.runId),
        session: { sessionId: entry.session_id, sessionType: entry.session_type, turnId: entry.turn_id, turn: entry.turn },
      }),
    };
    rows.push(row);
  });
  return rows;
}

export function auditRowsToCsv(rows: ToolAuditRow[]): string {
  const headers = [
    'timestamp', 'decision', 'toolName', 'policyId', 'risk', 'tenantId', 'workspaceId', 'userId',
    'roleName', 'resourceType', 'resourceAction', 'resourceSensitivity', 'sessionType', 'sessionId',
    'turnId', 'toolCallId', 'status', 'errorCode', 'reason', 'resourceScope',
  ];
  return [
    headers.join(','),
    ...rows.map(row => headers.map(header => csvCell((row as any)[header])).join(',')),
  ].join('\n');
}

function buildWhereClause(query: ToolAuditQuery): { where: string; params: unknown[] } {
  const clauses: string[] = [];
  const params: unknown[] = [];
  const equals: Array<[keyof ToolAuditQuery, string]> = [
    ['tenantId', 'tenant_id'],
    ['workspaceId', 'workspace_id'],
    ['userId', 'user_id'],
    ['runId', 'run_id'],
    ['toolName', 'tool_name'],
    ['decision', 'decision'],
    ['policyId', 'policy_id'],
    ['resourceType', 'resource_type'],
    ['resourceAction', 'resource_action'],
    ['resourceSensitivity', 'resource_sensitivity'],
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
  return {
    where: clauses.length ? `WHERE ${clauses.join(' AND ')}` : '',
    params,
  };
}

async function queryAggregate(client: MysqlPool, column: string, where: string, params: unknown[]): Promise<Record<string, number>> {
  const [rows] = await client.execute(
    `SELECT ${column} AS label, COUNT(*) AS count
     FROM xiaoba_tool_authorization_audit
     ${where}
     GROUP BY ${column}
     ORDER BY count DESC
     LIMIT 20`,
    params,
  );
  const result: Record<string, number> = {};
  if (!Array.isArray(rows)) return result;
  for (const row of rows as any[]) result[String(row.label || 'unknown')] = Number(row.count || 0);
  return result;
}

function mysqlRowToAuditRow(row: any): ToolAuditRow {
  return {
    auditId: String(row.audit_id || ''),
    timestamp: toIsoish(row.occurred_at),
    decision: String(row.decision || ''),
    toolName: String(row.tool_name || ''),
    requestedName: nullableText(row.requested_name),
    policyId: String(row.policy_id || ''),
    risk: String(row.risk || ''),
    reason: nullableText(row.reason),
    resourceScope: nullableText(row.resource_scope),
    resourceType: nullableText(row.resource_type),
    resourceAction: nullableText(row.resource_action),
    resourceSensitivity: nullableText(row.resource_sensitivity),
    argsPreview: nullableText(row.args_preview),
    status: nullableText(row.status),
    errorCode: nullableText(row.error_code),
    tenantId: nullableText(row.tenant_id),
    workspaceId: nullableText(row.workspace_id),
    userId: nullableText(row.user_id),
    agentId: nullableText(row.agent_id),
    sessionId: String(row.session_id || ''),
    sessionType: String(row.session_type || ''),
    taskId: nullableText(row.task_id),
    runId: nullableText(row.run_id),
    roleName: nullableText(row.role_name),
    turnId: String(row.turn_id || ''),
    turn: row.turn_number === null || row.turn_number === undefined ? null : Number(row.turn_number),
    toolCallId: String(row.tool_call_id || ''),
    metadataJson: typeof row.metadata_json === 'string' ? row.metadata_json : JSON.stringify(row.metadata_json || {}),
  };
}

async function ensurePool(): Promise<MysqlPool> {
  if (pool) return pool;
  const config = resolveStateBackendConfig();
  if (!config.mysqlDsn) {
    throw new Error('MySQL audit store requires XIAOBA_MYSQL_DSN or MYSQL_HOST/MYSQL_USER/MYSQL_DATABASE.');
  }
  const mysqlModule = mysqlModuleForTest || loadMysqlModule();
  pool = mysqlModule.createPool(createPoolConfig(config.mysqlDsn));
  return pool;
}

function loadMysqlModule(): MysqlModule {
  try {
    return require('mysql2/promise');
  } catch {
    throw new Error('MySQL audit store requires mysql2/promise.');
  }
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

function stableAuditId(turnId: string, toolCallId: string, policyId: string, timestamp: string): string {
  return createHash('sha1').update(`${turnId}\n${toolCallId}\n${policyId}\n${timestamp}`).digest('hex');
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

function normalizeText(value: unknown, fallback: string): string {
  const text = String(value || '').trim();
  return text || fallback;
}

function nullableText(value: unknown): string | null {
  const text = String(value || '').trim();
  return text || null;
}

function csvCell(value: unknown): string {
  const text = String(value ?? '');
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}
