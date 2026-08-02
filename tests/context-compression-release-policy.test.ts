import { describe, test } from 'node:test';
import * as assert from 'node:assert';
import { resolveStructuredCompressionRelease } from '../src/core/context-compression-release-policy';

describe('structured compression release policy', () => {
  const validated = {
    XIAOBA_CONTEXT_STRUCTURED_COMPRESSION_ENABLED: 'true',
    XIAOBA_LLM_PROVIDER: 'openai',
    XIAOBA_LLM_MODEL: 'deepseek-v4-pro',
    XIAOBA_LLM_API_BASE: 'https://api.deepseek.com/v1',
    XIAOBA_LLM_THINKING_MODE: 'disabled',
  } as NodeJS.ProcessEnv;

  test('opens only the three-run validated profile', () => {
    const decision = resolveStructuredCompressionRelease(validated);
    assert.equal(decision.enabled, true);
    assert.equal(decision.profile, 'deepseek-v4-nonthinking');
  });

  test('fails closed for thinking mode', () => {
    const decision = resolveStructuredCompressionRelease({ ...validated, XIAOBA_LLM_THINKING_MODE: 'enabled' });
    assert.equal(decision.enabled, false);
    assert.equal(decision.reason, 'thinking_mode_not_validated');
  });

  test('fails closed for another provider or model', () => {
    const decision = resolveStructuredCompressionRelease({ ...validated, XIAOBA_LLM_MODEL: 'gpt-test' });
    assert.equal(decision.enabled, false);
    assert.equal(decision.reason, 'provider_model_not_validated');
  });

  test('fails closed when a backup provider can consume the compressed turn', () => {
    const decision = resolveStructuredCompressionRelease({
      ...validated,
      XIAOBA_LLM_BACKUP_1_API_KEY: 'configured',
    });
    assert.equal(decision.enabled, false);
    assert.equal(decision.reason, 'backup_provider_mode_not_validated');
  });
});
