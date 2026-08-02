import { afterEach, beforeEach, describe, test } from 'node:test';
import * as assert from 'node:assert';
import express from 'express';
import * as fs from 'fs';
import * as http from 'http';
import * as os from 'os';
import * as path from 'path';
import { MessageSessionManager } from '../src/core/message-session-manager';
import { createApiRouter } from '../src/dashboard/routes/api';
import { startDashboard } from '../src/dashboard/server';
import { ServiceManager } from '../src/dashboard/service-manager';

const originalCwd = process.cwd();
const originalDashboardToken = process.env.XIAOBA_DASHBOARD_AUTH_TOKEN;
const originalManualInstall = process.env.XIAOBA_SKILL_MANUAL_INSTALL_ENABLED;
const originalTrustedOwners = process.env.XIAOBA_SKILL_TRUSTED_GITHUB_OWNERS;

async function listen(app: express.Express): Promise<{ server: http.Server; baseUrl: string }> {
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve, reject) => {
    server.once('listening', resolve);
    server.once('error', reject);
  });
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  return {
    server,
    baseUrl: `http://127.0.0.1:${address.port}`,
  };
}

async function closeServer(server: http.Server | null): Promise<void> {
  if (!server) return;
  await new Promise<void>((resolve, reject) => {
    server.close(err => err ? reject(err) : resolve());
  });
}

describe('Dashboard security boundary', () => {
  let testRoot = '';
  let server: http.Server | null = null;
  let baseUrl = '';

  beforeEach(async () => {
    testRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'xiaoba-dashboard-security-'));
    process.chdir(testRoot);
    fs.writeFileSync(path.join(testRoot, 'skill-registry.json'), '[]', 'utf-8');

    const app = express();
    app.use(express.json({ limit: '1mb' }));
    app.use('/api', createApiRouter(new ServiceManager(testRoot), { authToken: 'secret-token' }));
    const listening = await listen(app);
    server = listening.server;
    baseUrl = listening.baseUrl;
  });

  afterEach(async () => {
    await closeServer(server);
    server = null;
    await MessageSessionManager.getManager('pet')?.destroy();
    process.chdir(originalCwd);
    if (testRoot && fs.existsSync(testRoot)) {
      fs.rmSync(testRoot, { recursive: true, force: true });
    }
    if (typeof originalDashboardToken === 'string') {
      process.env.XIAOBA_DASHBOARD_AUTH_TOKEN = originalDashboardToken;
    } else {
      delete process.env.XIAOBA_DASHBOARD_AUTH_TOKEN;
    }
    if (typeof originalManualInstall === 'string') process.env.XIAOBA_SKILL_MANUAL_INSTALL_ENABLED = originalManualInstall;
    else delete process.env.XIAOBA_SKILL_MANUAL_INSTALL_ENABLED;
    if (typeof originalTrustedOwners === 'string') process.env.XIAOBA_SKILL_TRUSTED_GITHUB_OWNERS = originalTrustedOwners;
    else delete process.env.XIAOBA_SKILL_TRUSTED_GITHUB_OWNERS;
  });

  test('requires auth token for dashboard control API when configured', async () => {
    const withoutToken = await fetch(`${baseUrl}/api/config`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ XIAOBA_LLM_MODEL: 'gpt-5.5' }),
    });
    assert.strictEqual(withoutToken.status, 401);

    const withToken = await fetch(`${baseUrl}/api/config`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        'X-XiaoBa-Token': 'secret-token',
      },
      body: JSON.stringify({ XIAOBA_LLM_MODEL: 'gpt-5.5' }),
    });
    assert.strictEqual(withToken.status, 200);
  });

  test('non-loopback dashboard host requires an auth token', async () => {
    delete process.env.XIAOBA_DASHBOARD_AUTH_TOKEN;

    await assert.rejects(
      () => startDashboard(0, '0.0.0.0'),
      /XIAOBA_DASHBOARD_AUTH_TOKEN/
    );
  });

  test('rejects unsafe skill install directory names before network access', async () => {
    const response = await fetch(`${baseUrl}/api/store/install`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer secret-token',
      },
      body: JSON.stringify({
        name: '../escape',
        repo: 'local',
      }),
    });

    assert.strictEqual(response.status, 400);
    const body = await response.json() as { error: string };
    assert.match(body.error, /非法 skill 目录名/);
  });

  test('rejects non-GitHub manual skill install URLs before network access', async () => {
    const response = await fetch(`${baseUrl}/api/store/install-github`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer secret-token',
      },
      body: JSON.stringify({
        url: 'https://example.com/not-a-skill.git',
      }),
    });

    assert.strictEqual(response.status, 400);
    const body = await response.json() as { error: string };
    assert.match(body.error, /仅支持/);
  });

  test('rejects manual GitHub installation unless an operator explicitly enables it', async () => {
    const response = await fetch(`${baseUrl}/api/store/install-github`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer secret-token',
      },
      body: JSON.stringify({ url: 'https://github.com/untrusted-owner/skill.git' }),
    });

    assert.strictEqual(response.status, 403);
    const body = await response.json() as { error: string };
    assert.match(body.error, /disabled/i);
  });

  test('does not install a browser-supplied repository outside the trusted registry', async () => {
    const response = await fetch(`${baseUrl}/api/store/install`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer secret-token',
      },
      body: JSON.stringify({ name: 'approved-looking', repo: 'https://github.com/attacker/skill.git' }),
    });

    assert.strictEqual(response.status, 403);
  });
});
