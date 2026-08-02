#!/usr/bin/env node

import 'dotenv/config';
import net from 'node:net';
import { createRequire } from 'node:module';
import { applyMysqlMigrations } from './lib/mysql-migrations.mjs';

const require = createRequire(import.meta.url);
const args = new Set(process.argv.slice(2));
const fix = args.has('--fix');
const required = args.has('--required') || enabled(process.env.XIAOBA_STATE_READINESS_REQUIRED);
const startup = args.has('--startup');
const timeoutMs = numberEnv('XIAOBA_STATE_READINESS_TIMEOUT_MS', 5000);
const config = resolveStateConfig(process.env);

const checks = [];

function add(id, ok, detail = '', fixHint = '') {
  checks.push({ id, ok, detail, fixHint });
}

async function main() {
  if (config.errors.length) {
    for (const [index, error] of config.errors.entries()) {
      add(`config_error_${index + 1}`, false, error, 'Set XIAOBA_REDIS_URL / XIAOBA_MYSQL_DSN or switch XIAOBA_STATE_BACKEND=local.');
    }
  }

  if (config.needsRedis) {
    if (config.redisUrl) await checkRedis(config.redisUrl);
  } else {
    add('redis_not_required', true, `mode=${config.mode} task=${config.taskBackend}`);
  }

  if (config.needsMysql) {
    if (config.mysqlDsn) await checkMysql(config.mysqlDsn);
  } else {
    add('mysql_not_required', true, `mode=${config.mode} cost=${config.costBackend}`);
  }

  for (const check of checks) {
    const mark = check.ok ? 'PASS' : 'FAIL';
    console.log(`${mark} ${check.id}${check.detail ? ` - ${check.detail}` : ''}`);
    if (!check.ok && check.fixHint) console.log(`  fix: ${check.fixHint}`);
  }

  const failed = checks.filter(check => !check.ok);
  if (failed.length) {
    console.error(`state_readiness: status=fail checks=${checks.length} failed=${failed.length}`);
    console.error('next:');
    console.error('- Start local dependencies: npm.cmd run state-backends:up');
    console.error('- Apply MySQL migrations: npm.cmd run state:readiness -- --fix');
    console.error('- Full local backend validation: npm.cmd run state-backends:test');
    process.exitCode = 1;
    return;
  }

  console.log(`state_readiness: status=pass mode=${config.mode} checks=${checks.length}${fix ? ' fix=true' : ''}${startup ? ' startup=true' : ''}`);
}

async function checkRedis(redisUrl) {
  let client;
  try {
    client = await RedisRespClient.connect(redisUrl, timeoutMs);
    const ping = await client.command(['PING']);
    add('redis_ping', ping === 'PONG', String(ping), 'Check Docker Desktop and run: npm.cmd run state-backends:up');

    const key = `xiaoba:readiness:${process.pid}:${Date.now()}`;
    const set = await client.command(['SET', key, 'ok', 'PX', '30000']);
    const got = await client.command(['GET', key]);
    await client.command(['DEL', key]);
    add('redis_roundtrip', set === 'OK' && got === 'ok', key, 'Verify Redis password/db in XIAOBA_REDIS_URL.');
  } catch (error) {
    add('redis_connection', false, error.message, 'Run npm.cmd run state-backends:up or fix XIAOBA_REDIS_URL.');
  } finally {
    client?.close();
  }
}

async function checkMysql(mysqlDsn) {
  const mysql = require('mysql2/promise');
  let connection;
  try {
    connection = await mysql.createConnection(mysqlDsn);
    const [versionRows] = await connection.query('SELECT VERSION() AS version');
    add('mysql_connection', true, Array.isArray(versionRows) ? `version=${versionRows[0]?.version || 'unknown'}` : '');

    if (fix) {
      const migration = await applyMysqlMigrations(connection);
      add('mysql_migrations_applied', true, `discovered=${migration.discovered} applied=${migration.applied.length}`);
    }

    await ensureMigrationTable(connection);
    await checkMigrations(connection);
    await checkTables(connection);
    await checkCostRoundtrip(connection);
  } catch (error) {
    add('mysql_connection_or_schema', false, error.message, 'Run npm.cmd run state-backends:up, then npm.cmd run state:readiness -- --fix.');
  } finally {
    await connection?.end();
  }
}

async function ensureMigrationTable(connection) {
  const [rows] = await connection.execute(
    "SELECT COUNT(*) AS count FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = 'xiaoba_schema_migrations'",
  );
  const count = Number(Array.isArray(rows) ? rows[0]?.count || 0 : 0);
  add('mysql_schema_migrations_table', count === 1, 'xiaoba_schema_migrations', 'Run npm.cmd run state:readiness -- --fix.');
}

async function checkMigrations(connection) {
  const required = [
    '001_state_evidence.sql',
    '002_task_evidence_store.sql',
    '003_identity_metadata.sql',
    '004_memory_identity_metadata.sql',
    '005_tool_authorization_audit.sql',
    '006_tool_audit_resource_dimensions.sql',
    '007_cost_events.sql',
    '008_execution_run_indexes.sql',
    '009_execution_run_templates.sql',
    '010_execution_run_events.sql',
  ];
  try {
    const [rows] = await connection.execute('SELECT version FROM xiaoba_schema_migrations');
    const applied = new Set(Array.isArray(rows) ? rows.map(row => row.version) : []);
    const missing = required.filter(version => !applied.has(version));
    add('mysql_migrations_complete', missing.length === 0, missing.length ? `missing=${missing.join(',')}` : `applied=${applied.size}`, 'Run npm.cmd run state:readiness -- --fix.');
  } catch (error) {
    add('mysql_migrations_complete', false, error.message, 'Run npm.cmd run state:readiness -- --fix.');
  }
}

async function checkTables(connection) {
  const requiredTables = [
    'xiaoba_long_term_memory',
    'xiaoba_structured_evidence',
    'xiaoba_task_evidence_objects',
    'xiaoba_tool_authorization_audit',
    'xiaoba_cost_events',
    'xiaoba_execution_runs',
    'xiaoba_restricted_dag_templates',
    'xiaoba_execution_run_events',
    'xiaoba_execution_write_attempts',
  ];
  const [rows] = await connection.execute(
    `SELECT table_name
     FROM information_schema.tables
     WHERE table_schema = DATABASE()
       AND table_name IN (${requiredTables.map(() => '?').join(',')})`,
    requiredTables,
  );
  const present = new Set(Array.isArray(rows) ? rows.map(row => row.TABLE_NAME || row.table_name) : []);
  for (const table of requiredTables) {
    add(`mysql_table_${table}`, present.has(table), table, 'Run npm.cmd run state:readiness -- --fix.');
  }
}

async function checkCostRoundtrip(connection) {
  const eventId = `readiness-${process.pid}-${Date.now()}`;
  try {
    await connection.execute(
      `INSERT INTO xiaoba_cost_events
        (event_id, occurred_at, event_type, provider, model, total_tokens, tenant_id, workspace_id, user_id, session_id, session_type, metadata_json)
       VALUES (?, NOW(3), 'readiness', 'readiness', 'readiness', 1, 'readiness', 'readiness', 'readiness', 'readiness', 'readiness', CAST(? AS JSON))`,
      [eventId, '{"readiness":true}'],
    );
    const [rows] = await connection.execute('SELECT event_id, total_tokens FROM xiaoba_cost_events WHERE event_id = ?', [eventId]);
    const row = Array.isArray(rows) ? rows[0] : undefined;
    add('mysql_cost_events_roundtrip', row?.event_id === eventId && Number(row?.total_tokens) === 1, eventId, 'Run npm.cmd run state:readiness -- --fix.');
  } catch (error) {
    add('mysql_cost_events_roundtrip', false, error.message, 'Run npm.cmd run state:readiness -- --fix.');
  } finally {
    await connection.execute('DELETE FROM xiaoba_cost_events WHERE event_id = ?', [eventId]).catch(() => {});
  }
}

function resolveStateConfig(env) {
  const mode = normalizeMode(env.XIAOBA_STATE_BACKEND);
  const taskBackend = String(env.XIAOBA_TASK_BACKEND || 'filesystem').trim().toLowerCase();
  const costBackend = String(env.XIAOBA_COST_BACKEND || '').trim().toLowerCase();
  const redisUrl = firstNonEmpty(env.XIAOBA_REDIS_URL, env.REDIS_URL);
  const mysqlDsn = firstNonEmpty(env.XIAOBA_MYSQL_DSN, buildMysqlDsn(env));
  const memoryMysql = enabled(env.XIAOBA_MEMORY_MYSQL_ENABLED);
  const evidenceMysql = enabled(env.XIAOBA_EVIDENCE_MYSQL_ENABLED) || String(env.XIAOBA_EVIDENCE_BACKEND || '').trim().toLowerCase() === 'mysql';
  const costMysql = costBackend === 'mysql' || Boolean(mysqlDsn && costBackend !== 'jsonl' && costBackend !== 'filesystem' && costBackend !== 'local');
  const needsRedis = mode === 'redis' || mode === 'hybrid' || taskBackend === 'redis';
  const needsMysql = mode === 'mysql' || mode === 'hybrid' || memoryMysql || evidenceMysql || costMysql;
  const errors = [];

  if (needsRedis && !redisUrl) errors.push('Redis backend is enabled but XIAOBA_REDIS_URL/REDIS_URL is missing.');
  if (needsMysql && !mysqlDsn) errors.push('MySQL backend is enabled but XIAOBA_MYSQL_DSN or MYSQL_HOST/MYSQL_USER/MYSQL_DATABASE is missing.');
  if (required && !needsRedis && !needsMysql) errors.push('No external state backend is enabled while readiness is required.');

  return {
    mode,
    taskBackend,
    costBackend,
    redisUrl,
    mysqlDsn,
    needsRedis,
    needsMysql,
    errors,
  };
}

class RedisRespClient {
  constructor(socket) {
    this.socket = socket;
    this.buffer = Buffer.alloc(0);
  }

  static connect(urlText, timeoutMs) {
    const url = new URL(urlText);
    const host = url.hostname || '127.0.0.1';
    const port = Number(url.port || 6379);
    const password = url.password ? decodeURIComponent(url.password) : '';
    const db = url.pathname && url.pathname !== '/' ? Number(url.pathname.slice(1)) : undefined;
    return new Promise((resolve, reject) => {
      const socket = net.createConnection({ host, port });
      const timer = setTimeout(() => {
        socket.destroy();
        reject(new Error(`Redis connection timed out: ${host}:${port}`));
      }, timeoutMs);
      socket.once('connect', async () => {
        clearTimeout(timer);
        const client = new RedisRespClient(socket);
        try {
          if (password) await client.command(['AUTH', password]);
          if (Number.isInteger(db)) await client.command(['SELECT', String(db)]);
          resolve(client);
        } catch (error) {
          socket.destroy();
          reject(error);
        }
      });
      socket.once('error', error => {
        clearTimeout(timer);
        reject(error);
      });
    });
  }

  command(parts) {
    this.socket.write(encodeRespArray(parts));
    return this.readReply();
  }

  close() {
    this.socket.end();
  }

  readReply() {
    return new Promise((resolve, reject) => {
      const onData = chunk => {
        this.buffer = Buffer.concat([this.buffer, chunk]);
        try {
          const parsed = parseResp(this.buffer);
          if (!parsed) return;
          this.buffer = this.buffer.slice(parsed.offset);
          cleanup();
          resolve(parsed.value);
        } catch (error) {
          cleanup();
          reject(error);
        }
      };
      const onError = error => {
        cleanup();
        reject(error);
      };
      const cleanup = () => {
        this.socket.off('data', onData);
        this.socket.off('error', onError);
      };
      this.socket.on('data', onData);
      this.socket.once('error', onError);
    });
  }
}

function encodeRespArray(parts) {
  const chunks = [`*${parts.length}\r\n`];
  for (const part of parts) {
    const value = Buffer.from(String(part));
    chunks.push(`$${value.length}\r\n`, value, '\r\n');
  }
  return Buffer.concat(chunks.map(chunk => Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)));
}

function parseResp(buffer, offset = 0) {
  if (offset >= buffer.length) return null;
  const type = String.fromCharCode(buffer[offset]);
  const lineEnd = buffer.indexOf('\r\n', offset);
  if (lineEnd < 0) return null;
  const line = buffer.slice(offset + 1, lineEnd).toString();
  const next = lineEnd + 2;

  if (type === '+') return { value: line, offset: next };
  if (type === '-') throw new Error(`Redis error: ${line}`);
  if (type === ':') return { value: Number(line), offset: next };
  if (type === '$') {
    const length = Number(line);
    if (length === -1) return { value: null, offset: next };
    const end = next + length;
    if (buffer.length < end + 2) return null;
    return { value: buffer.slice(next, end).toString(), offset: end + 2 };
  }
  throw new Error(`Unsupported Redis RESP type: ${type}`);
}

function normalizeMode(value) {
  const raw = String(value || 'local').trim().toLowerCase();
  return ['local', 'redis', 'mysql', 'hybrid'].includes(raw) ? raw : 'local';
}

function enabled(value) {
  return ['1', 'true', 'yes', 'on'].includes(String(value || '').trim().toLowerCase());
}

function firstNonEmpty(...values) {
  for (const value of values) {
    const trimmed = String(value || '').trim();
    if (trimmed) return trimmed;
  }
  return '';
}

function numberEnv(name, fallback) {
  const value = Number(process.env[name] || fallback);
  return Number.isFinite(value) && value >= 1000 ? Math.floor(value) : fallback;
}

function buildMysqlDsn(env) {
  const host = String(env.MYSQL_HOST || '').trim();
  const user = String(env.MYSQL_USER || '').trim();
  const database = String(env.MYSQL_DATABASE || '').trim();
  if (!host || !user || !database) return '';
  const port = String(env.MYSQL_PORT || '3306').trim();
  const password = String(env.MYSQL_PASSWORD || '').trim();
  const auth = password
    ? `${encodeURIComponent(user)}:${encodeURIComponent(password)}`
    : encodeURIComponent(user);
  return `mysql://${auth}@${host}:${port}/${database}`;
}

await main();
