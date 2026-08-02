import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { ExecutionRunStore } from '../src/core/execution-run-store';
import { RestrictedDagExecutor } from '../src/workflow/restricted-dag-executor';
import { RestrictedDagTemplateStore } from '../src/workflow/restricted-dag-template-store';
import { ToolExecutor, ToolResult } from '../src/types/tool';

function tools(calls: string[]): ToolExecutor {
  return {
    getToolDefinitions: () => [{ name: 'read_only', description: 'test', parameters: { type: 'object', properties: {} }, workflow: { eligible: true, sideEffect: 'none', idempotency: 'idempotent' } }],
    async executeTool(call): Promise<ToolResult> {
      calls.push(call.function.name + ':' + JSON.parse(call.function.arguments).id);
      return { tool_call_id: call.id, role: 'tool', name: call.function.name, content: 'ok', status: 'success', ok: true };
    },
  };
}

describe('RestrictedDagExecutor', () => {
  test('topologically executes declared dependencies through the restricted workflow path', async () => {
    const calls: string[] = [];
    const store = new ExecutionRunStore(fs.mkdtempSync(path.join(os.tmpdir(), 'xiaoba-dag-')));
    const executor = new RestrictedDagExecutor(tools(calls), store);
    const dag = { id: 'dag-proof', title: 'DAG proof', nodes: [
      { id: 'second', toolName: 'read_only', args: { id: 'second' }, dependsOn: ['first'] },
      { id: 'first', toolName: 'read_only', args: { id: 'first' } },
    ] };
    const run = await store.create({ source: 'workflow', title: dag.title, workflowId: dag.id });
    const completed = await executor.execute(run.runId, dag);
    assert.equal(completed.status, 'succeeded');
    assert.deepEqual(completed.completedStepIds, ['first', 'second']);
    assert.deepEqual(calls, ['read_only:first', 'read_only:second']);
  });

  test('rejects cycles before a run is started', () => {
    const executor = new RestrictedDagExecutor(tools([]), new ExecutionRunStore(fs.mkdtempSync(path.join(os.tmpdir(), 'xiaoba-dag-'))));
    assert.throws(() => executor.validate({ id: 'cycle', title: 'Cycle', nodes: [
      { id: 'a', toolName: 'read_only', args: {}, dependsOn: ['b'] },
      { id: 'b', toolName: 'read_only', args: {}, dependsOn: ['a'] },
    ] }), /cycle detected/i);
  });

  test('pauses at human approval and resumes the same run without repeating completed nodes', async () => {
    const calls: string[] = [];
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'xiaoba-dag-approval-'));
    const store = new ExecutionRunStore(root);
    const executor = new RestrictedDagExecutor(tools(calls), store);
    const dag = { id: 'approval-proof', title: 'Approval proof', nodes: [
      { id: 'first', toolName: 'read_only', args: { id: 'first' } },
      { id: 'approve', kind: 'approval' as const, message: 'Approve continuing.', dependsOn: ['first'] },
      { id: 'second', toolName: 'read_only', args: { id: 'second' }, dependsOn: ['approve'] },
    ] };
    const run = await store.create({ source: 'workflow', title: dag.title, workflowId: dag.id });
    const paused = await executor.execute(run.runId, dag);
    assert.equal(paused.status, 'paused');
    assert.equal(paused.approval?.status, 'pending');
    assert.deepEqual(calls, ['read_only:first']);
    await store.decideApproval(run.runId, { decision: 'approved', decidedBy: 'operator' });
    const completed = await executor.execute(run.runId, dag);
    assert.equal(completed.status, 'succeeded');
    assert.deepEqual(calls, ['read_only:first', 'read_only:second']);
  });

  test('persists templates separately from execution runs', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'xiaoba-dag-template-'));
    const templates = new RestrictedDagTemplateStore(root);
    const dag = { id: 'saved', title: 'Saved DAG', nodes: [{ id: 'one', toolName: 'read_only', args: {} }] };
    await templates.save({ id: dag.id, title: dag.title, dag });
    assert.equal((await templates.get('saved'))?.dag.nodes[0].id, 'one');
  });
});
