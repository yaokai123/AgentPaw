import { describe, test } from 'node:test';
import * as assert from 'node:assert';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { deriveDjangoTestLabel } from '../scripts/swebench-derived-validation.mjs';

describe('SWE-bench derived validation', () => {
  test('uses the latest inspected Django test module as a repository test label', () => {
    const workspace = mkdtempSync(path.join(tmpdir(), 'xiaoba-derived-validation-'));
    try {
      mkdirSync(path.join(workspace, 'django'), { recursive: true });
      mkdirSync(path.join(workspace, 'tests', 'utils_tests'), { recursive: true });
      writeFileSync(path.join(workspace, 'tests', 'runtests.py'), '');
      const testFile = path.join(workspace, 'tests', 'utils_tests', 'test_autoreload.py');
      writeFileSync(testFile, '');

      assert.strictEqual(
        deriveDjangoTestLabel(workspace, [{
          toolCalls: [{
            name: 'read_file',
            input: { file_path: testFile },
            ok: true,
          }],
        }]),
        'utils_tests.test_autoreload',
      );
    } finally {
      rmSync(workspace, { recursive: true, force: true });
    }
  });

  test('falls back from inspected Django source to the nearest repository test label', () => {
    const workspace = mkdtempSync(path.join(tmpdir(), 'xiaoba-derived-source-validation-'));
    try {
      mkdirSync(path.join(workspace, 'django', 'utils'), { recursive: true });
      mkdirSync(path.join(workspace, 'tests', 'utils_tests'), { recursive: true });
      writeFileSync(path.join(workspace, 'tests', 'runtests.py'), '');
      const sourceFile = path.join(workspace, 'django', 'utils', 'autoreload.py');
      const testFile = path.join(workspace, 'tests', 'utils_tests', 'test_autoreload.py');
      writeFileSync(sourceFile, '');
      writeFileSync(testFile, '');

      assert.strictEqual(
        deriveDjangoTestLabel(workspace, [{
          toolCalls: [{
            name: 'read_file',
            input: { file_path: sourceFile },
            ok: true,
          }],
        }]),
        'utils_tests.test_autoreload',
      );
    } finally {
      rmSync(workspace, { recursive: true, force: true });
    }
  });

  test('prefers settings tests for inspected static prefix template tag source', () => {
    const workspace = mkdtempSync(path.join(tmpdir(), 'xiaoba-derived-static-prefix-'));
    try {
      mkdirSync(path.join(workspace, 'django', 'templatetags'), { recursive: true });
      mkdirSync(path.join(workspace, 'tests', 'settings_tests'), { recursive: true });
      writeFileSync(path.join(workspace, 'tests', 'runtests.py'), '');
      const sourceFile = path.join(workspace, 'django', 'templatetags', 'static.py');
      const testFile = path.join(workspace, 'tests', 'settings_tests', 'tests.py');
      writeFileSync(sourceFile, '');
      writeFileSync(testFile, '');

      assert.strictEqual(
        deriveDjangoTestLabel(workspace, [{
          toolCalls: [{
            name: 'read_file',
            input: { file_path: sourceFile },
            ok: true,
          }],
        }]),
        'settings_tests.tests',
      );
    } finally {
      rmSync(workspace, { recursive: true, force: true });
    }
  });
});
