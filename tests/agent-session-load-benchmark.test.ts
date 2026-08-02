import { describe, test } from 'node:test';
import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

describe('AgentSession end-to-end load benchmark', () => {
  test('runs AgentSession through Provider Stub, ToolManager, and EvidenceStore', () => {
    const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'xiaoba-agent-load-'));
    const tsxCli = require.resolve('tsx/cli');
    try {
      const output = execFileSync(process.execPath, [
        tsxCli,
        'scripts/agent-session-load-benchmark.ts',
        '--concurrency', '1,2',
        '--tasks-per-level', '2',
        '--repeats', '1',
        '--provider-delay-ms', '1',
        '--tool-delay-ms', '1',
        '--payload-chars', '512',
        '--max-ms-per-level', '30000',
        '--out', outDir,
        '--required',
      ], {
        cwd: process.cwd(),
        encoding: 'utf8',
        timeout: 60000,
        env: {
          ...process.env,
          XIAOBA_STATE_BACKEND: 'filesystem',
          XIAOBA_SESSION_BACKEND: 'filesystem',
          XIAOBA_TASK_BACKEND: 'filesystem',
        },
      });

      assert.match(output, /agent_session_load: status=pass/);
      const reportPath = collectFiles(outDir).find(file => file.endsWith('report.json'));
      assert.ok(reportPath);
      const report = JSON.parse(fs.readFileSync(reportPath, 'utf8'));
      assert.equal(report.status, 'pass');
      assert.deepEqual(report.levels.map((level: any) => level.concurrency), [1, 2]);
      for (const level of report.levels) {
        assert.equal(level.totalTasks, 2);
        assert.equal(level.completedTasks, 2);
        assert.equal(level.errorCount, 0);
        assert.equal(level.duplicateToolExecutions, 0);
        assert.equal(level.evidenceCompletenessPercent, 100);
        assert.equal(level.providerCalls, 4);
      }
    } finally {
      fs.rmSync(outDir, { recursive: true, force: true });
    }
  });
});

function collectFiles(root: string): string[] {
  if (!fs.existsSync(root)) return [];
  const files: string[] = [];
  for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
    const target = path.join(root, entry.name);
    if (entry.isDirectory()) files.push(...collectFiles(target));
    else files.push(target);
  }
  return files;
}
