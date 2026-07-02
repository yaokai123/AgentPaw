import { afterEach, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import * as http from 'http';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { createIssueTrackerRouter } from '../src/dashboard/routes/api';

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

describe('Dashboard Issue Tracker API', () => {
  let server: http.Server | null = null;
  let baseUrl = '';
  let previousCwd = process.cwd();
  let root = '';

  beforeEach(async () => {
    previousCwd = process.cwd();
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'xiaoba-dashboard-issues-'));
    process.chdir(root);
    const app = express();
    app.use(express.json());
    app.use('/api', createIssueTrackerRouter());
    const listening = await listen(app);
    server = listening.server;
    baseUrl = listening.baseUrl;
  });

  afterEach(async () => {
    if (server) await new Promise(resolve => server!.close(resolve));
    server = null;
    process.chdir(previousCwd);
  });

  test('creates configurable stage workflows and emits agent DM activity', async () => {
    const initial = await getJson('/api/issues/tracker');
    assert.equal(initial.types.some((type: any) => type.id === 'development'), true);
    assert.equal(initial.stages.some((stage: any) => stage.id === 'tf-upload' && stage.autoAdvance), true);

    const created = await postJson('/api/issues', {
      title: 'Implement staged workflow',
      typeId: 'development',
      assigneeKind: 'agent',
      assigneeId: 'engineer-cat',
    }, 201);
    assert.match(created.id, /^issue-/);
    assert.equal(created.currentStageId, 'draft');

    await postJson(`/api/issues/${created.id}/transitions`, { action: 'advance', comment: 'draft ready' });
    let snapshot = await getJson('/api/issues/tracker');
    let issue = snapshot.issues.find((item: any) => item.id === created.id);
    assert.equal(issue.currentStageId, 'evaluate');
    assert.ok(snapshot.activity.some((event: any) => event.type === 'agent_dm_prompt' && event.metadata?.agentId === 'inspector-cat'));

    await postJson(`/api/issues/${created.id}/transitions`, { action: 'advance', comment: 'looks valid' });
    snapshot = await getJson('/api/issues/tracker');
    issue = snapshot.issues.find((item: any) => item.id === created.id);
    assert.equal(issue.currentStageId, 'implement');
    assert.ok(issue.stageStates.some((state: any) => state.stageId === 'tf-upload' && state.status === 'completed'));
    assert.ok(snapshot.activity.some((event: any) => event.type === 'stage_auto_completed' && event.stageId === 'tf-upload'));
    assert.ok(snapshot.workstations.some((card: any) => card.agentId === 'engineer-cat' && card.status === 'working'));

    const bad = await fetch(`${baseUrl}/api/issues/${created.id}/transitions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'teleport' }),
    });
    assert.equal(bad.status, 400);

    const invalidStages = await fetch(`${baseUrl}/api/issues/stages`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ stages: [{ id: 'only', name: 'Only', ownerKind: 'human', ownerId: 'operator' }] }),
    });
    assert.equal(invalidStages.status, 400);
  });

  async function getJson(route: string): Promise<any> {
    const response = await fetch(`${baseUrl}${route}`);
    assert.equal(response.status, 200);
    return response.json();
  }

  async function postJson(route: string, body: unknown, expectedStatus = 200): Promise<any> {
    const response = await fetch(`${baseUrl}${route}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    assert.equal(response.status, expectedStatus);
    return response.json();
  }
});
