import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { ExecutionRunStore } from '../src/core/execution-run-store';
import { RestrictedWorkflowExecutor } from '../src/workflow/restricted-workflow-executor';
import { ToolExecutor, ToolResult } from '../src/types/tool';

describe('RestrictedWorkflowExecutor', () => {
  test('checkpoints after a completed idempotent tool and resumes without replaying it', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'xiaoba-workflow-'));
    let calls = 0;
    const tools: ToolExecutor = {
      getToolDefinitions: () => [{
        name: 'read_only', description: 'test', parameters: { type: 'object', properties: {} },
        workflow: { eligible: true, sideEffect: 'none', idempotency: 'idempotent' },
      }],
      async executeTool(call): Promise<ToolResult> {
        calls += 1;
        return { tool_call_id: call.id, role: 'tool', name: call.function.name, content: 'ok', status: 'success', ok: true };
      },
    };
    const store = new ExecutionRunStore(root);
    const run = await store.create({ source: 'workflow', title: 'checkpoint proof' });
    const executor = new RestrictedWorkflowExecutor(tools, store);
    const workflow = {
      id: 'proof', title: 'Proof', steps: [
        { id: 'first', toolName: 'read_only', args: {}, checkpointAfter: true },
        { id: 'second', toolName: 'read_only', args: {} },
      ],
    };

    const paused = await executor.execute(run.runId, workflow);
    assert.equal(paused.status, 'paused');
    assert.deepEqual(paused.completedStepIds, ['first']);
    assert.equal(paused.checkpoint?.nextStepId, 'second');
    const completed = await executor.execute(run.runId, workflow);
    assert.equal(completed.status, 'succeeded');
    assert.deepEqual(completed.completedStepIds, ['first', 'second']);
    assert.equal(calls, 2);
  });

  test('rejects tools that were not explicitly marked workflow eligible', () => {
    const tools: ToolExecutor = {
      getToolDefinitions: () => [{ name: 'unsafe', description: 'test', parameters: { type: 'object', properties: {} } }],
      async executeTool(): Promise<ToolResult> { throw new Error('not reached'); },
    };
    const executor = new RestrictedWorkflowExecutor(tools, new ExecutionRunStore(fs.mkdtempSync(path.join(os.tmpdir(), 'xiaoba-workflow-'))));
    assert.throws(() => executor.validate({ id: 'bad', title: 'Bad', steps: [{ id: 'one', toolName: 'unsafe', args: {} }] }), /not workflow-eligible/);
  });
});
