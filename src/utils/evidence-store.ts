import * as fs from 'fs';
import * as path from 'path';
import { resolveStateBackendConfig } from './state-backend-config';
import {
  RuntimeIdentityContext,
  normalizeRuntimeIdentity,
  runtimeIdentityRecord,
} from '../types/runtime-identity';

const DEFAULT_EVIDENCE_ROOT = path.join('data', 'evidence');

export type EvidenceBackend = 'filesystem' | 'mysql';

export interface EvidenceLocation {
  absolutePath: string;
  referencePath: string;
}

export interface EvidenceStore {
  readonly backend: EvidenceBackend;
  readonly root: string;
  rawLocation(date: string, sessionId: string, nodeId: string): EvidenceLocation;
  ledgerLocation(date: string, sessionId: string): EvidenceLocation;
  canvasLocation(date: string, sessionId: string): EvidenceLocation;
  writeJson(location: EvidenceLocation, value: unknown): Promise<void>;
  appendJsonLine(location: EvidenceLocation, value: unknown): Promise<void>;
  writeText(location: EvidenceLocation, text: string): Promise<void>;
  readText(referencePath: string, workingDirectory: string): Promise<string>;
  exists(referencePath: string, workingDirectory: string): Promise<boolean>;
  resolveReference(referencePath: string, workingDirectory: string): EvidenceLocation;
  close?(): Promise<void>;
}

export function createEvidenceStoreFromEnv(): EvidenceStore {
  const backend = String(process.env.XIAOBA_EVIDENCE_BACKEND || 'filesystem').trim().toLowerCase();
  if (backend === 'mysql') {
    return new MysqlEvidenceStore();
  }
  if (backend !== 'filesystem' && backend !== 'local') {
    throw new Error(`unsupported evidence backend: ${backend}`);
  }
  return new FilesystemEvidenceStore(process.env.XIAOBA_EVIDENCE_ROOT);
}

export class FilesystemEvidenceStore implements EvidenceStore {
  readonly backend: EvidenceBackend = 'filesystem';
  readonly root: string;

  constructor(root?: string) {
    this.root = path.resolve(root || DEFAULT_EVIDENCE_ROOT);
  }

  rawLocation(date: string, sessionId: string, nodeId: string): EvidenceLocation {
    return this.location('tool-results', date, sessionId, `${nodeId}.json`);
  }

  ledgerLocation(date: string, sessionId: string): EvidenceLocation {
    return this.location('tool-ledgers', date, `${sessionId}.jsonl`);
  }

  canvasLocation(date: string, sessionId: string): EvidenceLocation {
    return this.location('tool-ledgers', date, `${sessionId}.mmd`);
  }

  async writeJson(location: EvidenceLocation, value: unknown): Promise<void> {
    this.ensureParent(location.absolutePath);
    fs.writeFileSync(location.absolutePath, JSON.stringify(value, null, 2), 'utf8');
  }

  async appendJsonLine(location: EvidenceLocation, value: unknown): Promise<void> {
    this.ensureParent(location.absolutePath);
    fs.appendFileSync(location.absolutePath, `${JSON.stringify(value)}\n`, 'utf8');
  }

  async writeText(location: EvidenceLocation, text: string): Promise<void> {
    this.ensureParent(location.absolutePath);
    fs.writeFileSync(location.absolutePath, text, 'utf8');
  }

  async readText(referencePath: string, workingDirectory: string): Promise<string> {
    return fs.readFileSync(this.resolveReference(referencePath, workingDirectory).absolutePath, 'utf8');
  }

  async exists(referencePath: string, workingDirectory: string): Promise<boolean> {
    try {
      return fs.existsSync(this.resolveReference(referencePath, workingDirectory).absolutePath);
    } catch {
      return false;
    }
  }

  resolveReference(referencePath: string, workingDirectory: string): EvidenceLocation {
    if (!referencePath.trim()) {
      throw new Error('evidence path is empty');
    }

    const absolutePath = path.isAbsolute(referencePath)
      ? referencePath
      : path.resolve(workingDirectory, referencePath);
    if (!this.isInsideRoot(absolutePath)) {
      throw new Error('evidence path must be inside data/evidence');
    }
    return {
      absolutePath,
      referencePath: this.toReferencePath(absolutePath),
    };
  }

  private location(...parts: string[]): EvidenceLocation {
    const absolutePath = path.join(this.root, ...parts);
    return {
      absolutePath,
      referencePath: this.toReferencePath(absolutePath),
    };
  }

  private toReferencePath(absolutePath: string): string {
    const cwd = path.resolve(process.cwd());
    const target = path.resolve(absolutePath);
    const relative = path.relative(cwd, target);
    const staysInsideCwd = relative && !relative.startsWith('..') && !path.isAbsolute(relative);
    return (staysInsideCwd ? relative : target).replace(/\\/g, '/');
  }

  private ensureParent(filePath: string): void {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
  }

  private isInsideRoot(filePath: string): boolean {
    const target = path.resolve(filePath).toLowerCase();
    const root = this.root.toLowerCase();
    const rootWithSep = root.endsWith(path.sep) ? root : root + path.sep;
    return target === root || target.startsWith(rootWithSep);
  }
}

type MysqlPool = {
  execute: (sql: string, params?: unknown[]) => Promise<any>;
  end?: () => Promise<void>;
};

type MysqlModule = {
  createPool: (config: string | Record<string, unknown>) => MysqlPool;
};

let mysqlEvidenceModuleForTest: MysqlModule | null = null;

export function setMysqlEvidenceModuleForTest(module: MysqlModule | null): void {
  mysqlEvidenceModuleForTest = module;
}

export class MysqlEvidenceStore implements EvidenceStore {
  readonly backend: EvidenceBackend = 'mysql';
  readonly root = 'mysql://evidence';
  private pool: MysqlPool | null = null;

  rawLocation(date: string, sessionId: string, nodeId: string): EvidenceLocation {
    return this.location('raw', date, sessionId, nodeId);
  }

  ledgerLocation(date: string, sessionId: string): EvidenceLocation {
    return this.location('ledger', date, sessionId);
  }

  canvasLocation(date: string, sessionId: string): EvidenceLocation {
    return this.location('canvas', date, sessionId);
  }

  async writeJson(location: EvidenceLocation, value: unknown): Promise<void> {
    const metadata = this.metadata(location.referencePath);
    const identity = extractTaskEvidenceIdentity(value);
    await this.upsertObject({
      referencePath: location.referencePath,
      ...metadata,
      identity,
      payloadJson: JSON.stringify(value),
      textPayload: JSON.stringify(value, null, 2),
    });
  }

  async appendJsonLine(location: EvidenceLocation, value: unknown): Promise<void> {
    const metadata = this.metadata(location.referencePath);
    const line = `${JSON.stringify(value)}\n`;
    const pool = await this.ensurePool();
    await pool.execute(
      `INSERT INTO xiaoba_task_evidence_objects
        (reference_path, object_kind, session_id, node_id, occurred_at,
         tenant_id, workspace_id, user_id, agent_id, task_id, role_name,
         metadata_json, payload_json, text_payload)
       VALUES (?, ?, ?, ?, NOW(3), NULL, NULL, NULL, NULL, NULL, NULL, CAST(? AS JSON), NULL, ?)
       ON DUPLICATE KEY UPDATE
        occurred_at = VALUES(occurred_at),
        metadata_json = VALUES(metadata_json),
        text_payload = CONCAT(COALESCE(text_payload, ''), VALUES(text_payload))`,
      [
        location.referencePath,
        metadata.objectKind,
        metadata.sessionId,
        metadata.nodeId,
        '{}',
        line,
      ],
    );
  }

  async writeText(location: EvidenceLocation, text: string): Promise<void> {
    const metadata = this.metadata(location.referencePath);
    await this.upsertObject({
      referencePath: location.referencePath,
      ...metadata,
      identity: {},
      payloadJson: null,
      textPayload: text,
    });
  }

  async readText(referencePath: string, _workingDirectory: string): Promise<string> {
    const location = this.resolveReference(referencePath, _workingDirectory);
    const pool = await this.ensurePool();
    const [rows] = await pool.execute(
      'SELECT text_payload FROM xiaoba_task_evidence_objects WHERE reference_path = ?',
      [location.referencePath],
    );
    if (!Array.isArray(rows) || rows.length === 0) {
      throw new Error(`evidence reference does not exist: ${referencePath}`);
    }
    return String((rows[0] as any).text_payload || '');
  }

  async exists(referencePath: string, workingDirectory: string): Promise<boolean> {
    try {
      const location = this.resolveReference(referencePath, workingDirectory);
      const pool = await this.ensurePool();
      const [rows] = await pool.execute(
        'SELECT reference_path FROM xiaoba_task_evidence_objects WHERE reference_path = ? LIMIT 1',
        [location.referencePath],
      );
      return Array.isArray(rows) && rows.length > 0;
    } catch {
      return false;
    }
  }

  resolveReference(referencePath: string, _workingDirectory: string): EvidenceLocation {
    const normalized = referencePath.trim();
    if (!normalized.startsWith(`${this.root}/`)) {
      throw new Error('evidence reference must use mysql://evidence');
    }
    return {
      absolutePath: normalized,
      referencePath: normalized,
    };
  }

  async close(): Promise<void> {
    await this.pool?.end?.();
    this.pool = null;
  }

  private location(kind: 'raw' | 'ledger' | 'canvas', date: string, sessionId: string, nodeId?: string): EvidenceLocation {
    const referencePath = [
      this.root,
      kind,
      encodeURIComponent(date),
      encodeURIComponent(sessionId),
      ...(nodeId ? [encodeURIComponent(nodeId)] : []),
    ].join('/');
    return {
      absolutePath: referencePath,
      referencePath,
    };
  }

  private metadata(referencePath: string): {
    objectKind: string;
    sessionId: string;
    nodeId: string | null;
  } {
    const location = this.resolveReference(referencePath, process.cwd());
    const url = new URL(location.referencePath);
    const parts = url.pathname.split('/').filter(Boolean).map(part => decodeURIComponent(part));
    const [objectKind = 'unknown', _date = '', sessionId = '', nodeId = null] = parts;
    return {
      objectKind,
      sessionId,
      nodeId,
    };
  }

  private async upsertObject(value: {
    referencePath: string;
    objectKind: string;
    sessionId: string;
    nodeId: string | null;
    identity?: RuntimeIdentityContext;
    payloadJson: string | null;
    textPayload: string;
  }): Promise<void> {
    const pool = await this.ensurePool();
    const identity = runtimeIdentityRecord(value.identity);
    const metadataJson = JSON.stringify({ identity: identity || undefined });
    await pool.execute(
      `INSERT INTO xiaoba_task_evidence_objects
        (reference_path, object_kind, session_id, node_id, occurred_at,
         tenant_id, workspace_id, user_id, agent_id, task_id, role_name,
         metadata_json, payload_json, text_payload)
       VALUES (?, ?, ?, ?, NOW(3), ?, ?, ?, ?, ?, ?, CAST(? AS JSON), CAST(? AS JSON), ?)
       ON DUPLICATE KEY UPDATE
        object_kind = VALUES(object_kind),
        session_id = VALUES(session_id),
        node_id = VALUES(node_id),
        occurred_at = VALUES(occurred_at),
        tenant_id = VALUES(tenant_id),
        workspace_id = VALUES(workspace_id),
        user_id = VALUES(user_id),
        agent_id = VALUES(agent_id),
        task_id = VALUES(task_id),
        role_name = VALUES(role_name),
        metadata_json = VALUES(metadata_json),
        payload_json = VALUES(payload_json),
        text_payload = VALUES(text_payload)`,
      [
        value.referencePath,
        value.objectKind,
        value.sessionId,
        value.nodeId,
        identity?.tenantId || null,
        identity?.workspaceId || null,
        identity?.userId || null,
        identity?.agentId || null,
        identity?.taskId || null,
        identity?.roleName || null,
        metadataJson,
        value.payloadJson,
        value.textPayload,
      ],
    );
  }

  private async ensurePool(): Promise<MysqlPool> {
    if (this.pool) return this.pool;
    const config = resolveStateBackendConfig();
    if (!config.mysqlDsn) {
      throw new Error('MySQL evidence store requires XIAOBA_MYSQL_DSN or MYSQL_HOST/MYSQL_USER/MYSQL_DATABASE.');
    }
    const mysqlModule = mysqlEvidenceModuleForTest || loadMysqlModule();
    this.pool = mysqlModule.createPool(createPoolConfig(config.mysqlDsn));
    return this.pool;
  }
}

function loadMysqlModule(): MysqlModule {
  try {
    return require('mysql2/promise');
  } catch {
    throw new Error('MySQL evidence store requires mysql2/promise.');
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

function extractTaskEvidenceIdentity(value: unknown): RuntimeIdentityContext {
  const direct = normalizeRuntimeIdentity((value as any)?.identity);
  if (runtimeIdentityRecord(direct)) return direct;
  return normalizeRuntimeIdentity((value as any)?.audit_evidence?.identity);
}
