import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluateContextOptimizationSignals } from '../src/core/context-optimization-signals';
import type { Message } from '../src/types';

describe('context optimization signals', () => {
  test('does not recommend semantic compaction for ordinary distinct history', () => {
    const messages: Message[] = [
      { role: 'user', content: `Investigate authorization ${'unique-a '.repeat(30)}` },
      { role: 'assistant', content: `Read the policy module ${'unique-b '.repeat(30)}` },
      { role: 'user', content: `Run tenant tests ${'unique-c '.repeat(30)}` },
    ];
    const signals = evaluateContextOptimizationSignals(messages);
    assert.equal(signals.recommended, false);
    assert.deepEqual(signals.reasons, []);
  });

  test('recommends compaction when a substantial transcript block repeats', () => {
    const repeated = `Repository scan output ${'same-content '.repeat(80)}`;
    const messages: Message[] = [
      { role: 'assistant', content: repeated },
      { role: 'assistant', content: repeated },
      { role: 'user', content: `Continue ${'other-content '.repeat(30)}` },
    ];
    const signals = evaluateContextOptimizationSignals(messages);
    assert.equal(signals.recommended, true);
    assert.ok(signals.redundancyRatio >= 0.15);
    assert.ok(signals.reasons.includes('repeated_transcript'));
  });

  test('recognizes an explicit assistant phase boundary', () => {
    const signals = evaluateContextOptimizationSignals([
      { role: 'user', content: 'Finish the implementation and tests.' },
      { role: 'assistant', content: 'Implementation phase complete; ready for review.' },
    ]);
    assert.equal(signals.phaseBoundary, true);
    assert.ok(signals.reasons.includes('explicit_phase_boundary'));
  });
});
