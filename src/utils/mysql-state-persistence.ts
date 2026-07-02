import { createHash } from 'crypto';
import { resolveStateBackendConfig } from './state-backend-config';
import type { MemoryFinalizationResult, LongTermMemoryRecord } from './memory-finalizer';
import type { SessionLogEntry } from './session-turn-logger';
import { GracefulShutdown } from './graceful-shutdown';
import {
  RuntimeIdentityContext,
  normalizeRuntimeIdentity,
  runtimeIdentityRecord,
} from '../types/runtime-identity';
import { ToolAuditStore } from './tool-audit-store';

type MysqlPool = {
  execute: (sql: string, params?: unknown[]) => Promise<unknown>;
  end?: () => Promise<void>;
};

type MysqlModule = {
  createPool: (config: string | Record<string, unknown>) => MysqlPool;
};

let pool: MysqlPool | null = null;
let mysqlModuleForTest: MysqlModule | null = null;

interface PersistenceJob {
  kind: 'memory' | 'evidence';
  run: () => Promise<void>;
  attempts: number;
}

const persistenceQueue: PersistenceJob[] = [];
let queueProcessing = false;
let queueDropped = 0;
let queueWaiters: Array<() => void> = [];

export interface MysqlMemoryRow {
  sessionKeyHash: string;
  memoryId: string;
  kind: string;
  text: string;
  confidence: string;
  sourceJson: string;
  firstSeenAt: string;
  updatedAt: string;
  tenantId: string | null;
  workspaceId: string | null;
  userId: string | null;
  agentId: string | null;
  taskId: string | null;
  roleName: string | null;
  metadataJson: string;
}

export interface MysqlEvidenceRow {
  eventId: string;
  entryType: string;
  sessionId: string;
  sessionType: string;
  timestamp: string;
  tenantId: string | null;
  workspaceId: string | null;
  userId: string | null;
  agentId: string | null;
  taskId: string | null;
  roleName: string | null;
  metadataJson: string;
  payloadJson: string;
}

export class MysqlStatePersistence {
  static persistMemoryResult(result: MemoryFinalizationResult | null): void {
    if (!result || !shouldPersistMemory()) return;
    this.enqueue('memory', () => this.persistMemoryResultAsync(result));
  }

  static persistEvidence(entry: SessionLogEntry): void {
    if (!shouldPersistEvidence()) return;
    this.enqueue('evidence', () => this.persistEvidenceAsync(entry));
  }

  static async persistMemoryResultAsync(result: MemoryFinalizationResult): Promise<void> {
    const client = await this.ensurePool();
    for (const row of buildMemoryRows(result)) {
      await client.execute(
        `INSERT INTO xiaoba_long_term_memory
          (session_key_hash, memory_id, kind, text, confidence, source_json, first_seen_at, updated_at,
           tenant_id, workspace_id, user_id, agent_id, task_id, role_name, metadata_json)
         VALUES (?, ?, ?, ?, ?, CAST(? AS JSON), ?, ?, ?, ?, ?, ?, ?, ?, CAST(? AS JSON))
         ON DUPLICATE KEY UPDATE
          kind = VALUES(kind),
          text = VALUES(text),
          confidence = VALUES(confidence),
          source_json = VALUES(source_json),
          updated_at = VALUES(updated_at),
          tenant_id = VALUES(tenant_id),
          workspace_id = VALUES(workspace_id),
          user_id = VALUES(user_id),
          agent_id = VALUES(agent_id),
          task_id = VALUES(task_id),
          role_name = VALUES(role_name),
          metadata_json = VALUES(metadata_json)`,
        [
          row.sessionKeyHash,
          row.memoryId,
          row.kind,
          row.text,
          row.confidence,
          row.sourceJson,
          row.firstSeenAt,
          row.updatedAt,
          row.tenantId,
          row.workspaceId,
          row.userId,
          row.agentId,
          row.taskId,
          row.roleName,
          row.metadataJson,
        ],
      );
    }
  }

  static async persistEvidenceAsync(entry: SessionLogEntry): Promise<void> {
    const client = await this.ensurePool();
    const row = buildEvidenceRow(entry);
    await client.execute(
      `INSERT INTO xiaoba_structured_evidence
        (event_id, entry_type, session_id, session_type, occurred_at,
         tenant_id, workspace_id, user_id, agent_id, task_id, role_name,
         metadata_json, payload_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CAST(? AS JSON), CAST(? AS JSON))
       ON DUPLICATE KEY UPDATE
        tenant_id = VALUES(tenant_id),
        workspace_id = VALUES(workspace_id),
        user_id = VALUES(user_id),
        agent_id = VALUES(agent_id),
        task_id = VALUES(task_id),
        role_name = VALUES(role_name),
        metadata_json = VALUES(metadata_json),
        payload_json = VALUES(payload_json)`,
      [
        row.eventId,
        row.entryType,
        row.sessionId,
        row.sessionType,
        row.timestamp,
        row.tenantId,
        row.workspaceId,
        row.userId,
        row.agentId,
        row.taskId,
        row.roleName,
        row.metadataJson,
        row.payloadJson,
      ],
    );
    await ToolAuditStore.persistFromSessionLog(entry);
  }

  static setMysqlModuleForTest(module: MysqlModule | null): void {
    mysqlModuleForTest = module;
    pool = null;
  }

  static getQueueStats(): { queued: number; processing: boolean; dropped: number } {
    return {
      queued: persistenceQueue.length,
      processing: queueProcessing,
      dropped: queueDropped,
    };
  }

  static async flush(timeoutMs = Number(process.env.XIAOBA_MYSQL_FLUSH_TIMEOUT_MS || 10_000)): Promise<boolean> {
    if (!queueProcessing && persistenceQueue.length === 0) return true;
    return new Promise(resolve => {
      const timer = setTimeout(() => resolve(false), Math.max(1, timeoutMs));
      queueWaiters.push(() => {
        clearTimeout(timer);
        resolve(true);
      });
    });
  }

  static async close(): Promise<void> {
    await this.flush();
    await ToolAuditStore.close();
    await pool?.end?.();
    pool = null;
  }

  private static enqueue(kind: PersistenceJob['kind'], run: () => Promise<void>): void {
    const capacity = Math.max(1, Number(process.env.XIAOBA_MYSQL_QUEUE_CAPACITY || 1000));
    if (persistenceQueue.length >= capacity) {
      queueDropped += 1;
      console.error(`[MysqlStatePersistence] queue full; dropped ${kind} write (dropped=${queueDropped})`);
      return;
    }
    persistenceQueue.push({ kind, run, attempts: 0 });
    void this.processQueue();
  }

  private static async processQueue(): Promise<void> {
    if (queueProcessing) return;
    queueProcessing = true;
    const maxAttempts = Math.max(1, Number(process.env.XIAOBA_MYSQL_WRITE_MAX_ATTEMPTS || 3));
    try {
      while (persistenceQueue.length > 0) {
        const job = persistenceQueue.shift()!;
        try {
          await job.run();
        } catch (error) {
          job.attempts += 1;
          if (job.attempts < maxAttempts) {
            await delay(Math.min(5000, 250 * 2 ** (job.attempts - 1)));
            persistenceQueue.unshift(job);
          } else {
            reportPersistenceFailure(job.kind, error);
          }
        }
      }
    } finally {
      queueProcessing = false;
      if (persistenceQueue.length > 0) {
        void this.processQueue();
      } else {
        const waiters = queueWaiters.splice(0);
        for (const resolve of waiters) resolve();
      }
    }
  }

  private static async ensurePool(): Promise<MysqlPool> {
    if (pool) return pool;
    const config = resolveStateBackendConfig();
    if (!config.mysqlDsn) {
      throw new Error('MySQL persistence requires XIAOBA_MYSQL_DSN or MYSQL_HOST/MYSQL_USER/MYSQL_DATABASE.');
    }
    const mysqlModule = mysqlModuleForTest || loadMysqlModule();
    pool = mysqlModule.createPool(createPoolConfig(config.mysqlDsn));
    return pool;
  }
}

export function buildMemoryRows(result: MemoryFinalizationResult): MysqlMemoryRow[] {
  const identity = runtimeIdentityRecord(normalizeRuntimeIdentity(result.identity));
  return result.records.map(recordToRow(result.sessionKeyHash, identity));
}

export function buildEvidenceRow(entry: SessionLogEntry): MysqlEvidenceRow {
  const eventId = entry.entry_type === 'turn'
    ? entry.turn_id
    : entry.event_id;
  const identity = extractEvidenceIdentity(entry);
  const identityRecord = runtimeIdentityRecord(identity);
  return {
    eventId: eventId || stableEventId(entry),
    entryType: entry.entry_type,
    sessionId: entry.session_id,
    sessionType: entry.session_type,
    timestamp: toMysqlDateTime(entry.timestamp),
    tenantId: identityRecord?.tenantId || null,
    workspaceId: identityRecord?.workspaceId || null,
    userId: identityRecord?.userId || null,
    agentId: identityRecord?.agentId || null,
    taskId: identityRecord?.taskId || null,
    roleName: identityRecord?.roleName || null,
    metadataJson: JSON.stringify({ identity: identityRecord || undefined }),
    payloadJson: JSON.stringify(entry),
  };
}

function extractEvidenceIdentity(entry: SessionLogEntry): RuntimeIdentityContext {
  const direct = normalizeRuntimeIdentity((entry as any).identity);
  if (Object.keys(runtimeIdentityRecord(direct) || {}).length > 0) return direct;
  if (entry.entry_type !== 'turn') return {};
  for (const call of entry.assistant?.tool_calls || []) {
    const auditEvidence = (call as any).audit_evidence || (call as any).auditEvidence;
    const identity = normalizeRuntimeIdentity(auditEvidence?.identity || auditEvidence);
    if (Object.keys(runtimeIdentityRecord(identity) || {}).length > 0) return identity;
  }
  return {};
}

function recordToRow(
  sessionKeyHash: string,
  identityRecord: ReturnType<typeof runtimeIdentityRecord>,
): (record: LongTermMemoryRecord) => MysqlMemoryRow {
  return record => ({
    sessionKeyHash,
    memoryId: record.id,
    kind: record.kind,
    text: record.text,
    confidence: record.confidence,
    sourceJson: JSON.stringify(record.source),
    firstSeenAt: toMysqlDateTime(record.firstSeenAt),
    updatedAt: toMysqlDateTime(record.updatedAt),
    tenantId: identityRecord?.tenantId || null,
    workspaceId: identityRecord?.workspaceId || null,
    userId: identityRecord?.userId || null,
    agentId: identityRecord?.agentId || null,
    taskId: identityRecord?.taskId || null,
    roleName: identityRecord?.roleName || null,
    metadataJson: JSON.stringify({ identity: identityRecord || undefined }),
  });
}

function shouldPersistMemory(): boolean {
  const config = resolveStateBackendConfig();
  return config.longTermMemory === 'mysql' || enabled(process.env.XIAOBA_MEMORY_MYSQL_ENABLED);
}

function shouldPersistEvidence(): boolean {
  const config = resolveStateBackendConfig();
  return config.structuredEvidence === 'mysql' || enabled(process.env.XIAOBA_EVIDENCE_MYSQL_ENABLED);
}

function loadMysqlModule(): MysqlModule {
  try {
    return require('mysql2/promise');
  } catch {
    throw new Error('MySQL persistence requires mysql2/promise.');
  }
}

function stableEventId(entry: SessionLogEntry): string {
  return createHash('sha1').update(JSON.stringify(entry)).digest('hex').slice(0, 32);
}

function toMysqlDateTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return toMysqlDateTime(new Date().toISOString());
  }
  return date.toISOString().replace('T', ' ').replace('Z', '').slice(0, 23);
}

function enabled(value: unknown): boolean {
  return ['1', 'true', 'yes', 'on'].includes(String(value || '').trim().toLowerCase());
}

function reportPersistenceFailure(kind: 'memory' | 'evidence', error: unknown): void {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`[MysqlStatePersistence] ${kind} persistence failed: ${message}`);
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

function delay(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

GracefulShutdown.addHandler('mysql-state-persistence', async () => {
  await MysqlStatePersistence.close();
});
