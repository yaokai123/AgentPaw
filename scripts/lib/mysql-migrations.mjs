import fs from 'node:fs/promises';
import path from 'node:path';

export async function applyMysqlMigrations(connection, root = process.cwd()) {
  await connection.execute(`CREATE TABLE IF NOT EXISTS xiaoba_schema_migrations (
    version VARCHAR(128) NOT NULL PRIMARY KEY,
    applied_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3)
  )`);

  const migrationsDir = path.join(root, 'migrations', 'mysql');
  const files = (await fs.readdir(migrationsDir))
    .filter(file => /^\d+.*\.sql$/i.test(file))
    .sort((a, b) => a.localeCompare(b));
  const applied = [];

  for (const file of files) {
    const [rows] = await connection.execute(
      'SELECT version FROM xiaoba_schema_migrations WHERE version = ?',
      [file],
    );
    if (Array.isArray(rows) && rows.length > 0) continue;

    const sql = await fs.readFile(path.join(migrationsDir, file), 'utf-8');
    const statements = sql
      .split(/;\s*(?:\r?\n|$)/)
      .map(statement => statement.trim())
      .filter(Boolean);

    await connection.beginTransaction();
    try {
      for (const statement of statements) {
        try {
          await connection.query(statement);
        } catch (error) {
          if (isIdempotentMysqlDdlError(error)) continue;
          throw error;
        }
      }
      await connection.execute(
        'INSERT INTO xiaoba_schema_migrations (version) VALUES (?)',
        [file],
      );
      await connection.commit();
      applied.push(file);
    } catch (error) {
      await connection.rollback();
      throw error;
    }
  }

  return { discovered: files.length, applied };
}

function isIdempotentMysqlDdlError(error) {
  return ['ER_DUP_FIELDNAME', 'ER_DUP_KEYNAME'].includes(String(error?.code || ''));
}
