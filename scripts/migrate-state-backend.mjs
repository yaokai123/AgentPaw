#!/usr/bin/env node

import 'dotenv/config';
import { createRequire } from 'node:module';
import { applyMysqlMigrations } from './lib/mysql-migrations.mjs';

const require = createRequire(import.meta.url);
const mysql = require('mysql2/promise');
const dsn = process.env.XIAOBA_MYSQL_DSN || buildMysqlDsn(process.env);

if (!dsn) {
  console.error('state_backend_migrate: status=fail reason=mysql_dsn_missing');
  process.exit(1);
}

const connection = await mysql.createConnection(dsn);
try {
  const result = await applyMysqlMigrations(connection);
  console.log(`state_backend_migrate: status=pass discovered=${result.discovered} applied=${result.applied.length}`);
  for (const migration of result.applied) console.log(`applied=${migration}`);
} finally {
  await connection.end();
}

function buildMysqlDsn(env) {
  const host = String(env.MYSQL_HOST || '').trim();
  const user = String(env.MYSQL_USER || '').trim();
  const database = String(env.MYSQL_DATABASE || '').trim();
  if (!host || !user || !database) return '';
  const password = String(env.MYSQL_PASSWORD || '').trim();
  const auth = password
    ? `${encodeURIComponent(user)}:${encodeURIComponent(password)}`
    : encodeURIComponent(user);
  return `mysql://${auth}@${host}:${env.MYSQL_PORT || 3306}/${database}`;
}
