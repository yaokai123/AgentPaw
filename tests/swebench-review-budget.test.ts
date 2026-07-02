import { describe, test } from 'node:test';
import * as assert from 'node:assert';
import { selectReviewTurnBudget } from '../scripts/swebench-review-budget.mjs';

function patch(files: number, changedLines: number): string {
  return Array.from({ length: files }, (_, fileIndex) => [
    `diff --git a/module${fileIndex}.py b/module${fileIndex}.py`,
    `--- a/module${fileIndex}.py`,
    `+++ b/module${fileIndex}.py`,
    '@@ -1 +1 @@',
    ...Array.from({ length: changedLines }, (_, lineIndex) =>
      lineIndex % 2 === 0 ? `-old_${lineIndex}` : `+new_${lineIndex}`),
  ].join('\n')).join('\n');
}

describe('SWE-bench adaptive review budget', () => {
  test('uses six turns for a small single-file patch', () => {
    assert.strictEqual(selectReviewTurnBudget(patch(1, 20)), 6);
  });

  test('uses eight turns for a medium multi-file patch', () => {
    assert.strictEqual(selectReviewTurnBudget(patch(2, 40)), 8);
  });

  test('keeps the twelve-turn ceiling for broad or regression-guided patches', () => {
    assert.strictEqual(selectReviewTurnBudget(patch(4, 160)), 12);
    assert.strictEqual(
      selectReviewTurnBudget(patch(1, 10), { regressionFeedback: 'official failure evidence' }),
      12,
    );
  });

  test('keeps twelve turns for small but destructive migration patches', () => {
    const migrationPatch = [
      'diff --git a/app/migrations/0002_fix.py b/app/migrations/0002_fix.py',
      '--- a/app/migrations/0002_fix.py',
      '+++ b/app/migrations/0002_fix.py',
      '@@ -1 +1,2 @@',
      '+Permission.objects.filter(content_type=old).delete()',
    ].join('\n');

    assert.strictEqual(selectReviewTurnBudget(migrationPatch), 12);
  });
});
