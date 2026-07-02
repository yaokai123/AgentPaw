import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

export function enabled(value) {
  return ['1', 'true', 'yes', 'on'].includes(String(value || '').trim().toLowerCase());
}

export function firstNonEmpty(...values) {
  for (const value of values) {
    const trimmed = String(value || '').trim();
    if (trimmed) return trimmed;
  }
  return '';
}

export function buildMysqlDsn(env) {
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

export function shouldCleanMysqlTaskEvidence(env) {
  return String(env.XIAOBA_EVIDENCE_BACKEND || '').trim().toLowerCase() === 'mysql'
    || enabled(env.XIAOBA_CLEAN_MYSQL_EVIDENCE);
}

export async function cleanMysqlTaskEvidence({
  env = process.env,
  now = new Date(),
  retentionDays,
  dryRun,
  mysqlModule,
} = {}) {
  if (!shouldCleanMysqlTaskEvidence(env)) {
    return { skipped: true, deletedCount: 0, bytes: 0, retentionDays };
  }

  const dsn = firstNonEmpty(env.XIAOBA_MYSQL_DSN, buildMysqlDsn(env));
  if (!dsn) {
    throw new Error('MySQL task evidence cleanup requires XIAOBA_MYSQL_DSN or MYSQL_HOST/MYSQL_USER/MYSQL_DATABASE.');
  }

  const mysql = mysqlModule || require('mysql2/promise');
  const connection = await mysql.createConnection(dsn);
  const cutoff = new Date(now.getTime() - retentionDays * 24 * 60 * 60 * 1000)
    .toISOString()
    .replace('T', ' ')
    .replace('Z', '')
    .slice(0, 23);
  try {
    const [rows] = await connection.execute(
      `SELECT COUNT(*) AS count, COALESCE(SUM(OCTET_LENGTH(text_payload)), 0) AS bytes
       FROM xiaoba_task_evidence_objects
       WHERE occurred_at < ?`,
      [cutoff],
    );
    const first = Array.isArray(rows) && rows[0] ? rows[0] : {};
    const deletedCount = Number(first.count || 0);
    const bytes = Number(first.bytes || 0);
    if (!dryRun && deletedCount > 0) {
      await connection.execute(
        'DELETE FROM xiaoba_task_evidence_objects WHERE occurred_at < ?',
        [cutoff],
      );
    }
    return { skipped: false, deletedCount, bytes, retentionDays, cutoff };
  } finally {
    await connection.end?.();
  }
}
