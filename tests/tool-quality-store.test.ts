import { afterEach, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { ToolQualityStore, classifyToolResult } from '../src/utils/tool-quality-store';
import { ConversationRunner } from '../src/core/conversation-runner';
import type { ToolCall, ToolDefinition, ToolExecutor, ToolResult } from '../src/types/tool';
import { CostEventStore } from '../src/utils/cost-event-store';

describe('ToolQualityStore', () => {
  let root = '';
  let previousPath: string | undefined;
  let previousEvidence: string | undefined;

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'xiaoba-tool-quality-'));
    previousPath = process.env.XIAOBA_TOOL_QUALITY_PATH;
    previousEvidence = process.env.XIAOBA_TOOL_EVIDENCE;
    delete process.env.XIAOBA_TOOL_QUALITY_PATH;
    process.env.XIAOBA_TOOL_EVIDENCE = '0';
  });

  afterEach(async () => {
    await CostEventStore.close();
    if (previousPath === undefined) delete process.env.XIAOBA_TOOL_QUALITY_PATH;
    else process.env.XIAOBA_TOOL_QUALITY_PATH = previousPath;
    if (previousEvidence === undefined) delete process.env.XIAOBA_TOOL_EVIDENCE;
    else process.env.XIAOBA_TOOL_EVIDENCE = previousEvidence;
    fs.rmSync(root, { recursive: true, force: true });
  });

  test('classifies deterministic structured failures without raw tool content', () => {
    assert.deepEqual(classifyToolResult({
      tool_call_id: 'call-1', role: 'tool', name: 'execute_shell', content: 'secret output', ok: false, status: 'blocked',
      auditEvidence: { type: 'tool_authorization', decision: 'denied', toolName: 'execute_shell', policyId: 'p', risk: 'high', timestamp: new Date().toISOString() },
    }), { outcome: 'blocked', category: 'authorization_denied', severity: 'high' });
    assert.deepEqual(classifyToolResult({
      tool_call_id: 'call-2', role: 'tool', name: 'read_file', content: 'details', ok: false, status: 'timeout', errorCode: 'TIMEOUT',
    }), { outcome: 'failure', category: 'timeout_or_unavailable', severity: 'high' });
    assert.deepEqual(classifyToolResult({
      tool_call_id: 'call-3', role: 'tool', name: 'grep', content: 'bounded Room guard', ok: false, status: 'blocked', errorCode: 'ROOM_GREP_TOO_BROAD',
    }), { outcome: 'blocked', category: 'invalid_input', severity: 'warning' });
    assert.deepEqual(classifyToolResult({
      tool_call_id: 'call-4', role: 'tool', name: 'glob', content: 'bounded Room guard', ok: false, status: 'blocked', errorCode: 'ROOM_GLOB_TOO_BROAD',
    }), { outcome: 'blocked', category: 'invalid_input', severity: 'warning' });
  });

  test('is idempotent by evidence node and persists only redacted references', () => {
    const store = new ToolQualityStore(root);
    const input = {
      result: {
        tool_call_id: 'call-1', role: 'tool' as const, name: 'read_file', content: 'API_KEY=not-stored', ok: false, status: 'failure' as const,
        errorCode: 'INVALID_INPUT', evidenceReference: { nodeId: 'node-1', rawPath: 'raw.json', ledgerPath: 'ledger.jsonl', canvasPath: 'canvas.mmd', summary: 'safe', contentChars: 18 },
      },
      identity: { tenantId: 'tenant-a', workspaceId: 'workspace-a', sessionId: 'session-a' },
      turn: 1,
    };
    const first = store.recordFromToolResult(input);
    const repeated = store.recordFromToolResult(input);
    const result = store.list({ tenantId: 'tenant-a' });

    assert.equal(first.id, repeated.id);
    assert.equal(result.total, 1);
    assert.equal(result.findings[0].category, 'invalid_input');
    assert.equal(JSON.stringify(result.findings[0]).includes('API_KEY'), false);
    assert.equal(result.findings[0].evidence.rawRef, 'raw.json');
  });

  test('observes a runner ToolResult without changing the tool result', async () => {
    process.env.XIAOBA_TOOL_QUALITY_PATH = path.join(root, 'findings.json');
    let turns = 0;
    const aiService = {
      chatStream: async () => {
        turns += 1;
        return turns === 1
          ? { content: null, toolCalls: [{ id: 'call-runner', type: 'function' as const, function: { name: 'execute_shell', arguments: '{"command":"echo secret"}' } }] }
          : { content: 'done' };
      },
    } as any;
    const executor: ToolExecutor = {
      getToolDefinitions: (): ToolDefinition[] => [{ name: 'execute_shell', description: 'run', parameters: { type: 'object', properties: {} } }],
      executeTool: async (toolCall: ToolCall): Promise<ToolResult> => ({
        tool_call_id: toolCall.id, role: 'tool', name: 'execute_shell', content: 'runtime output', ok: false, status: 'failure', errorCode: 'EXECUTION_FAILED',
      }),
    };
    const runner = new ConversationRunner(aiService, executor, {
      enableCompression: false,
      maxTurns: 2,
      toolExecutionContext: { tenantId: 'tenant-runner', sessionId: 'session-runner', taskId: 'task-runner' },
    });

    await runner.run([{ role: 'user', content: 'run' }]);

    const recorded = new ToolQualityStore(root).list({ tenantId: 'tenant-runner' });
    assert.equal(recorded.total, 1);
    assert.equal(recorded.findings[0].category, 'execution_failure');
    assert.equal(recorded.findings[0].evidence.sessionRef, 'session-runner');
    assert.equal(recorded.findings[0].identity.taskId, 'task-runner');
    assert.equal(recorded.findings[0].parameterSummary, 'keys:command');
    assert.equal(recorded.findings[0].retryCount, 0);
    assert.equal(recorded.findings[0].phase, 'conversation');
  });

  test('auto-routes high severity findings and records reviewer intervention metrics', () => {
    const store = new ToolQualityStore(root);
    const expectedGuard = store.recordFromToolResult({ result: { tool_call_id: 'guard-1', role: 'tool', name: 'grep', content: 'bounded Room guard', ok: false, status: 'blocked', errorCode: 'ROOM_GREP_TOO_BROAD' }, identity: { sessionId: 'guard-session' } });
    assert.equal(expectedGuard.severity, 'warning');
    assert.equal(store.autoRouteHighSeverity(expectedGuard.id).issueId, undefined);
    const finding = store.recordFromToolResult({ result: { tool_call_id: 'auto-1', role: 'tool', name: 'read_file', content: 'x', ok: false, status: 'failure', errorCode: 'EXECUTION_FAILED', retryCount: 1 }, identity: { sessionId: 'auto-session' } });
    const routed = store.autoRouteHighSeverity(finding.id);
    assert.ok(routed.issueId);
    store.review(routed.id, 'closed');
    const scorecard = store.scorecards().find(item => item.toolName === 'read_file');
    assert.ok(scorecard);
    assert.equal(scorecard.retryRate, 100);
    assert.equal(scorecard.reviewerInterventionRate, 100);
  });

  test('builds advisory tool scorecards from stored findings', () => {
    const store = new ToolQualityStore(root);
    const record = (id: string, ok: boolean, errorCode?: string, durationMs?: number) => store.recordFromToolResult({
      result: { tool_call_id: id, role: 'tool', name: 'execute_shell', content: 'not persisted', ok, status: ok ? 'success' : 'failure', errorCode, durationMs },
      identity: { tenantId: 'tenant-scorecard', workspaceId: 'workspace-scorecard' },
      turn: 1,
    });
    record('success-1', true, undefined, 40);
    record('failure-1', false, 'EXECUTION_FAILED', 60);
    const secondFailure = record('failure-2', false, 'EXECUTION_FAILED', 80);
    const routedIssue = 'issue-scorecard';
    store.route(secondFailure.id, routedIssue);

    const [scorecard] = store.scorecards({ tenantId: 'tenant-scorecard' });
    assert.equal(scorecard.toolName, 'execute_shell');
    assert.equal(scorecard.total, 3);
    assert.equal(scorecard.successRate, 33.33);
    assert.equal(scorecard.averageDurationMs, 60);
    assert.equal(scorecard.repeatFailures, 1);
    assert.equal(scorecard.unresolvedHighSeverity, 1);
    assert.equal(scorecard.routedFindings, 1);
  });
});
