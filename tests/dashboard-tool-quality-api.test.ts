import { afterEach, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import * as fs from 'fs';
import * as http from 'http';
import * as os from 'os';
import * as path from 'path';
import { createIssueTrackerRouter, createToolQualityRouter } from '../src/dashboard/routes/api';
import { ToolQualityStore } from '../src/utils/tool-quality-store';

async function listen(app: express.Express): Promise<{ server: http.Server; baseUrl: string }> {
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve, reject) => { server.once('listening', resolve); server.once('error', reject); });
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  return { server, baseUrl: `http://127.0.0.1:${address.port}` };
}

describe('Dashboard tool quality API', () => {
  let root = '';
  let previousCwd = '';
  let server: http.Server | null = null;
  let baseUrl = '';

  beforeEach(async () => {
    previousCwd = process.cwd();
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'xiaoba-dashboard-tool-quality-'));
    process.chdir(root);
    const finding = new ToolQualityStore().recordFromToolResult({
      result: { tool_call_id: 'call-1', role: 'tool', name: 'execute_shell', content: 'not persisted', ok: false, status: 'failure', errorCode: 'EXECUTION_FAILED' },
      identity: { tenantId: 'tenant-a', workspaceId: 'workspace-a', sessionId: 'session-a' },
      turn: 1,
    });
    assert.equal(finding.severity, 'high');
    const app = express();
    app.use(express.json());
    app.use('/api', createToolQualityRouter());
    app.use('/api', createIssueTrackerRouter());
    const listening = await listen(app);
    server = listening.server;
    baseUrl = listening.baseUrl;
  });

  afterEach(async () => {
    if (server) await new Promise(resolve => server!.close(resolve));
    server = null;
    process.chdir(previousCwd);
    fs.rmSync(root, { recursive: true, force: true });
  });

  test('filters findings and creates one linked tracking issue', async () => {
    const queried = await fetch(`${baseUrl}/api/tool-quality/findings?tenantId=tenant-a&severity=high`);
    assert.equal(queried.status, 200);
    const list = await queried.json() as any;
    assert.equal(list.total, 1);
    assert.equal(list.findings[0].evidence.sessionRef, 'session-a');
    const route = await fetch(`${baseUrl}/api/tool-quality/findings/${list.findings[0].id}/route`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({}),
    });
    assert.equal(route.status, 201);
    const routed = await route.json() as any;
    assert.match(routed.issue.id, /^issue-/);
    assert.equal(routed.finding.issueId, routed.issue.id);
    const duplicate = await fetch(`${baseUrl}/api/tool-quality/findings/${list.findings[0].id}/route`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({}),
    });
    assert.equal(duplicate.status, 200);
    const duplicateBody = await duplicate.json() as any;
    assert.equal(duplicateBody.issue.id, routed.issue.id);
  });

  test('returns advisory scorecards without a mutation action', async () => {
    const response = await fetch(`${baseUrl}/api/tool-quality/scorecards?tenantId=tenant-a`);
    assert.equal(response.status, 200);
    const body = await response.json() as any;
    assert.equal(body.scorecards.length, 1);
    assert.equal(body.scorecards[0].toolName, 'execute_shell');
    assert.equal(body.scorecards[0].total, 1);
    assert.equal(body.scorecards[0].unresolvedHighSeverity, 1);
  });

  test('ReviewerCat can close and reopen a routed finding', async () => {
    const list = await (await fetch(`${baseUrl}/api/tool-quality/findings`)).json() as any;
    const route = await (await fetch(`${baseUrl}/api/tool-quality/findings/${list.findings[0].id}/route`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })).json() as any;
    const closed = await fetch(`${baseUrl}/api/tool-quality/findings/${route.finding.id}/review`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ status: 'closed' }) });
    assert.equal(closed.status, 200);
    const reopened = await fetch(`${baseUrl}/api/tool-quality/findings/${route.finding.id}/review`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ status: 'reopened' }) });
    assert.equal(reopened.status, 200);
  });

  test('reports P3 decision-gate progress without approving memory automatically', async () => {
    const response = await fetch(`${baseUrl}/api/tool-quality/p3-gate`);
    assert.equal(response.status, 200);
    const body = await response.json() as any;
    assert.equal(body.status, 'observing');
    assert.equal(body.criteria.findings.current, 1);
    assert.equal(body.criteria.findings.met, false);
    assert.equal(body.automaticTaskMemory.enabled, false);
    assert.deepEqual(body.manualRequirements, ['retrieval baseline', 'privacy and retention proposal', 'explicit implementation approval']);
  });

  test('accepts a decision card only for a Reviewer-validated real observation and keeps memory disabled', async () => {
    const issue = await (await fetch(`${baseUrl}/api/issues`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ title: 'Real collaboration sample', description: 'Reviewer-confirmed handoff miss', typeId: 'tracking' }),
    })).json() as any;
    const observation = await (await fetch(`${baseUrl}/api/issues/${issue.id}/handoff-observations`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ kind: 'handoff_missing_context', evidenceRef: 'ledger:real-sample', message: 'Reviewer confirmed the evidence was not delivered in time.' }),
    })).json() as any;
    const fabricated = await fetch(`${baseUrl}/api/issues/${issue.id}/decision-cards`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ sourceObservationId: 'missing', evidenceRef: 'ledger:missing', query: 'q', decisionSummary: 'summary', baselineOutcome: 'baseline', cardAssistedOutcome: 'card', reviewerVerdict: 'improved' }),
    });
    assert.equal(fabricated.status, 400);
    const card = await fetch(`${baseUrl}/api/issues/${issue.id}/decision-cards`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        sourceObservationId: observation.id,
        evidenceRef: 'ledger:real-sample',
        query: 'What decision and open risk should the next owner receive?',
        decisionSummary: 'Send the verified decision with the cited evidence before handoff.',
        baselineOutcome: 'Issue/activity references were found but the next owner lacked a concise decision.',
        cardAssistedOutcome: 'Reviewer found the bounded decision and source reference directly.',
        reviewerVerdict: 'improved',
      }),
    });
    assert.equal(card.status, 201);
    const gate = await (await fetch(`${baseUrl}/api/tool-quality/p3-gate`)).json() as any;
    assert.equal(gate.criteria.validatedDecisionCards.current, 1);
    assert.equal(gate.automaticTaskMemory.enabled, false);
  });
});
