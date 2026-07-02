import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';

test('AgentSession replay writes a real session trace and scorecard', () => {
  const outDir = mkdtempSync(path.join(tmpdir(), 'xiaoba-agent-session-replay-'));
  const output = execFileSync(
    process.execPath,
    [path.join(process.cwd(), 'node_modules', 'tsx', 'dist', 'cli.mjs'), 'scripts/replay-agent-session.ts', '--out', outDir],
    {
      cwd: process.cwd(),
      encoding: 'utf-8',
      env: { ...process.env, FORCE_COLOR: '0' },
    },
  );

  assert.match(output, /replay_agent_session: status=pass/);
  assert.match(output, /cases=1/);

  const scorecard = JSON.parse(readFileSync(path.join(outDir, 'scorecard.json'), 'utf-8'));
  assert.equal(scorecard.decision, 'pass');
  assert.equal(scorecard.summary.total, 1);
  assert.equal(scorecard.summary.failed, 0);
  assert.equal(scorecard.cases[0].mode, 'agent_session');

  const tracePath = path.isAbsolute(scorecard.cases[0].trace)
    ? scorecard.cases[0].trace
    : path.join(process.cwd(), scorecard.cases[0].trace);
  const trace = readFileSync(tracePath, 'utf-8');
  assert.match(trace, /AgentSession replay completed/);

  const report = readFileSync(path.join(outDir, 'report.md'), 'utf-8');
  assert.match(report, /AgentSession Replay Report/);
  assert.match(report, /Workspace:/);
});
