import { describe, test } from 'node:test';
import * as assert from 'node:assert';
import { selectSwebenchCandidate } from '../scripts/swebench-candidate-selection.mjs';

function candidate(
  index: number,
  status: 'pass' | 'blocked',
  validationPassed: boolean,
  patchBytes: number,
  blockingReasons: string[] = [],
) {
  return {
    index,
    analysis: {
      submission_gate: { status, blocking_reasons: blockingReasons },
      validation: { passed: validationPassed },
      exported_patch_bytes: patchBytes,
    },
  };
}

describe('SWE-bench candidate selection', () => {
  test('never selects a blocked patch over a gate-passing candidate', () => {
    const result = selectSwebenchCandidate([
      candidate(1, 'blocked', true, 100, ['review_rejected_candidate']),
      candidate(2, 'pass', false, 500),
    ]);

    assert.strictEqual(result.selected.index, 2);
    assert.match(result.reason, /submission_gate=pass/);
  });

  test('prefers validated candidates and then the smaller source patch', () => {
    const result = selectSwebenchCandidate([
      candidate(1, 'pass', true, 900),
      candidate(2, 'pass', false, 100),
      candidate(3, 'pass', true, 500),
    ]);

    assert.strictEqual(result.selected.index, 3);
    assert.deepStrictEqual(result.ranking.map(item => item.candidate), [3, 1, 2]);
  });
});
