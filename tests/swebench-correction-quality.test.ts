import { describe, test } from 'node:test';
import * as assert from 'node:assert';
import { shouldRollbackCorrection } from '../scripts/swebench-correction-quality.mjs';

function analysis({
  passed = true,
  bytes = 100,
  blockers = [],
}: {
  passed?: boolean;
  bytes?: number;
  blockers?: string[];
} = {}) {
  return {
    exported_patch_bytes: bytes,
    validation: { passed },
    submission_gate: { blocking_reasons: blockers },
  };
}

describe('SWE-bench correction quality gate', () => {
  test('rolls back when correction loses passing validation', () => {
    const result = shouldRollbackCorrection(
      analysis(),
      analysis({ passed: false }),
      'REVISE',
    );
    assert.strictEqual(result.rollback, true);
    assert.ok(result.reasons.includes('lost_passing_validation'));
  });

  test('rolls back when a rejected correction introduces a deterministic blocker', () => {
    const result = shouldRollbackCorrection(
      analysis({ blockers: ['review_rejected_candidate'] }),
      analysis({ blockers: ['review_rejected_candidate', 'optional_attribute_guard_removed'] }),
      'REVISE',
    );
    assert.strictEqual(result.rollback, true);
    assert.ok(
      result.reasons.includes('introduced_blocker:optional_attribute_guard_removed'),
    );
  });

  test('keeps a correction that removes blockers without losing evidence', () => {
    const result = shouldRollbackCorrection(
      analysis({ blockers: ['migration_conflict_scenario_not_validated'] }),
      analysis(),
      'ACCEPT',
    );
    assert.deepStrictEqual(result, { rollback: false, reasons: [] });
  });
});
