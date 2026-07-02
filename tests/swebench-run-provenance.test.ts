import { describe, test } from 'node:test';
import * as assert from 'node:assert';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import {
  assertSwebenchRunFingerprint,
  captureSwebenchRunFingerprint,
} from '../scripts/swebench-run-provenance.mjs';

describe('SWE-bench run provenance', () => {
  test('detects runtime input changes during a generation run', () => {
    const root = mkdtempSync(path.join(tmpdir(), 'xiaoba-swebench-provenance-'));
    try {
      writeFileSync(path.join(root, 'runtime.txt'), 'version one\n');
      const expected = captureSwebenchRunFingerprint(root, ['runtime.txt']);

      assert.doesNotThrow(() =>
        assertSwebenchRunFingerprint(root, expected, ['runtime.txt'])
      );

      writeFileSync(path.join(root, 'runtime.txt'), 'version two\n');
      assert.throws(
        () => assertSwebenchRunFingerprint(root, expected, ['runtime.txt']),
        /swebench_runtime_changed_during_run: runtime\.txt/,
      );
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
