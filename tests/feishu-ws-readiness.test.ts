import { describe, test } from 'node:test';
import * as assert from 'node:assert';
import {
  FeishuGatewayError,
  preflightFeishuGateway,
  waitForFeishuWebSocketReady,
} from '../src/feishu/ws-readiness';

describe('Feishu WebSocket readiness', () => {
  test('retries a transient busy response and accepts a complete gateway config', async () => {
    let calls = 0;
    const delays: number[] = [];
    const result = await preflightFeishuGateway({
      appId: 'app',
      appSecret: 'secret',
      attempts: 3,
      retryDelayMs: 10,
      request: (async () => {
        calls += 1;
        if (calls === 1) {
          return { data: { code: 1000040351, msg: 'system busy' } };
        }
        return {
          data: {
            code: 0,
            data: {
              URL: 'wss://example.invalid',
              ClientConfig: { PingInterval: 30 },
            },
          },
        };
      }) as any,
      sleep: async ms => {
        delays.push(ms);
      },
    });

    assert.strictEqual(result.attempts, 2);
    assert.strictEqual(result.domain, 'feishu');
    assert.deepStrictEqual(delays, [10]);
  });

  test('reports an incomplete successful response instead of reading PingInterval', async () => {
    await assert.rejects(
      preflightFeishuGateway({
        appId: 'app',
        appSecret: 'secret',
        attempts: 1,
        request: (async () => ({ data: { code: 0, data: {} } })) as any,
      }),
      (error: unknown) => {
        assert.ok(error instanceof FeishuGatewayError);
        assert.match(error.message, /incomplete WebSocket configuration/);
        return true;
      },
    );
  });

  test('waits until the SDK socket reaches OPEN', async () => {
    let reads = 0;
    await waitForFeishuWebSocketReady({
      wsConfig: {
        getWSInstance: () => ({ readyState: ++reads >= 2 ? 1 : 0 }),
      },
    }, 1_000, 1);

    assert.ok(reads >= 2);
  });
});
