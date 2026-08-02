import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { resolveModelContextCapacity } from '../src/core/model-context-capabilities';
import { evaluateContextPressure } from '../src/core/context-pressure-policy';

describe('model context capabilities', () => {
  test('resolves DeepSeek V4 to its million-token profile', () => {
    const capacity = resolveModelContextCapacity(undefined, {
      XIAOBA_LLM_PROVIDER: 'openai',
      XIAOBA_LLM_MODEL: 'deepseek-v4-pro',
    });
    assert.equal(capacity.maxPromptTokens, 1_000_000);
    assert.equal(capacity.contextClass, 'million');
    assert.equal(capacity.source, 'model_registry');
  });

  test('keeps explicit operator budget authoritative', () => {
    const capacity = resolveModelContextCapacity(500_000, {
      XIAOBA_LLM_PROVIDER: 'openai',
      XIAOBA_LLM_MODEL: 'deepseek-v4-pro',
      XIAOBA_LLM_MAX_PROMPT_TOKENS: '300000',
    });
    assert.equal(capacity.maxPromptTokens, 300_000);
    assert.equal(capacity.contextClass, 'standard');
    assert.equal(capacity.source, 'environment');
  });

  test('uses separate optimization and capacity gates for a million-token window', () => {
    const normal = evaluateContextPressure({
      messageTokens: 150_000,
      toolTokens: 10_000,
      maxPromptTokens: 1_000_000,
    });
    const soft = evaluateContextPressure({
      messageTokens: 190_000,
      toolTokens: 10_000,
      maxPromptTokens: 1_000_000,
    });
    const candidate = evaluateContextPressure({
      messageTokens: 390_000,
      toolTokens: 10_000,
      maxPromptTokens: 1_000_000,
    });
    const semantic = evaluateContextPressure({
      messageTokens: 390_000,
      toolTokens: 10_000,
      maxPromptTokens: 1_000_000,
      semanticOptimizationRecommended: true,
    });
    const capacitySemantic = evaluateContextPressure({
      messageTokens: 790_000,
      toolTokens: 10_000,
      maxPromptTokens: 1_000_000,
    });
    const hard = evaluateContextPressure({
      messageTokens: 880_000,
      toolTokens: 10_000,
      maxPromptTokens: 1_000_000,
    });

    assert.equal(normal.level, 'normal');
    assert.equal(soft.level, 'soft');
    assert.equal(soft.trigger, 'optimization_soft');
    assert.equal(candidate.level, 'soft');
    assert.equal(candidate.trigger, 'optimization_candidate');
    assert.equal(semantic.level, 'semantic');
    assert.equal(semantic.trigger, 'optimization_semantic');
    assert.equal(capacitySemantic.level, 'semantic');
    assert.equal(capacitySemantic.trigger, 'capacity_semantic');
    assert.equal(hard.level, 'hard');
    assert.equal(hard.trigger, 'capacity_hard');
    assert.equal(hard.reservedTokens, 32_000);
    assert.deepEqual(hard.thresholdTokens, { soft: 200_000, semantic: 400_000, hard: 920_000 });
    assert.equal(hard.semanticForceTokens, 800_000);
  });

  test('unknown models retain the conservative fallback', () => {
    const capacity = resolveModelContextCapacity(undefined, {
      XIAOBA_LLM_PROVIDER: 'openai',
      XIAOBA_LLM_MODEL: 'custom-compatible-model',
    });
    assert.equal(capacity.maxPromptTokens, 120_000);
    assert.equal(capacity.contextClass, 'standard');
    assert.equal(capacity.source, 'provider_fallback');
  });
});
