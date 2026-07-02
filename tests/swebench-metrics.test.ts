import { describe, test } from 'node:test';
import * as assert from 'node:assert';
import { parseSwebenchMetrics } from '../scripts/swebench-metrics.mjs';

describe('SWE-bench phase metrics', () => {
  test('aggregates provider usage and estimates by explicit pass', () => {
    const metrics = parseSwebenchMetrics([
      '[Metrics] AI调用: 3次, tokens: 100+20=120, 工具调用: 2次, 工具耗时: 10ms, phase=primary',
      '[MetricsTokenEstimate] system=10, user=20, assistant=30, tool_results=40, tool_definitions=50, total=150, phase=primary',
      '[Metrics] AI调用: 2次, tokens: 70+10=80, 工具调用: 1次, 工具耗时: 5ms, phase=review',
      '[MetricsTokenEstimate] system=5, user=6, assistant=7, tool_results=8, tool_definitions=9, total=35, phase=review',
    ].join('\n'));

    assert.strictEqual(metrics.aiCalls, 5);
    assert.strictEqual(metrics.inputTokens, 170);
    assert.strictEqual(metrics.outputTokens, 30);
    assert.strictEqual(metrics.phases.primary.aiCalls, 3);
    assert.strictEqual(metrics.phases.review.inputTokens, 70);
    assert.strictEqual(metrics.estimatedPromptBreakdown.tool_results, 48);
  });

  test('keeps legacy logs visible as unattributed metrics', () => {
    const metrics = parseSwebenchMetrics(
      '[Metrics] AI调用: 1次, tokens: 50+5=55, 工具调用: 0次, 工具耗时: 0ms',
    );

    assert.strictEqual(metrics.phases.unattributed.inputTokens, 50);
  });
});
