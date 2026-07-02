import { describe, test } from 'node:test';
import * as assert from 'node:assert';
import { normalizePassResult } from '../scripts/swebench-pass-result.mjs';

describe('SWE-bench pass result normalization', () => {
  test('maps AgentSession text and visibility fields', () => {
    const result = normalizePassResult({
      text: 'implementation complete',
      visibleToUser: true,
    }, 'primary');

    assert.deepStrictEqual(result, {
      response: 'implementation complete',
      finalResponseVisible: true,
      completed: true,
      reviewDecision: null,
    });
  });

  test('extracts a reviewer decision from the AgentSession text', () => {
    const result = normalizePassResult({
      text: 'Review complete.\nREVIEW_DECISION: ACCEPT\nFocused validation passed.',
      visibleToUser: false,
    }, 'review');

    assert.strictEqual(result.completed, true);
    assert.strictEqual(result.reviewDecision, 'ACCEPT');
  });

  test('marks a reviewer result without a decision as incomplete', () => {
    const result = normalizePassResult({
      text: '[reached maximum tool turns]',
      visibleToUser: false,
    }, 'review');

    assert.strictEqual(result.completed, false);
    assert.strictEqual(result.reviewDecision, null);
  });

  test('treats the final independent review as a reviewer decision pass', () => {
    const result = normalizePassResult({
      text: 'REVIEW_DECISION: ACCEPT\nCorrection is complete.',
      visibleToUser: false,
    }, 'review-final');

    assert.strictEqual(result.completed, true);
    assert.strictEqual(result.reviewDecision, 'ACCEPT');
  });
});
