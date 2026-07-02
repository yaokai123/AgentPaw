import { describe, test } from 'node:test';
import * as assert from 'node:assert';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { buildRegressionFeedback } from '../scripts/swebench-regression-feedback.mjs';

describe('SWE-bench regression feedback', () => {
  test('extracts official failure evidence for one instance', () => {
    const root = mkdtempSync(path.join(tmpdir(), 'xiaoba-regression-feedback-'));
    try {
      const runDir = path.join(root, 'data', 'swebench', 'runs', 'source-run');
      const caseDir = path.join(runDir, 'logs', 'run_evaluation', 'source-run', 'django__django-11283');
      mkdirSync(caseDir, { recursive: true });
      writeFileSync(path.join(runDir, 'xiaoba.model.source-run.json'), `${JSON.stringify({
        submitted_instances: 1,
        resolved_ids: [],
        unresolved_ids: ['django__django-11283'],
        empty_patch_ids: [],
        error_ids: [],
      })}\n`);
      writeFileSync(path.join(caseDir, 'report.json'), `${JSON.stringify({
        'django__django-11283': {
          tests_status: {
            FAIL_TO_PASS: {
              success: [],
              failure: [
                'auth_tests.test_migrations.ProxyModelWithSameAppLabelTests.test_migrate_with_existing_target_permission',
              ],
            },
            PASS_TO_PASS: {
              success: ['auth_tests.test_migrations.OtherTest'],
              failure: [],
            },
          },
        },
      })}\n`);

      const feedback = buildRegressionFeedback({
        root,
        sourceRunId: 'source-run',
        instanceId: 'django__django-11283',
      });

      assert.match(feedback, /REGRESSION_SOURCE_RUN=source-run/);
      assert.match(feedback, /OUTCOME=unresolved/);
      assert.match(feedback, /FAIL_TO_PASS_FAILURE_COUNT=1/);
      assert.match(feedback, /test_migrate_with_existing_target_permission/);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test('marks official harness errors as infrastructure feedback', () => {
    const root = mkdtempSync(path.join(tmpdir(), 'xiaoba-regression-feedback-'));
    try {
      const runDir = path.join(root, 'data', 'swebench', 'runs', 'source-run');
      mkdirSync(runDir, { recursive: true });
      writeFileSync(path.join(runDir, 'xiaoba.model.source-run.json'), `${JSON.stringify({
        submitted_instances: 1,
        resolved_ids: [],
        unresolved_ids: [],
        empty_patch_ids: [],
        error_ids: ['django__django-11422'],
      })}\n`);

      const feedback = buildRegressionFeedback({
        root,
        sourceRunId: 'source-run',
        instanceId: 'django__django-11422',
      });

      assert.match(feedback, /OUTCOME=harness_error/);
      assert.match(feedback, /HARNESS_ERROR=yes/);
      assert.match(feedback, /ACTION=Treat this as infrastructure evidence/);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
