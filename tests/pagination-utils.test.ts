import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { clampOffset, clampPositiveInteger } from '../src/utils/pagination';

describe('pagination utils', () => {
  test('clamps positive limits with fallback and max', () => {
    assert.equal(clampPositiveInteger('25', 100, 500), 25);
    assert.equal(clampPositiveInteger('9999', 100, 500), 500);
    assert.equal(clampPositiveInteger('bad', 100, 500), 100);
    assert.equal(clampPositiveInteger('-1', 100, 500), 100);
  });

  test('normalizes invalid offsets to zero', () => {
    assert.equal(clampOffset('25'), 25);
    assert.equal(clampOffset('bad'), 0);
    assert.equal(clampOffset(Number.NaN), 0);
    assert.equal(clampOffset(-5), 0);
  });
});
