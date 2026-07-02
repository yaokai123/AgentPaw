import { describe, test } from 'node:test';
import * as assert from 'node:assert';
import { spawnSync } from 'node:child_process';
import { resolveStateBackendConfig } from '../src/utils/state-backend-config';

describe('state backend production configuration', () => {
  test('defaults to local filesystem state for desktop and CLI use', () => {
    const config = resolveStateBackendConfig({});

    assert.strictEqual(config.mode, 'local');
    assert.strictEqual(config.durableSession, 'filesystem');
    assert.strictEqual(config.durableTask, 'filesystem');
    assert.strictEqual(config.longTermMemory, 'filesystem');
    assert.strictEqual(config.structuredEvidence, 'filesystem');
    assert.deepStrictEqual(config.errors, []);
  });

  test('hybrid mode requires Redis for sessions and MySQL for memory/evidence', () => {
    const config = resolveStateBackendConfig({
      XIAOBA_STATE_BACKEND: 'hybrid',
    });

    assert.strictEqual(config.durableSession, 'redis');
    assert.strictEqual(config.longTermMemory, 'mysql');
    assert.strictEqual(config.structuredEvidence, 'mysql');
    assert.ok(config.errors.some(error => error.includes('Redis-backed durable sessions')));
    assert.ok(config.errors.some(error => error.includes('MySQL-backed state')));
  });

  test('hybrid mode accepts explicit Redis URL and MySQL DSN', () => {
    const config = resolveStateBackendConfig({
      XIAOBA_STATE_BACKEND: 'hybrid',
      XIAOBA_REDIS_URL: 'redis://127.0.0.1:6379/0',
      XIAOBA_MYSQL_DSN: 'mysql://user:pass@127.0.0.1:3306/xiaoba',
    });

    assert.strictEqual(config.redisUrl, 'redis://127.0.0.1:6379/0');
    assert.strictEqual(config.mysqlDsn, 'mysql://user:pass@127.0.0.1:3306/xiaoba');
    assert.deepStrictEqual(config.errors, []);
  });

  test('distributed mode requires Redis-backed durable tasks', () => {
    const config = resolveStateBackendConfig({
      XIAOBA_REQUIRE_DISTRIBUTED_STATE: 'true',
      XIAOBA_STATE_BACKEND: 'hybrid',
      XIAOBA_REDIS_URL: 'redis://127.0.0.1:6379/0',
      XIAOBA_MYSQL_DSN: 'mysql://user:pass@127.0.0.1:3306/xiaoba',
      XIAOBA_TASK_BACKEND: 'filesystem',
    });

    assert.ok(config.errors.some(error => error.includes('XIAOBA_TASK_BACKEND=redis')));
  });

  test('production mode rejects missing and local-default backend passwords', () => {
    const config = resolveStateBackendConfig({
      NODE_ENV: 'production',
      XIAOBA_STATE_BACKEND: 'hybrid',
      XIAOBA_REDIS_URL: 'redis://:xiaoba_redis_local_only@127.0.0.1:6379/0',
      XIAOBA_MYSQL_DSN: 'mysql://user:xiaoba_pass@127.0.0.1:3306/xiaoba',
    });

    assert.ok(config.errors.some(error => error.includes('Production Redis')));
    assert.ok(config.errors.some(error => error.includes('Production MySQL')));
  });

  test('ops health fails fast when distributed state is required but still local', () => {
    const result = spawnSync(process.execPath, ['scripts/health-check.mjs'], {
      cwd: process.cwd(),
      encoding: 'utf-8',
      env: {
        ...process.env,
        XIAOBA_REQUIRE_DISTRIBUTED_STATE: 'true',
        XIAOBA_STATE_BACKEND: 'local',
      },
      timeout: 30_000,
    });

    assert.notStrictEqual(result.status, 0);
    assert.match(result.stdout, /FAIL state_backend_durable_session/);
    assert.match(result.stdout, /FAIL state_backend_error_1/);
  });

  test('ops health rejects unsupported task evidence backends', () => {
    const result = spawnSync(process.execPath, ['scripts/health-check.mjs'], {
      cwd: process.cwd(),
      encoding: 'utf-8',
      env: {
        ...process.env,
        XIAOBA_EVIDENCE_BACKEND: 'redis',
      },
      timeout: 30_000,
    });

    assert.notStrictEqual(result.status, 0);
    assert.match(result.stdout, /FAIL evidence_store_backend_valid/);
    assert.match(result.stdout, /unsupported XIAOBA_EVIDENCE_BACKEND=redis/);
  });

  test('ops health accepts mysql task evidence backend when MySQL DSN is configured', () => {
    const result = spawnSync(process.execPath, ['scripts/health-check.mjs'], {
      cwd: process.cwd(),
      encoding: 'utf-8',
      env: {
        ...process.env,
        XIAOBA_STATE_BACKEND: 'local',
        XIAOBA_TASK_BACKEND: 'filesystem',
        XIAOBA_REQUIRE_DISTRIBUTED_STATE: 'false',
        XIAOBA_EVIDENCE_BACKEND: 'mysql',
        XIAOBA_MYSQL_DSN: 'mysql://user:pass@127.0.0.1:3306/xiaoba',
      },
      timeout: 30_000,
    });

    assert.strictEqual(result.status, 0, result.stderr || result.stdout);
    assert.match(result.stdout, /PASS evidence_store_backend_valid/);
    assert.match(result.stdout, /PASS evidence_store_mysql_config/);
  });
});
