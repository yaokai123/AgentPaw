import { afterEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import * as http from 'http';
import { deliverCostAlert } from '../src/utils/cost-alert-delivery';

const previousEnv = { ...process.env };

async function listen(handler: http.RequestListener): Promise<{ server: http.Server; url: string; requests: any[] }> {
  const requests: any[] = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', chunk => { body += chunk; });
    req.on('end', () => {
      requests.push({ headers: req.headers, body: JSON.parse(body || '{}') });
      handler(req, res);
    });
  });
  server.listen(0, '127.0.0.1');
  await new Promise<void>((resolve, reject) => {
    server.once('listening', resolve);
    server.once('error', reject);
  });
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  return { server, url: `http://127.0.0.1:${address.port}/alert`, requests };
}

describe('Cost alert delivery', () => {
  afterEach(() => {
    process.env = { ...previousEnv };
  });

  test('posts redacted cost alerts to an opt-in webhook', async () => {
    const sink = await listen((_req, res) => {
      res.statusCode = 204;
      res.end();
    });
    try {
      process.env.XIAOBA_COST_ALERT_WEBHOOK_TOKEN = 'secret-token';
      const result = await deliverCostAlert({
        decision: {
          level: 'block',
          code: 'tenant_daily_token_limit',
          message: 'blocked',
          threshold: 100,
          projected: 120,
        },
        tenantId: 'tenant-a',
        provider: 'deepseek',
        model: 'deepseek-chat',
        turn: 3,
        identity: {
          tenantId: 'tenant-a',
          userId: 'user-a',
          sessionId: 'session-secret',
          roleName: 'engineer-cat',
        },
      }, sink.url);

      assert.equal(result.ok, true);
      assert.equal(result.statusCode, 204);
      assert.equal(sink.requests.length, 1);
      assert.equal(sink.requests[0].headers.authorization, 'Bearer secret-token');
      assert.equal(sink.requests[0].body.type, 'xiaoba.cost_alert');
      assert.equal(sink.requests[0].body.identity.sessionId, undefined);
      assert.ok(sink.requests[0].body.identity.sessionIdHash);
    } finally {
      await new Promise(resolve => sink.server.close(resolve));
    }
  });

  test('skips delivery when no webhook is configured', async () => {
    delete process.env.XIAOBA_COST_ALERT_WEBHOOK_URL;
    const result = await deliverCostAlert({
      decision: { level: 'warn', code: 'abnormal_turn_count', message: 'warn' },
    });
    assert.equal(result.attempted, false);
  });
});
