import { describe, test } from 'node:test';
import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { spawnSync } from 'node:child_process';
import { cleanMysqlTaskEvidence } from '../scripts/lib/mysql-task-evidence-retention.mjs';

describe('clean-logs retention', () => {
  test('removes expired session logs and keeps fresh files', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'xiaoba-clean-logs-'));
    const scriptPath = path.join(process.cwd(), 'scripts', 'clean-logs.mjs');
    try {
      const oldLog = path.join(root, 'logs', 'sessions', 'old.jsonl');
      const freshLog = path.join(root, 'logs', 'sessions', 'fresh.jsonl');
      const oldEvidence = path.join(root, 'data', 'evidence', 'tool-results', '2026-01-01', 'session', 'old.json');
      const freshEvidence = path.join(root, 'data', 'evidence', 'tool-ledgers', '2026-01-02', 'fresh.jsonl');
      fs.mkdirSync(path.dirname(oldLog), { recursive: true });
      fs.mkdirSync(path.dirname(oldEvidence), { recursive: true });
      fs.mkdirSync(path.dirname(freshEvidence), { recursive: true });
      fs.writeFileSync(oldLog, '{}\n', 'utf-8');
      fs.writeFileSync(freshLog, '{}\n', 'utf-8');
      fs.writeFileSync(oldEvidence, '{}\n', 'utf-8');
      fs.writeFileSync(freshEvidence, '{}\n', 'utf-8');

      const oldTime = new Date(Date.now() - 5 * 24 * 60 * 60 * 1000);
      fs.utimesSync(oldLog, oldTime, oldTime);
      fs.utimesSync(oldEvidence, oldTime, oldTime);

      const result = spawnSync(process.execPath, [scriptPath], {
        cwd: root,
        encoding: 'utf-8',
        env: {
          ...process.env,
          XIAOBA_SESSION_LOG_RETENTION_DAYS: '1',
          XIAOBA_DATA_RETENTION_DAYS: '1',
          XIAOBA_LEGACY_LOG_RETENTION_DAYS: '1',
          XIAOBA_EVIDENCE_RETENTION_DAYS: '1',
        },
      });

      assert.strictEqual(result.status, 0, result.stderr || result.stdout);
      assert.strictEqual(fs.existsSync(oldLog), false);
      assert.strictEqual(fs.existsSync(freshLog), true);
      assert.strictEqual(fs.existsSync(oldEvidence), false);
      assert.strictEqual(fs.existsSync(freshEvidence), true);
      assert.match(result.stdout, /task evidence artifacts: deleted=1/);
      assert.match(result.stdout, /clean-logs: status=pass/);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  test('cleans MySQL task evidence rows by retention cutoff with dry-run support', async () => {
    const executions: Array<{ sql: string; params?: unknown[] }> = [];
    const mysqlModule = {
      createConnection: async () => ({
        execute: async (sql: string, params?: unknown[]) => {
          executions.push({ sql, params });
          if (/SELECT COUNT/.test(sql)) {
            return [[{ count: 2, bytes: 42 }]];
          }
          return [[]];
        },
        end: async () => {},
      }),
    };

    const dry = await cleanMysqlTaskEvidence({
      env: {
        XIAOBA_EVIDENCE_BACKEND: 'mysql',
        XIAOBA_MYSQL_DSN: 'mysql://user:pass@127.0.0.1:3306/xiaoba',
      },
      now: new Date('2026-06-17T00:00:00.000Z'),
      retentionDays: 7,
      dryRun: true,
      mysqlModule,
    });
    assert.strictEqual(dry.deletedCount, 2);
    assert.strictEqual(dry.bytes, 42);
    assert.strictEqual(executions.length, 1);
    assert.match(executions[0].sql, /SELECT COUNT/);
    assert.deepStrictEqual(executions[0].params, ['2026-06-10 00:00:00.000']);

    executions.length = 0;
    const applied = await cleanMysqlTaskEvidence({
      env: {
        XIAOBA_EVIDENCE_BACKEND: 'mysql',
        XIAOBA_MYSQL_DSN: 'mysql://user:pass@127.0.0.1:3306/xiaoba',
      },
      now: new Date('2026-06-17T00:00:00.000Z'),
      retentionDays: 7,
      dryRun: false,
      mysqlModule,
    });

    assert.strictEqual(applied.deletedCount, 2);
    assert.strictEqual(executions.length, 2);
    assert.match(executions[1].sql, /DELETE FROM xiaoba_task_evidence_objects/);
    assert.deepStrictEqual(executions[1].params, ['2026-06-10 00:00:00.000']);
  });
});
