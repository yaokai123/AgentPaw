import { afterEach, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import * as http from 'http';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { createSkillFactoryRouter } from '../src/dashboard/routes/api';

async function listen(app: express.Express): Promise<{ server: http.Server; baseUrl: string }> {
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve, reject) => {
    server.once('listening', resolve);
    server.once('error', reject);
  });
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  return { server, baseUrl: `http://127.0.0.1:${address.port}` };
}

describe('Dashboard Skill Factory API', () => {
  let server: http.Server | null = null;
  let baseUrl = '';
  let previousCwd = process.cwd();
  let root = '';

  beforeEach(async () => {
    previousCwd = process.cwd();
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'xiaoba-dashboard-skill-factory-'));
    writeSkill(root);
    writeCases(root);
    process.chdir(root);
    const app = express();
    app.use(express.json());
    app.use('/api', createSkillFactoryRouter());
    const listening = await listen(app);
    server = listening.server;
    baseUrl = listening.baseUrl;
  });

  afterEach(async () => {
    if (server) await new Promise(resolve => server!.close(resolve));
    server = null;
    process.chdir(previousCwd);
  });

  test('runs eval, publishes release, queries metrics, and creates improvement draft', async () => {
    const registry = await fetch(`${baseUrl}/api/skill-factory/registry`);
    assert.equal(registry.status, 200);
    assert.equal((await registry.json() as any).total, 1);

    const evalRun = await fetch(`${baseUrl}/api/skill-factory/evals/run`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ skillId: 'support-helper', required: true, runId: 'api-run' }),
    });
    assert.equal(evalRun.status, 200);
    const evalBody = await evalRun.json() as any;
    assert.equal(evalBody.status, 'pass');
    const scorecardPath = evalBody.scorecards[0].artifacts.scorecardPath;

    const publish = await fetch(`${baseUrl}/api/skill-factory/releases/publish`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ skillId: 'support-helper', version: '1.0.0', scorecardPath }),
    });
    assert.equal(publish.status, 200);
    assert.equal((await publish.json() as any).record.activeVersion, '1.0.0');

    const releases = await fetch(`${baseUrl}/api/skill-factory/releases`);
    assert.equal(releases.status, 200);
    assert.equal((await releases.json() as any).skills['support-helper'].activeVersion, '1.0.0');

    const metrics = await fetch(`${baseUrl}/api/skill-factory/metrics?skillId=support-helper`);
    assert.equal(metrics.status, 200);
    assert.ok((await metrics.json() as any).aggregate.total >= 1);

    const improvement = await fetch(`${baseUrl}/api/skill-factory/improvements`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ scorecardPath, runId: 'api-improve' }),
    });
    assert.equal(improvement.status, 200);
    assert.equal((await improvement.json() as any).status, 'drafted');
  });
});

function writeSkill(root: string): void {
  const dir = path.join(root, 'skills', 'support-helper');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'SKILL.md'), [
    '---',
    'name: support-helper',
    'description: Support helper skill',
    '---',
    '',
    '# support-helper',
    '',
    'Use read_file to inspect support notes.',
    'Use grep to locate account ids.',
    '',
  ].join('\n'), 'utf-8');
  fs.writeFileSync(path.join(dir, 'skill.json'), `${JSON.stringify({
    schema_version: 1,
    id: 'support-helper',
    name: 'support-helper',
    version: '1.0.0',
    scope: 'global',
    owner: 'support-team',
    visibility: 'public',
    status: 'draft',
    tags: ['support'],
    entry: 'SKILL.md',
    toolPolicy: {
      allowedTools: ['read_file', 'grep'],
      deniedTools: ['execute_shell'],
    },
  }, null, 2)}\n`, 'utf-8');
}

function writeCases(root: string): void {
  const casesDir = path.join(root, 'benchmarks', 'skills', 'cases');
  fs.mkdirSync(casesDir, { recursive: true });
  fs.writeFileSync(path.join(casesDir, 'support-helper.json'), `${JSON.stringify([{
    schema_version: 1,
    caseId: 'support-happy',
    skillId: 'support-helper',
    type: 'happy_path',
    input: 'Find support context.',
    expectedSignals: ['support', 'read_file'],
    requiredTools: ['grep'],
    minScore: 80,
  }], null, 2)}\n`, 'utf-8');
}
