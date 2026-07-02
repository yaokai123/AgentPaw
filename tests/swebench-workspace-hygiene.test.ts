import { describe, test } from 'node:test';
import * as assert from 'node:assert';
import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { cleanSwebenchWorkspaceArtifacts } from '../scripts/swebench-workspace-hygiene.mjs';

describe('SWE-bench workspace hygiene', () => {
  test('removes untracked probes while preserving tracked source changes', () => {
    const workspace = mkdtempSync(path.join(tmpdir(), 'xiaoba-workspace-hygiene-'));
    try {
      execFileSync('git', ['init', '-q'], { cwd: workspace });
      writeFileSync(path.join(workspace, 'source.py'), 'before\n');
      execFileSync('git', ['add', 'source.py'], { cwd: workspace });
      execFileSync('git', ['-c', 'user.name=XiaoBa', '-c', 'user.email=xiaoba@example.com', 'commit', '-qm', 'base'], {
        cwd: workspace,
      });
      writeFileSync(path.join(workspace, 'source.py'), 'after\n');
      writeFileSync(path.join(workspace, 'test_agent_fix.py'), 'print("probe")\n');

      const result = cleanSwebenchWorkspaceArtifacts(workspace);

      assert.strictEqual(result.status, 'pass');
      assert.ok(result.removed.includes('test_agent_fix.py'));
      assert.strictEqual(existsSync(path.join(workspace, 'test_agent_fix.py')), false);
      assert.match(
        execFileSync('git', ['diff', '--', 'source.py'], { cwd: workspace, encoding: 'utf-8' }),
        /\+after/,
      );
    } finally {
      rmSync(workspace, { recursive: true, force: true });
    }
  });
});
