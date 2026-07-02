import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { runtimeIdentityFromSessionKey, normalizeRuntimeIdentity } from '../src/types/runtime-identity';
import { createSurfaceRuntimeIdentity } from '../src/utils/surface-runtime-identity';
import { authorizeToolExecution } from '../src/tools/authorization/tool-authorization';
import { recordToolEvidence } from '../src/utils/task-evidence-recorder';
import { ToolCall, ToolResult } from '../src/types/tool';

test('runtime identity derives local tenant/workspace/session defaults from session key', () => {
  assert.deepEqual(runtimeIdentityFromSessionKey('feishu:user-1', { roleName: 'engineer-cat' }), {
    tenantId: 'local',
    workspaceId: 'feishu',
    sessionId: 'feishu:user-1',
    roleName: 'engineer-cat',
  });

  assert.deepEqual(normalizeRuntimeIdentity({
    tenantId: ' tenant-a ',
    userId: '',
    sessionId: ' session-a ',
  }), {
    tenantId: 'tenant-a',
    sessionId: 'session-a',
  });
});

test('surface runtime identity combines entrypoint facts with enterprise env defaults', () => {
  const previousTenant = process.env.XIAOBA_TENANT_ID;
  const previousWorkspace = process.env.XIAOBA_WORKSPACE_ID;
  try {
    process.env.XIAOBA_TENANT_ID = 'tenant-env';
    process.env.XIAOBA_WORKSPACE_ID = 'workspace-env';
    assert.deepEqual(createSurfaceRuntimeIdentity({
      surface: 'feishu',
      sessionKey: 'group:chat-a',
      userId: 'ou-user',
      agentId: 'bot-a',
    }), {
      tenantId: 'tenant-env',
      workspaceId: 'workspace-env',
      userId: 'ou-user',
      agentId: 'bot-a',
      sessionId: 'group:chat-a',
    });
  } finally {
    if (previousTenant === undefined) delete process.env.XIAOBA_TENANT_ID;
    else process.env.XIAOBA_TENANT_ID = previousTenant;
    if (previousWorkspace === undefined) delete process.env.XIAOBA_WORKSPACE_ID;
    else process.env.XIAOBA_WORKSPACE_ID = previousWorkspace;
  }
});

test('authorization audit uses normalized runtime identity', () => {
  const decision = authorizeToolExecution({
    toolName: 'read_file',
    requestedName: 'Read',
    args: { file_path: 'README.md' },
    context: {
      workingDirectory: '/repo',
      conversationHistory: [],
      tenantId: 'tenant-a',
      workspaceId: 'workspace-a',
      userId: 'user-a',
      sessionId: 'session-a',
      taskId: 'task-a',
      roleName: 'engineer-cat',
    },
    now: new Date('2026-06-17T00:00:00.000Z'),
    env: {},
  });

  assert.equal(decision.auditEvidence.decision, 'allowed');
  assert.equal(decision.auditEvidence.tenantId, 'tenant-a');
  assert.equal(decision.auditEvidence.workspaceId, 'workspace-a');
  assert.equal(decision.auditEvidence.userId, 'user-a');
  assert.equal(decision.auditEvidence.sessionId, 'session-a');
  assert.equal(decision.auditEvidence.taskId, 'task-a');
  assert.equal(decision.auditEvidence.roleName, 'engineer-cat');
});

test('task evidence raw and ledger records include runtime identity', async () => {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'xiaoba-runtime-identity-'));
  const previousEnv = { ...process.env };
  try {
    process.env = {
      ...previousEnv,
      XIAOBA_EVIDENCE_BACKEND: 'filesystem',
      XIAOBA_EVIDENCE_ROOT: tempRoot,
    };

    const toolCall: ToolCall = {
      id: 'call-1',
      type: 'function',
      function: {
        name: 'read_file',
        arguments: JSON.stringify({ file_path: 'README.md' }),
      },
    };
    const result: ToolResult = {
      tool_call_id: 'call-1',
      role: 'tool',
      name: 'read_file',
      content: 'ok',
      status: 'success',
      ok: true,
    };

    const recorded = await recordToolEvidence(result, {
      sessionId: 'session-a',
      runId: 'run-a',
      identity: {
        tenantId: 'tenant-a',
        workspaceId: 'workspace-a',
        userId: 'user-a',
        taskId: 'task-a',
        roleName: 'engineer-cat',
      },
      turn: 1,
      toolCall,
    });

    assert.ok(recorded.evidenceReference);
    const rawRef = recorded.evidenceReference!.rawPath.replace(/^evidence:\/\//, '');
    const ledgerRef = recorded.evidenceReference!.ledgerPath.replace(/^evidence:\/\//, '');
    const rawPath = path.isAbsolute(rawRef) ? rawRef : path.join(tempRoot, rawRef);
    const ledgerPath = path.isAbsolute(ledgerRef) ? ledgerRef : path.join(tempRoot, ledgerRef);
    const raw = JSON.parse(fs.readFileSync(rawPath, 'utf-8'));
    const ledger = fs.readFileSync(ledgerPath, 'utf-8').trim().split('\n').map(line => JSON.parse(line));

    assert.deepEqual(raw.identity, {
      sessionId: 'session-a',
      tenantId: 'tenant-a',
      workspaceId: 'workspace-a',
      userId: 'user-a',
      taskId: 'task-a',
      roleName: 'engineer-cat',
    });
    assert.equal(ledger[0].identity.tenantId, 'tenant-a');
    assert.equal(ledger[0].identity.taskId, 'task-a');
  } finally {
    process.env = previousEnv;
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
});
