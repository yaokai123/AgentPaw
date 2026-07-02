import { describe, test } from 'node:test';
import * as assert from 'node:assert';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import {
  analyzeCandidate,
  assessValidationCall,
  findPatchInvariantViolations,
  isTestPath,
  isValidationCommand,
  splitPatch,
} from '../scripts/swebench-candidate.mjs';

const mixedPatch = [
  'diff --git a/src/demo.py b/src/demo.py\n',
  '--- a/src/demo.py\n',
  '+++ b/src/demo.py\n',
  '@@ -1 +1 @@\n',
  '-old\n',
  '+new\n',
  'diff --git a/tests/test_demo.py b/tests/test_demo.py\n',
  '--- a/tests/test_demo.py\n',
  '+++ b/tests/test_demo.py\n',
  '@@ -1 +1 @@\n',
  '-old test\n',
  '+new test\n',
].join('');

describe('SWE-bench candidate analysis', () => {
  test('exports source changes while retaining test files as evidence', () => {
    const analysis = analyzeCandidate(mixedPatch, [
      { name: 'review', completed: true, changedPatch: false, reviewDecision: 'ACCEPT', toolCalls: [] },
    ]);

    assert.deepStrictEqual(analysis.source_files, ['src/demo.py']);
    assert.deepStrictEqual(analysis.test_files, ['tests/test_demo.py']);
    assert.match(analysis.source_patch, /src\/demo\.py/);
    assert.doesNotMatch(analysis.source_patch, /tests\/test_demo\.py/);
    assert.strictEqual(analysis.submission_gate.status, 'pass');
  });

  test('blocks test-only patches and missing review evidence', () => {
    const testOnly = splitPatch(mixedPatch)[1].content;
    const analysis = analyzeCandidate(testOnly, []);

    assert.strictEqual(analysis.submission_gate.status, 'blocked');
    assert.deepStrictEqual(
      analysis.submission_gate.blocking_reasons,
      ['empty_source_patch', 'review_not_completed'],
    );
  });

  test('recognizes common test path conventions', () => {
    assert.strictEqual(isTestPath('tests/test_demo.py'), true);
    assert.strictEqual(isTestPath('src/demo.test.ts'), true);
    assert.strictEqual(isTestPath('src/demo.ts'), false);
  });

  test('records structured validation commands', () => {
    const analysis = analyzeCandidate(mixedPatch, [
      {
        name: 'review',
        completed: true,
        changedPatch: true,
        reviewDecision: 'ACCEPT',
        toolCalls: [{
          name: 'execute_shell',
          input: { command: 'pytest -q tests/test_demo.py' },
          ok: true,
          status: 'success',
        }],
      },
    ]);

    assert.strictEqual(analysis.validation.attempted, true);
    assert.strictEqual(analysis.validation.passed, true);
    assert.strictEqual(analysis.validation.commands[0].command, 'pytest -q tests/test_demo.py');
  });

  test('does not count repository inspection as validation', () => {
    assert.strictEqual(isValidationCommand({ command: 'git diff' }), false);
    assert.strictEqual(isValidationCommand({ command: 'rg TODO src' }), false);
    assert.strictEqual(isValidationCommand({ command: 'python test_fix.py' }), true);
    assert.strictEqual(isValidationCommand({ command: 'python -m pytest tests/test_demo.py' }), true);
    assert.strictEqual(isValidationCommand({ command: 'python -c "print(open(\'src/demo.py\').read())"' }), false);
    assert.strictEqual(isValidationCommand({ command: 'python reproduce.py' }), false);
  });

  test('does not report successful baseline reproduction as passed validation for an empty patch', () => {
    const analysis = analyzeCandidate('', [
      {
        name: 'primary',
        completed: true,
        changedPatch: false,
        reviewDecision: null,
        toolCalls: [{
          name: 'execute_shell',
          input: { command: 'python -c "print(\'bug reproduced\')"' },
          ok: true,
          status: 'success',
        }],
      },
    ]);

    assert.strictEqual(analysis.validation.attempted, false);
    assert.strictEqual(analysis.validation.passed, false);
    assert.strictEqual(analysis.validation.baseline_only, false);
  });

  test('does not treat an exit-zero script that prints FAIL as passing validation', () => {
    const analysis = analyzeCandidate(mixedPatch, [{
      name: 'review',
      completed: true,
      changedPatch: false,
      reviewDecision: 'ACCEPT',
      toolCalls: [{
        name: 'execute_shell',
        input: { command: 'python test_fix.py' },
        ok: true,
        status: 'success',
        resultPreview: 'Test 1: FAIL expected path was missing',
      }],
    }]);

    assert.strictEqual(analysis.validation.attempted, true);
    assert.strictEqual(analysis.validation.passed, false);
    assert.ok(analysis.submission_gate.blocking_reasons.includes('all_post_patch_validations_failed'));
  });

  test('blocks validation pipelines and redirected test output', () => {
    for (const command of [
      'python tests/runtests.py staticfiles_tests | findstr OK',
      'python tests/runtests.py staticfiles_tests > result.txt',
    ]) {
      const analysis = analyzeCandidate(mixedPatch, [{
        name: 'review',
        completed: true,
        changedPatch: false,
        reviewDecision: 'ACCEPT',
        toolCalls: [{
          name: 'execute_shell',
          input: { command },
          ok: true,
          status: 'success',
          resultPreview: 'OK',
        }],
      }]);

      assert.strictEqual(analysis.validation.passed, false);
      assert.ok(analysis.submission_gate.blocking_reasons.includes('masked_validation_command'));
    }
  });

  test('does not treat quoted Python comparisons as masked validation output', () => {
    const assessment = assessValidationCall({
      name: 'execute_shell',
      input: {
        command: 'python tests/runtests.py utils_tests.test_autoreload --tag "len(result) > 0"',
      },
      ok: true,
      status: 'success',
      resultPreview: 'OK',
    }, { workspace: process.cwd() });

    assert.notStrictEqual(assessment.kind, 'masked_validation');
  });

  test('does not classify an inspection pipeline as masked validation', () => {
    const analysis = analyzeCandidate(mixedPatch, [{
      name: 'review',
      completed: true,
      changedPatch: false,
      reviewDecision: 'ACCEPT',
      toolCalls: [{
        name: 'execute_shell',
        input: {
          command: 'powershell -Command "Get-Content src/demo.py | Select-Object -First 20"',
        },
        ok: true,
        status: 'success',
        resultPreview: 'source preview',
      }],
    }]);

    assert.strictEqual(analysis.validation.attempted, false);
    assert.ok(!analysis.submission_gate.blocking_reasons.includes('masked_validation_command'));
  });

  test('blocks editable package installation inside validation commands', () => {
    const analysis = analyzeCandidate(mixedPatch, [{
      name: 'review',
      completed: true,
      changedPatch: false,
      reviewDecision: 'ACCEPT',
      toolCalls: [{
        name: 'execute_shell',
        input: { command: 'python -m pip install -e . && python tests/runtests.py auth_tests' },
        ok: true,
        status: 'success',
        resultPreview: 'Ran 8 tests OK',
      }],
    }]);

    assert.strictEqual(analysis.validation.passed, false);
    assert.ok(
      analysis.submission_gate.blocking_reasons.includes('swebench_environment_mutation'),
    );
  });

  test('treats an untracked agent-authored test script as an untrusted probe', () => {
    const workspace = mkdtempSync(path.join(tmpdir(), 'xiaoba-swebench-candidate-'));
    try {
      execFileSync('git', ['init', '-q'], { cwd: workspace });
      mkdirSync(path.join(workspace, 'tests'), { recursive: true });
      writeFileSync(path.join(workspace, 'tests', 'test_tracked.py'), 'print("OK")\n');
      execFileSync('git', ['add', 'tests/test_tracked.py'], { cwd: workspace });
      writeFileSync(path.join(workspace, 'tests', 'test_agent_fix.py'), 'print("OK")\n');

      const analysis = analyzeCandidate(mixedPatch, [{
        name: 'review',
        completed: true,
        changedPatch: false,
        reviewDecision: 'ACCEPT',
        toolCalls: [{
          name: 'execute_shell',
          input: { command: 'python tests/test_agent_fix.py' },
          ok: true,
          status: 'success',
          resultPreview: 'OK',
        }],
      }], { workspace });

      assert.strictEqual(analysis.validation.passed, false);
      assert.strictEqual(analysis.validation.supporting_probes.length, 1);
      assert.strictEqual(analysis.validation.supporting_probes[0].kind, 'agent_test');
      assert.strictEqual(analysis.submission_gate.status, 'pass');
      assert.strictEqual(
        isValidationCommand(
          { command: 'python tests/test_tracked.py' },
          { workspace },
        ),
        true,
      );
    } finally {
      rmSync(workspace, { recursive: true, force: true });
    }
  });

  test('requires the Django repository runner instead of generic pytest', () => {
    const workspace = mkdtempSync(path.join(tmpdir(), 'xiaoba-django-runner-'));
    try {
      execFileSync('git', ['init', '-q'], { cwd: workspace });
      mkdirSync(path.join(workspace, 'django'), { recursive: true });
      mkdirSync(path.join(workspace, 'tests'), { recursive: true });
      writeFileSync(path.join(workspace, 'tests', 'runtests.py'), 'print("OK")\n');
      execFileSync('git', ['add', 'tests/runtests.py'], { cwd: workspace });

      const analysis = analyzeCandidate(mixedPatch, [{
        name: 'review',
        completed: true,
        changedPatch: false,
        reviewDecision: 'ACCEPT',
        toolCalls: [{
          name: 'execute_shell',
          input: { command: 'python -m pytest tests/test_demo.py -q' },
          ok: true,
          status: 'success',
          resultPreview: '1 passed',
        }],
      }], { workspace });

      assert.strictEqual(analysis.validation.passed, false);
      assert.ok(
        analysis.submission_gate.blocking_reasons.includes('django_repository_runner_required'),
      );
      assert.strictEqual(
        isValidationCommand(
          { command: 'python tests/runtests.py auth_tests' },
          { workspace },
        ),
        true,
      );
    } finally {
      rmSync(workspace, { recursive: true, force: true });
    }
  });

  test('allows a later Django repository runner to clear an earlier generic pytest attempt', () => {
    const workspace = mkdtempSync(path.join(tmpdir(), 'xiaoba-django-runner-'));
    try {
      execFileSync('git', ['init', '-q'], { cwd: workspace });
      mkdirSync(path.join(workspace, 'django'), { recursive: true });
      mkdirSync(path.join(workspace, 'tests'), { recursive: true });
      writeFileSync(path.join(workspace, 'tests', 'runtests.py'), 'print("OK")\n');
      execFileSync('git', ['add', 'tests/runtests.py'], { cwd: workspace });

      const analysis = analyzeCandidate(mixedPatch, [{
        name: 'review',
        completed: true,
        changedPatch: false,
        reviewDecision: 'ACCEPT',
        toolCalls: [
          {
            name: 'execute_shell',
            input: { command: 'python -m pytest tests/test_demo.py -q' },
            ok: true,
            status: 'success',
            resultPreview: '1 passed',
          },
          {
            name: 'execute_shell',
            input: { command: 'python tests/runtests.py utils_tests.test_autoreload --verbosity=1' },
            ok: true,
            status: 'success',
            resultPreview: 'Ran 67 tests in 5.4s OK',
          },
        ],
      }], { workspace });

      assert.ok(!analysis.submission_gate.blocking_reasons.includes('django_repository_runner_required'));
      assert.strictEqual(analysis.validation.passed, true);
    } finally {
      rmSync(workspace, { recursive: true, force: true });
    }
  });

  test('blocks trusted validation that imports from another SWE-bench workspace', () => {
    const workspace = mkdtempSync(path.join(tmpdir(), 'django__django-11564-'));
    try {
      execFileSync('git', ['init', '-q'], { cwd: workspace });
      mkdirSync(path.join(workspace, 'tests'), { recursive: true });
      writeFileSync(path.join(workspace, 'tests', 'runtests.py'), 'print("OK")\n');
      execFileSync('git', ['add', 'tests/runtests.py'], { cwd: workspace });
      const analysis = analyzeCandidate(mixedPatch, [{
        name: 'review',
        completed: true,
        changedPatch: false,
        reviewDecision: 'ACCEPT',
        toolCalls: [{
          name: 'execute_shell',
          input: { command: 'python tests/runtests.py staticfiles_tests' },
          ok: true,
          status: 'success',
          resultPreview: "Testing against Django installed in 'D:\\XiaoBa-CLI-main\\data\\swebench\\workspaces\\django__django-11283\\django'",
        }],
      }], { workspace });

      assert.strictEqual(analysis.validation.passed, false);
      assert.ok(
        analysis.submission_gate.blocking_reasons.includes('cross_workspace_validation_import'),
      );
    } finally {
      rmSync(workspace, { recursive: true, force: true });
    }
  });

  test('blocks an unresolved post-patch import failure even when a reviewer accepts', () => {
    const analysis = analyzeCandidate(mixedPatch, [{
      name: 'review',
      completed: true,
      changedPatch: false,
      reviewDecision: 'ACCEPT',
      toolCalls: [{
        name: 'execute_shell',
        input: { command: 'python reproduce.py' },
        ok: false,
        status: 'failure',
        errorCode: 'COMMAND_FAILED',
        resultPreview: 'Traceback (most recent call last): ImportError: cannot import name get_script_prefix',
      }],
    }]);

    assert.ok(
      analysis.submission_gate.blocking_reasons.includes(
        'explicit_post_patch_import_or_collection_failure',
      ),
    );
  });

  test('a later trusted passing test clears an earlier import probe failure', () => {
    const analysis = analyzeCandidate(mixedPatch, [{
      name: 'review',
      completed: true,
      changedPatch: false,
      reviewDecision: 'ACCEPT',
      toolCalls: [
        {
          name: 'execute_shell',
          input: { command: 'python reproduce.py' },
          ok: false,
          resultPreview: 'ImportError: cannot import name old_location',
        },
        {
          name: 'execute_shell',
          input: { command: 'python tests/runtests.py staticfiles_tests' },
          ok: true,
          resultPreview: 'Ran 12 tests OK',
        },
      ],
    }]);

    assert.strictEqual(analysis.validation.passed, true);
    assert.strictEqual(analysis.submission_gate.status, 'pass');
  });

  test('blocks a candidate that the independent reviewer marks for revision', () => {
    const analysis = analyzeCandidate(mixedPatch, [
      {
        name: 'review',
        completed: true,
        changedPatch: false,
        reviewDecision: 'REVISE',
        toolCalls: [],
      },
    ]);

    assert.strictEqual(analysis.submission_gate.status, 'blocked');
    assert.deepStrictEqual(analysis.submission_gate.blocking_reasons, ['review_rejected_candidate']);
  });

  test('recomputes a deterministic-gate revision from current invariants', () => {
    const analysis = analyzeCandidate(mixedPatch, [{
      name: 'review',
      completed: true,
      changedPatch: false,
      reviewDecision: 'REVISE',
      decisionSource: 'deterministic_candidate_gate',
      toolCalls: [],
    }]);

    assert.strictEqual(analysis.submission_gate.status, 'pass');
  });

  test('uses the final independent review after a bounded correction', () => {
    const analysis = analyzeCandidate(mixedPatch, [
      {
        name: 'review',
        completed: true,
        changedPatch: false,
        reviewDecision: 'REVISE',
        toolCalls: [],
      },
      {
        name: 'correction',
        completed: true,
        changedPatch: true,
        reviewDecision: null,
        toolCalls: [],
      },
      {
        name: 'review-final',
        completed: true,
        changedPatch: false,
        reviewDecision: 'ACCEPT',
        toolCalls: [],
      },
    ]);

    assert.strictEqual(analysis.submission_gate.status, 'pass');
    assert.deepStrictEqual(analysis.submission_gate.blocking_reasons, []);
  });

  test('blocks deconstruction changes that silently drop callable values', () => {
    const patch = [
      'diff --git a/src/field.py b/src/field.py\n',
      '--- a/src/field.py\n',
      '+++ b/src/field.py\n',
      '@@ -1,4 +1,4 @@\n',
      ' def deconstruct(self):\n',
      "-    if self.path != '':\n",
      "+    if self.path != '' and not callable(self.path):\n",
      "         kwargs['path'] = self.path\n",
    ].join('');

    assert.deepStrictEqual(findPatchInvariantViolations(patch), ['deconstruction_drops_callable']);
    const analysis = analyzeCandidate(patch, [
      { name: 'review', completed: true, changedPatch: false, reviewDecision: 'ACCEPT', toolCalls: [] },
    ]);
    assert.deepStrictEqual(analysis.submission_gate.blocking_reasons, ['deconstruction_drops_callable']);
  });

  test('blocks removing a defensive optional attribute guard', () => {
    const patch = [
      'diff --git a/src/runtime.py b/src/runtime.py\n',
      '--- a/src/runtime.py\n',
      '+++ b/src/runtime.py\n',
      '@@ -1 +1 @@\n',
      "-if getattr(module, '__spec__', None) is None:\n",
      "+if module.__spec__ is None:\n",
    ].join('');

    assert.deepStrictEqual(
      findPatchInvariantViolations(patch),
      ['optional_attribute_guard_removed'],
    );
  });

  test('allows a guarded optional attribute with a different safe fallback attribute', () => {
    const patch = [
      'diff --git a/django/utils/autoreload.py b/django/utils/autoreload.py\n',
      '--- a/django/utils/autoreload.py\n',
      '+++ b/django/utils/autoreload.py\n',
      '@@ -1,3 +1,7 @@\n',
      "-if not isinstance(module, ModuleType) or getattr(module, '__spec__', None) is None:\n",
      '+if not isinstance(module, ModuleType):\n',
      '+    continue\n',
      "+spec = getattr(module, '__spec__', None)\n",
      '+if spec is None:\n',
      "+    if getattr(module, '__file__', None):\n",
      '+        sys_file_paths.append(module.__file__)\n',
      '     continue\n',
    ].join('');

    assert.deepStrictEqual(findPatchInvariantViolations(patch), []);
  });

  test('detects direct optional attribute access retained in unchanged hunk context', () => {
    const patch = [
      'diff --git a/django/utils/autoreload.py b/django/utils/autoreload.py\n',
      '--- a/django/utils/autoreload.py\n',
      '+++ b/django/utils/autoreload.py\n',
      '@@ -1,3 +1,4 @@\n',
      "-if not isinstance(module, ModuleType) or getattr(module, '__spec__', None) is None:\n",
      '+if not isinstance(module, ModuleType):\n',
      '     continue\n',
      ' spec = module.__spec__\n',
    ].join('');

    assert.deepStrictEqual(
      findPatchInvariantViolations(patch),
      ['optional_attribute_guard_removed'],
    );
  });

  test('requires passing validation when the submission lane opts in', () => {
    const analysis = analyzeCandidate(mixedPatch, [{
      name: 'review',
      completed: true,
      changedPatch: false,
      reviewDecision: 'ACCEPT',
      toolCalls: [],
    }], { requirePassingValidation: true });

    assert.strictEqual(analysis.submission_gate.status, 'blocked');
    assert.ok(
      analysis.submission_gate.blocking_reasons.includes(
        'no_passing_post_patch_test',
      ),
    );
  });

  test('requires a passing focused test for destructive migration changes', () => {
    const patch = [
      'diff --git a/app/migrations/0002_move_rows.py b/app/migrations/0002_move_rows.py\n',
      '--- a/app/migrations/0002_move_rows.py\n',
      '+++ b/app/migrations/0002_move_rows.py\n',
      '@@ -1 +1 @@\n',
      '-rows.update(active=False)\n',
      '+rows.delete()\n',
    ].join('');

    assert.deepStrictEqual(
      findPatchInvariantViolations(patch, { passEvidence: [] }),
      ['destructive_migration_without_passing_test'],
    );
    assert.deepStrictEqual(
      findPatchInvariantViolations(patch, {
        passEvidence: [{
          toolCalls: [{
            name: 'execute_shell',
            input: { command: 'python -m pytest tests/test_migrations.py' },
            ok: true,
          }],
        }],
      }),
      [],
    );
  });

  test('requires an existing-target scenario for migration conflict fixes', () => {
    const patch = [
      'diff --git a/app/migrations/0002_move_rows.py b/app/migrations/0002_move_rows.py\n',
      '--- a/app/migrations/0002_move_rows.py\n',
      '+++ b/app/migrations/0002_move_rows.py\n',
      '@@ -1 +1 @@\n',
      '-create_permission()\n',
      '+migrate_permission()\n',
    ].join('');
    const problem = 'Migration raises IntegrityError when the target permission already exists.';

    assert.deepStrictEqual(
      findPatchInvariantViolations(patch, {
        problem,
        passEvidence: [{
          toolCalls: [{
            name: 'execute_shell',
            input: { command: 'python tests/runtests.py auth_tests.test_migrations' },
            ok: true,
            resultPreview: 'Ran 8 tests OK',
          }],
        }],
      }),
      ['migration_conflict_scenario_not_validated'],
    );
    assert.deepStrictEqual(
      findPatchInvariantViolations(patch, {
        problem,
        passEvidence: [{
          toolCalls: [{
            name: 'execute_shell',
            input: {
              command: 'python tests/runtests.py auth_tests.test_migrations.MigratePermissionsTests.test_migrate_with_existing_target_permission',
            },
            ok: true,
            resultPreview: 'test_migrate_with_existing_target_permission ... ok',
          }],
        }],
      }),
      [],
    );
  });

  test('rejects silently skipped migration conflicts without operator-visible warning', () => {
    const patch = [
      'diff --git a/app/migrations/0002_move_rows.py b/app/migrations/0002_move_rows.py\n',
      '--- a/app/migrations/0002_move_rows.py\n',
      '+++ b/app/migrations/0002_move_rows.py\n',
      '@@ -1 +1,3 @@\n',
      '-rows.update(content_type=target)\n',
      '+rows.exclude(\n',
      "+    codename__in=target_rows.values('codename'),\n",
      '+).update(content_type=target)\n',
    ].join('');
    const evidence = [{
      toolCalls: [{
        name: 'execute_shell',
        input: { command: 'python tests/runtests.py test_existing_target_permission' },
        ok: true,
        resultPreview: 'test_existing_target_permission ... ok',
      }],
    }];

    assert.deepStrictEqual(
      findPatchInvariantViolations(patch, {
        problem: 'Migration fails with duplicate key because permission already exists.',
        passEvidence: evidence,
      }),
      ['migration_conflict_silently_skipped'],
    );

    const warnedPatch = patch.replace(
      '+rows.exclude(\n',
      "+print('A problem arose migrating permissions')\n+rows.exclude(\n",
    );
    assert.deepStrictEqual(
      findPatchInvariantViolations(warnedPatch, {
        problem: 'Migration fails with duplicate key because permission already exists.',
        passEvidence: evidence,
      }),
      [],
    );
  });

  test('rejects deleting permissions for migration conflict fixes', () => {
    const patch = [
      'diff --git a/django/contrib/auth/migrations/0011_update_proxy_permissions.py b/django/contrib/auth/migrations/0011_update_proxy_permissions.py\n',
      '--- a/django/contrib/auth/migrations/0011_update_proxy_permissions.py\n',
      '+++ b/django/contrib/auth/migrations/0011_update_proxy_permissions.py\n',
      '@@ -1 +1,2 @@\n',
      '-Permission.objects.filter(content_type=old_content_type).update(content_type=target_content_type)\n',
      "+Permission.objects.filter(content_type=old_content_type, codename__in=codenames).delete()\n",
      '+Permission.objects.filter(content_type=old_content_type).update(content_type=target_content_type)\n',
    ].join('');

    assert.ok(
      findPatchInvariantViolations(patch, {
        problem: 'Migration fails when duplicate permission target already exists for a proxy model.',
      }).includes('migration_conflict_deletes_permissions'),
    );
  });

  test('rejects whole-model permission skips for migration conflict fixes', () => {
    const patch = [
      'diff --git a/django/contrib/auth/migrations/0011_update_proxy_permissions.py b/django/contrib/auth/migrations/0011_update_proxy_permissions.py\n',
      '--- a/django/contrib/auth/migrations/0011_update_proxy_permissions.py\n',
      '+++ b/django/contrib/auth/migrations/0011_update_proxy_permissions.py\n',
      '@@ -24,6 +24,18 @@ def update_proxy_model_permissions(apps, schema_editor, reverse=False):\n',
      '-        Permission.objects.filter(\n',
      '-            permissions_query,\n',
      '-            content_type=old_content_type,\n',
      '-        ).update(content_type=new_content_type)\n',
      '+        if Permission.objects.filter(\n',
      '+            permissions_query,\n',
      '+            content_type=new_content_type,\n',
      '+        ).exists():\n',
      '+            print(\n',
      '+                "WARNING: Permissions for proxy model already exist. "\n',
      '+                "Skipping permission update for this model."\n',
      '+            )\n',
      '+        else:\n',
      '+            Permission.objects.filter(\n',
      '+                permissions_query,\n',
      '+                content_type=old_content_type,\n',
      '+            ).update(content_type=new_content_type)\n',
    ].join('');

    assert.ok(
      findPatchInvariantViolations(patch, {
        problem: 'Migration fails when duplicate permission target already exists for a proxy model.',
        passEvidence: [{
          toolCalls: [{
            name: 'execute_shell',
            input: {
              command: 'python tests/runtests.py auth_tests.test_migrations.ProxyModelWithSameAppLabelTests.test_migrate_with_existing_target_permission',
            },
            ok: true,
            resultPreview: 'test_migrate_with_existing_target_permission ... ok',
          }],
        }],
      }).includes('migration_conflict_skips_entire_permission_set'),
    );
  });

  test('rejects circular top-level django.urls import in storage SCRIPT_NAME fixes', () => {
    const patch = [
      'diff --git a/django/core/files/storage.py b/django/core/files/storage.py\n',
      '--- a/django/core/files/storage.py\n',
      '+++ b/django/core/files/storage.py\n',
      '@@ -1,2 +1,3 @@\n',
      ' import os\n',
      '+from django.urls import get_script_prefix\n',
      ' from django.utils._os import safe_join\n',
    ].join('');

    assert.ok(
      findPatchInvariantViolations(patch, {
        problem: 'STATIC_URL and MEDIA_URL should honor SCRIPT_NAME for FileSystemStorage.',
      }).includes('storage_top_level_django_urls_import'),
    );
  });

  test('rejects broad unrelated storage rewrites for SCRIPT_NAME fixes', () => {
    const patch = [
      'diff --git a/django/core/files/storage.py b/django/core/files/storage.py\n',
      '--- a/django/core/files/storage.py\n',
      '+++ b/django/core/files/storage.py\n',
      '@@ -1,5 +1,4 @@\n',
      '-    def _datetime_from_timestamp(self, ts):\n',
      '-        return datetime.fromtimestamp(ts, tz=timezone.utc if settings.USE_TZ else None)\n',
      '+    def unrelated_helper(self):\n',
      '+        return None\n',
      '     def url(self, name):\n',
      '         return filepath_to_uri(name)\n',
    ].join('');

    assert.ok(
      findPatchInvariantViolations(patch, {
        problem: 'STATIC_URL and MEDIA_URL should honor SCRIPT_NAME for FileSystemStorage.',
      }).includes('storage_script_name_broad_unrelated_rewrite'),
    );
  });

  test('requires SCRIPT_NAME static/media fixes to cover prefix access owner', () => {
    const storageOnlyPatch = [
      'diff --git a/django/core/files/storage.py b/django/core/files/storage.py\n',
      '--- a/django/core/files/storage.py\n',
      '+++ b/django/core/files/storage.py\n',
      '@@ -1 +1,2 @@\n',
      '+        from django.urls.base import get_script_prefix\n',
      '+        return get_script_prefix() + urljoin(self.base_url, url)\n',
    ].join('');
    const problem = 'Add support for SCRIPT_NAME in STATIC_URL and MEDIA_URL.';

    assert.ok(
      findPatchInvariantViolations(storageOnlyPatch, { problem })
        .includes('script_name_prefix_access_not_covered'),
    );

    const prefixOwnerPatch = [
      storageOnlyPatch,
      'diff --git a/django/templatetags/static.py b/django/templatetags/static.py\n',
      '--- a/django/templatetags/static.py\n',
      '+++ b/django/templatetags/static.py\n',
      '@@ -1 +1,2 @@\n',
      '+from django.urls import get_script_prefix\n',
      '+prefix = get_script_prefix() + prefix\n',
    ].join('');

    assert.ok(
      !findPatchInvariantViolations(prefixOwnerPatch, { problem })
        .includes('script_name_prefix_access_not_covered'),
    );
  });

  test('blocks downstream-only implementation of a shared public contract', () => {
    const patch = [
      'diff --git a/framework/templatetags/static.py b/framework/templatetags/static.py\n',
      '--- a/framework/templatetags/static.py\n',
      '+++ b/framework/templatetags/static.py\n',
      '@@ -1 +1 @@\n',
      '-return url\n',
      '+return request.META["SCRIPT_NAME"] + url\n',
    ].join('');

    assert.deepStrictEqual(
      findPatchInvariantViolations(patch, {
        problem: 'Support SCRIPT_NAME in STATIC_URL and MEDIA_URL. FileSystemStorage also ignores it.',
      }),
      ['downstream_only_shared_contract'],
    );
  });
});
