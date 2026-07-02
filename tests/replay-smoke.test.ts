import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

test('replay smoke writes traces, report, and scorecard', () => {
  const outDir = mkdtempSync(path.join(tmpdir(), 'xiaoba-replay-smoke-'));
  const output = execFileSync(
    process.execPath,
    ['scripts/replay-smoke.mjs', '--out', outDir],
    {
      cwd: process.cwd(),
      encoding: 'utf-8',
      env: { ...process.env, FORCE_COLOR: '0' },
    },
  );

  assert.match(output, /replay_smoke: status=pass/);
  assert.match(output, /cases=3/);

  const scorecard = JSON.parse(readFileSync(path.join(outDir, 'scorecard.json'), 'utf-8'));
  assert.equal(scorecard.decision, 'pass');
  assert.equal(scorecard.summary.total, 3);
  assert.equal(scorecard.summary.failed, 0);

  const manifest = JSON.parse(readFileSync(path.join(outDir, 'manifest.json'), 'utf-8'));
  assert.equal(manifest.status, 'pass');
  assert.equal(manifest.cases.length, 3);

  for (const testCase of manifest.cases) {
    const tracePath = path.isAbsolute(testCase.trace) ? testCase.trace : path.join(process.cwd(), testCase.trace);
    const traceLines = readFileSync(tracePath, 'utf-8').trim().split(/\r?\n/);
    assert.ok(traceLines.length > 0);
    for (const line of traceLines) {
      const event = JSON.parse(line);
      assert.equal(event.case_id, testCase.id);
    }
  }

  const report = readFileSync(path.join(outDir, 'report.md'), 'utf-8');
  assert.match(report, /Replay Smoke Report/);
  assert.match(report, /Status: pass/);
});
