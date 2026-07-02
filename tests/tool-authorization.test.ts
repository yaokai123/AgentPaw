import { afterEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { AgentToolExecutor } from '../src/agents/agent-tool-executor';
import { ToolManager } from '../src/tools/tool-manager';
import { authorizeToolExecution } from '../src/tools/authorization/tool-authorization';
import { Tool, ToolCall } from '../src/types/tool';

const previousEnv = { ...process.env };

function toolCall(name: string, args: unknown = {}): ToolCall {
  return {
    id: 'call-auth-1',
    type: 'function',
    function: {
      name,
      arguments: JSON.stringify(args),
    },
  };
}

function createTool(name: string, execute: Tool['execute']): Tool {
  return {
    definition: {
      name,
      description: `${name} test tool`,
      parameters: { type: 'object', properties: {} },
    },
    execute,
  };
}

describe('pre-tool authorization', () => {
  afterEach(() => {
    process.env = { ...previousEnv };
  });

  test('ToolManager denies a tool before execution and records audit evidence', async () => {
    process.env.XIAOBA_TOOL_DENY = 'execute_shell';
    process.env.XIAOBA_BASH_ALLOW_DANGEROUS = 'true';
    let called = false;
    const manager = new ToolManager('/repo', {
      tenantId: 'tenant-a',
      userId: 'user-a',
      sessionId: 'session-a',
      roleName: 'engineer-cat',
    }, [
      createTool('execute_shell', async () => {
        called = true;
        return 'should not execute';
      }),
    ]);

    const result = await manager.executeTool(toolCall('execute_shell', { command: 'echo ok' }));

    assert.equal(called, false);
    assert.equal(result.status, 'blocked');
    assert.equal(result.ok, false);
    assert.equal(result.errorCode, 'POLICY_DENIED');
    assert.equal(result.auditEvidence?.decision, 'denied');
    assert.equal(result.auditEvidence?.policyId, 'env-denylist');
    assert.equal(result.auditEvidence?.tenantId, 'tenant-a');
    assert.equal(result.auditEvidence?.userId, 'user-a');
    assert.equal(result.auditEvidence?.risk, 'high');
    assert.match(result.auditEvidence?.resourceScope || '', /^command:echo ok/);
  });

  test('AgentToolExecutor allows a tool and records allowed audit evidence', async () => {
    process.env.XIAOBA_TOOL_ALLOWLIST = 'demo';
    let called = false;
    const executor = new AgentToolExecutor([
      createTool('demo', async () => {
        called = true;
        return 'ok';
      }),
    ], '/repo', {
      tenantId: 'tenant-b',
      taskId: 'task-b',
      roleName: 'reviewer-cat',
    });

    const result = await executor.executeTool(toolCall('demo', { value: 'hello' }));

    assert.equal(called, true);
    assert.equal(result.ok, true);
    assert.equal(result.auditEvidence?.decision, 'allowed');
    assert.equal(result.auditEvidence?.policyId, 'default-allow');
    assert.equal(result.auditEvidence?.tenantId, 'tenant-b');
    assert.equal(result.auditEvidence?.taskId, 'task-b');
    assert.equal(result.auditEvidence?.roleName, 'reviewer-cat');
  });

  test('authorization audit redacts sensitive argument previews', () => {
    const decision = authorizeToolExecution({
      toolName: 'send_text',
      requestedName: 'send_text',
      args: {
        text: 'hello',
        apiKey: 'sk-secret-value',
        password: 'top-secret',
      },
      context: {
        workingDirectory: '/repo',
        conversationHistory: [],
      },
      now: new Date('2026-06-17T00:00:00.000Z'),
      env: {},
    });

    assert.equal(decision.allowed, true);
    assert.equal(decision.auditEvidence.timestamp, '2026-06-17T00:00:00.000Z');
    assert.match(decision.auditEvidence.argsPreview || '', /"apiKey":"\[redacted\]"/);
    assert.match(decision.auditEvidence.argsPreview || '', /"password":"\[redacted\]"/);
    assert.doesNotMatch(decision.auditEvidence.argsPreview || '', /sk-secret-value/);
    assert.doesNotMatch(decision.auditEvidence.argsPreview || '', /top-secret/);
  });

  test('persistent tenant policy denies tools before env fallback', () => {
    const policyPath = writePolicy({
      schema_version: 1,
      tenants: {
        'tenant-a': {
          deny: ['execute_shell'],
        },
      },
    });
    process.env.XIAOBA_TOOL_POLICY_PATH = policyPath;
    process.env.XIAOBA_TOOL_ALLOWLIST = 'execute_shell';

    const decision = authorizeToolExecution({
      toolName: 'execute_shell',
      args: { command: 'echo ok' },
      context: {
        workingDirectory: '/repo',
        conversationHistory: [],
        tenantId: 'tenant-a',
        workspaceId: 'workspace-a',
      },
      env: process.env,
    });

    assert.equal(decision.allowed, false);
    assert.equal(decision.errorCode, 'POLICY_DENIED');
    assert.equal(decision.auditEvidence.policyId, 'tenant-rbac:tenant:tenant-a:deny');
    assert.match(decision.auditEvidence.reason || '', /persistent policy/);
  });

  test('persistent tenant allowlist can allow a role-specific tool and deny others', () => {
    const policyPath = writePolicy({
      schema_version: 1,
      tenants: {
        'tenant-a': {
          allow: ['read_file'],
          roles: {
            'engineer-cat': {
              allow: ['execute_shell'],
            },
          },
        },
      },
    });
    process.env.XIAOBA_TOOL_POLICY_PATH = policyPath;

    const allowed = authorizeToolExecution({
      toolName: 'execute_shell',
      args: { command: 'npm test' },
      context: {
        workingDirectory: '/repo',
        conversationHistory: [],
        tenantId: 'tenant-a',
        roleName: 'engineer-cat',
      },
      env: process.env,
    });
    const denied = authorizeToolExecution({
      toolName: 'send_file',
      args: { file_path: 'report.md' },
      context: {
        workingDirectory: '/repo',
        conversationHistory: [],
        tenantId: 'tenant-a',
        roleName: 'engineer-cat',
      },
      env: process.env,
    });

    assert.equal(allowed.allowed, true);
    assert.equal(allowed.auditEvidence.policyId, 'tenant-rbac:role:engineer-cat:allow');
    assert.equal(denied.allowed, false);
    assert.equal(denied.auditEvidence.policyId, 'tenant-rbac:allowlist');
  });

  test('persistent user deny overrides tenant and role allow', () => {
    const policyPath = writePolicy({
      schema_version: 1,
      tenants: {
        'tenant-a': {
          allow: ['execute_shell'],
          roles: {
            'engineer-cat': { allow: ['execute_shell'] },
          },
          users: {
            'user-a': { deny: ['execute_shell'] },
          },
        },
      },
    });
    process.env.XIAOBA_TOOL_POLICY_PATH = policyPath;

    const decision = authorizeToolExecution({
      toolName: 'execute_shell',
      args: { command: 'npm test' },
      context: {
        workingDirectory: '/repo',
        conversationHistory: [],
        tenantId: 'tenant-a',
        userId: 'user-a',
        roleName: 'engineer-cat',
      },
      env: process.env,
    });

    assert.equal(decision.allowed, false);
    assert.equal(decision.auditEvidence.policyId, 'tenant-rbac:user:user-a:deny');
  });

  test('persistent ABAC resource rule can deny scoped paths', () => {
    const policyPath = writePolicy({
      schema_version: 1,
      tenants: {
        'tenant-a': {
          resources: [
            {
              id: 'block-prod-secrets',
              effect: 'deny',
              tools: ['read_file'],
              resourceIncludes: 'prod-secret',
            },
          ],
        },
      },
    });
    process.env.XIAOBA_TOOL_POLICY_PATH = policyPath;

    const decision = authorizeToolExecution({
      toolName: 'read_file',
      args: { file_path: 'config/prod-secret.env' },
      context: {
        workingDirectory: '/repo',
        conversationHistory: [],
        tenantId: 'tenant-a',
      },
      env: process.env,
    });

    assert.equal(decision.allowed, false);
    assert.equal(decision.auditEvidence.policyId, 'tenant-abac:tenant:tenant-a:block-prod-secrets');
    assert.match(decision.auditEvidence.resourceScope || '', /prod-secret/);
  });

  test('tenant user roles can inherit tool permissions and disabled users are blocked', () => {
    const policyPath = writePolicy({
      schema_version: 1,
      tenants: {
        'tenant-a': {
          roles: {
            developer: { allow: ['read_file'] },
            engineer: { inherits: ['developer'], allow: ['execute_shell'] },
          },
          users: {
            'user-a': { roles: ['engineer'] },
            'user-disabled': { status: 'disabled', roles: ['engineer'] },
          },
        },
      },
    });
    process.env.XIAOBA_TOOL_POLICY_PATH = policyPath;

    const inherited = authorizeToolExecution({
      toolName: 'read_file',
      args: { file_path: 'README.md' },
      context: {
        workingDirectory: '/repo',
        conversationHistory: [],
        tenantId: 'tenant-a',
        userId: 'user-a',
      },
      env: process.env,
    });
    const disabled = authorizeToolExecution({
      toolName: 'execute_shell',
      args: { command: 'npm test' },
      context: {
        workingDirectory: '/repo',
        conversationHistory: [],
        tenantId: 'tenant-a',
        userId: 'user-disabled',
      },
      env: process.env,
    });

    assert.equal(inherited.allowed, true);
    assert.equal(inherited.auditEvidence.policyId, 'tenant-rbac:role:developer:allow');
    assert.equal(disabled.allowed, false);
    assert.equal(disabled.auditEvidence.policyId, 'tenant-rbac:user:user-disabled:disabled');
  });

  test('resource ABAC can match action type sensitivity and workspace boundary', () => {
    const policyPath = writePolicy({
      schema_version: 1,
      tenants: {
        'tenant-a': {
          resources: [
            {
              id: 'deny-secret-read',
              effect: 'deny',
              tools: ['read_file'],
              actions: ['read'],
              resourceTypes: ['file'],
              sensitivities: ['secret'],
            },
            {
              id: 'deny-outside-workspace',
              effect: 'deny',
              tools: ['read_file'],
              resourceTypes: ['file'],
              denyOutsideWorkspace: true,
            },
          ],
        },
      },
    });
    process.env.XIAOBA_TOOL_POLICY_PATH = policyPath;

    const secret = authorizeToolExecution({
      toolName: 'read_file',
      args: { file_path: 'config/.env.production' },
      context: {
        workingDirectory: '/repo',
        conversationHistory: [],
        tenantId: 'tenant-a',
      },
      env: process.env,
    });
    const outside = authorizeToolExecution({
      toolName: 'read_file',
      args: { file_path: '/tmp/outside.txt' },
      context: {
        workingDirectory: '/repo',
        conversationHistory: [],
        tenantId: 'tenant-a',
      },
      env: process.env,
    });

    assert.equal(secret.allowed, false);
    assert.equal(secret.auditEvidence.policyId, 'tenant-abac:tenant:tenant-a:deny-secret-read');
    assert.equal(secret.auditEvidence.resourceType, 'file');
    assert.equal(secret.auditEvidence.resourceAction, 'read');
    assert.equal(secret.auditEvidence.resourceSensitivity, 'secret');
    assert.equal(outside.allowed, false);
    assert.equal(outside.auditEvidence.policyId, 'tenant-abac:tenant:tenant-a:deny-outside-workspace');
  });
});

function writePolicy(policy: unknown): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xiaoba-tool-policy-'));
  const policyPath = path.join(dir, 'tool-rbac.json');
  fs.writeFileSync(policyPath, JSON.stringify(policy, null, 2), 'utf-8');
  return policyPath;
}
