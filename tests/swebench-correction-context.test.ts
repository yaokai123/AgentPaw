import { describe, test } from 'node:test';
import * as assert from 'node:assert';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import {
  collectCorrectionSourceContext,
  correctionPlanNeedsReplanning,
  extractCorrectionSourcePaths,
} from '../scripts/swebench-correction-context.mjs';

describe('SWE-bench correction source context', () => {
  test('extracts owning source paths from a correction plan', () => {
    assert.deepStrictEqual(
      extractCorrectionSourcePaths(
        'OWNING_CODE: django/core/files/storage.py and tests/storage_tests/test_storage.py',
      ),
      ['django/core/files/storage.py'],
    );
  });

  test('normalizes Git a/ and b/ transport prefixes', () => {
    assert.deepStrictEqual(
      extractCorrectionSourcePaths(
        '--- a/django/utils/autoreload.py\n+++ b/django/utils/autoreload.py',
      ),
      ['django/utils/autoreload.py'],
    );
  });

  test('includes plan-target source even when it is absent from the current diff', async () => {
    const workspace = mkdtempSync(path.join(tmpdir(), 'xiaoba-correction-context-'));
    try {
      mkdirSync(path.join(workspace, 'django', 'core', 'files'), { recursive: true });
      mkdirSync(path.join(workspace, 'django', 'templatetags'), { recursive: true });
      writeFileSync(
        path.join(workspace, 'django', 'core', 'files', 'storage.py'),
        'class FileSystemStorage:\n    pass\n',
      );
      writeFileSync(
        path.join(workspace, 'django', 'templatetags', 'static.py'),
        'def static(path):\n    return path\n',
      );
      const result = await collectCorrectionSourceContext(workspace, {
        diff: 'diff --git a/django/templatetags/static.py b/django/templatetags/static.py\n',
        plan: 'OWNING_CODE: django/core/files/storage.py',
      });

      assert.deepStrictEqual(result.missing_target_paths, []);
      assert.ok(result.target_paths.includes('django/core/files/storage.py'));
      assert.match(result.context, /class FileSystemStorage/);
      assert.match(result.context, /def static/);
    } finally {
      rmSync(workspace, { recursive: true, force: true });
    }
  });

  test('reports a missing plan target instead of starting blind edit-first correction', async () => {
    const workspace = mkdtempSync(path.join(tmpdir(), 'xiaoba-correction-context-'));
    try {
      const result = await collectCorrectionSourceContext(workspace, {
        plan: 'EDIT: modify django/core/files/missing.py',
      });
      assert.deepStrictEqual(result.missing_target_paths, ['django/core/files/missing.py']);
    } finally {
      rmSync(workspace, { recursive: true, force: true });
    }
  });

  test('requires downstream-only plans to retarget a shared owning file', () => {
    const diff = 'diff --git a/django/templatetags/static.py b/django/templatetags/static.py\n';
    assert.strictEqual(
      correctionPlanNeedsReplanning(
        'EDIT django/templatetags/static.py',
        diff,
        'downstream_only_shared_contract',
      ),
      true,
    );
    assert.strictEqual(
      correctionPlanNeedsReplanning(
        'EDIT django/core/files/storage.py',
        diff,
        'downstream_only_shared_contract',
      ),
      false,
    );
  });

  test('requires migration skip plans to include visible warning behavior', () => {
    assert.strictEqual(
      correctionPlanNeedsReplanning(
        'Exclude duplicate rows and skip existing permissions.',
        '',
        'migration_conflict_silently_skipped',
      ),
      true,
    );
    assert.strictEqual(
      correctionPlanNeedsReplanning(
        'Exclude duplicate rows and print a warning to stdout.',
        '',
        'migration_conflict_silently_skipped',
      ),
      false,
    );
  });
});
