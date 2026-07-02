import { createRequire } from 'node:module';
import { buildMysqlDsn, enabled, firstNonEmpty } from './mysql-task-evidence-retention.mjs';

const require = createRequire(import.meta.url);

export function shouldCleanMysqlToolAudit(env) {
  return enabled(env.XIAOBA_CLEAN_MYSQL_TOOL_AUDIT)
    || String(env.XIAOBA_TOOL_AUDIT_BACKEND || '').trim().toLowerCase() === 'mysql';
}

export async function cleanMysqlToolAudit({
  env = process.env,
  now = new Date(),
  retentionDays,
  dryRun,
  mysqlModule,
} = {}) {
  if (!shouldCleanMysqlToolAudit(env)) {
    return { skipped: true, deletedCount: 0, bytes: 0, retentionDays };
  }

  const dsn = firstNonEmpty(env.XIAOBA_MYSQL_DSN, buildMysqlDsn(env));
  if (!dsn) {
    throw new Error('MySQL tool audit cleanup requires XIAOBA_MYSQL_DSN or MYSQL_HOST/MYSQL_USER/MYSQL_DATABASE.');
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
      `SELECT COUNT(*) AS count,
              COALESCE(SUM(OCTET_LENGTH(reason) + OCTET_LENGTH(resource_scope) + OCTET_LENGTH(args_preview) + OCTET_LENGTH(metadata_json)), 0) AS bytes
       FROM xiaoba_tool_authorization_audit
       WHERE occurred_at < ?`,
      [cutoff],
    );
    const first = Array.isArray(rows) && rows[0] ? rows[0] : {};
    const deletedCount = Number(first.count || 0);
    const bytes = Number(first.bytes || 0);
    if (!dryRun && deletedCount > 0) {
      await connection.execute(
        'DELETE FROM xiaoba_tool_authorization_audit WHERE occurred_at < ?',
        [cutoff],
      );
    }
    return { skipped: false, deletedCount, bytes, retentionDays, cutoff };
  } finally {
    await connection.end?.();
  }
}
