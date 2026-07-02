import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

describe('P4 stability soak runner', () => {
  test('runs a synthetic multi-tenant stability lane and writes reports', () => {
    const outDir = mkdtempSync(path.join(os.tmpdir(), 'xiaoba-p4-soak-'));
    const tsxCli = require.resolve('tsx/cli');
    const output = execFileSync(process.execPath, [
      tsxCli,
      'scripts/p4-stability-soak.ts',
      '--turns',
      '8',
      '--tenants',
      '2',
      '--concurrency',
      '2',
      '--required',
      '--out',
      outDir,
    ], {
      cwd: process.cwd(),
      encoding: 'utf-8',
      env: {
        ...process.env,
        XIAOBA_COST_BACKEND: 'jsonl',
      },
    });

    assert.match(output, /p4_stability_soak: status=pass/);
    const reportMatch = output.match(/report=([^\s]+)/);
    assert.ok(reportMatch);
    const reportPath = path.resolve(process.cwd(), reportMatch[1]);
    assert.equal(existsSync(reportPath), true);
    assert.equal(existsSync(reportPath.replace(/\.json$/, '.md')), true);

    const report = JSON.parse(readFileSync(reportPath, 'utf-8'));
    assert.equal(report.status, 'pass');
    assert.equal(report.metrics.turns, 8);
    assert.equal(report.metrics.providerUsageCount, 8);
    assert.equal(report.metrics.evidenceReferenceCount, 8);
    assert.ok(report.metrics.budgetDecisionCount > 0);
    assert.equal(report.metrics.alertOkCount, report.metrics.alertAttemptCount);
    assert.equal(report.metrics.alertPayloadCount, report.metrics.alertAttemptCount);
    assert.ok(report.metrics.eventsTotal >= 16);
  });
});
