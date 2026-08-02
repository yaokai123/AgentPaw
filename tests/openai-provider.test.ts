import { describe, test } from 'node:test';
import * as assert from 'node:assert';
import { OpenAIProvider } from '../src/providers/openai-provider';

describe('OpenAIProvider endpoint normalization', () => {
  test('adds optional thinking and JSON controls only when configured', () => {
    const provider = new OpenAIProvider({
      apiUrl: 'https://api.deepseek.com/v1',
      apiKey: 'test-key',
      model: 'deepseek-v4-pro',
      thinkingMode: 'disabled',
      responseFormat: 'json_object',
    });
    const body = (provider as any).buildRequestBody([{ role: 'user', content: 'return json' }], undefined, false);
    assert.deepEqual(body.thinking, { type: 'disabled' });
    assert.deepEqual(body.response_format, { type: 'json_object' });
  });
  test('uses a bounded default request timeout', () => {
    const provider = new OpenAIProvider({ apiUrl: 'http://127.0.0.1:8317/v1', apiKey: 'test-key', model: 'gpt-test', provider: 'openai' });
    assert.strictEqual((provider as any).requestTimeoutMs, 90_000);
  });
  test('accepts an OpenAI-compatible /v1 base URL', () => {
    const provider = new OpenAIProvider({
      apiUrl: 'http://127.0.0.1:8317/v1',
      apiKey: 'test-key',
      model: 'gpt-test',
      provider: 'openai',
    });

    assert.strictEqual(
      (provider as any).apiUrl,
      'http://127.0.0.1:8317/v1/chat/completions',
    );
  });

  test('keeps a complete chat completions endpoint unchanged', () => {
    const provider = new OpenAIProvider({
      apiUrl: 'https://api.openai.com/v1/chat/completions/',
      apiKey: 'test-key',
      model: 'gpt-test',
      provider: 'openai',
    });

    assert.strictEqual(
      (provider as any).apiUrl,
      'https://api.openai.com/v1/chat/completions',
    );
  });
});
