import { describe, test } from 'node:test';
import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { AgentToolExecutor } from '../src/agents/agent-tool-executor';
import { Tool, ToolCall, ToolExecutionContext } from '../src/types/tool';

function createToolCall(name: string, args: string = '{}'): ToolCall {
  return {
    id: 'call-1',
    type: 'function',
    function: {
      name,
      arguments: args,
    },
  };
}

function createTool(
  name: string,
  execute: Tool['execute'],
  controlMode?: 'pause_turn',
): Tool {
  return {
    definition: {
      name,
      description: `${name} tool`,
      parameters: {
        type: 'object',
        properties: {},
      },
      ...(controlMode ? { controlMode } : {}),
    },
    execute,
  };
}

describe('AgentToolExecutor', () => {
  test('returns tool definitions from wrapped tools', () => {
    const executor = new AgentToolExecutor([
      createTool('alpha', async () => 'ok'),
      createTool('beta', async () => 'ok'),
    ], '/workspace');

    assert.deepStrictEqual(
      executor.getToolDefinitions().map(tool => tool.name),
      ['alpha', 'beta'],
    );
  });

  test('normalizes Claude-style shell aliases and merges execution context', async () => {
    let receivedArgs: unknown;
    let receivedContext: ToolExecutionContext | undefined;
    const executor = new AgentToolExecutor([
      createTool('execute_shell', async (args, context) => {
        receivedArgs = args;
        receivedContext = context;
        return `ran ${(args as { command: string }).command}`;
      }),
    ], '/repo', {
      sessionId: 'base-session',
      surface: 'agent',
    });

    const result = await executor.executeTool(
      createToolCall('Bash', JSON.stringify({ command: 'pwd' })),
      [{ role: 'user', content: 'hello' }],
      { sessionId: 'override-session', activeSkillName: 'demo-skill' },
    );

    assert.strictEqual(result.ok, true);
    assert.strictEqual(result.name, 'Bash');
    assert.strictEqual(result.content, 'ran pwd');
    assert.deepStrictEqual(receivedArgs, { command: 'pwd' });
    assert.strictEqual(receivedContext?.workingDirectory, '/repo');
    assert.strictEqual(receivedContext?.sessionId, 'override-session');
    assert.strictEqual(receivedContext?.surface, 'agent');
    assert.strictEqual(receivedContext?.activeSkillName, 'demo-skill');
    assert.deepStrictEqual(receivedContext?.conversationHistory, [{ role: 'user', content: 'hello' }]);
  });

  test('reports missing tools without throwing', async () => {
    const executor = new AgentToolExecutor([], '/repo');

    const result = await executor.executeTool(createToolCall('missing_tool'));

    assert.strictEqual(result.ok, false);
    assert.strictEqual(result.errorCode, 'TOOL_NOT_FOUND');
    assert.strictEqual(result.retryable, false);
    assert.match(String(result.content), /missing_tool/);
  });

  test('reports invalid JSON arguments before executing the tool', async () => {
    let called = false;
    const executor = new AgentToolExecutor([
      createTool('demo', async () => {
        called = true;
        return 'should not run';
      }),
    ], '/repo');

    const result = await executor.executeTool(createToolCall('demo', '{bad json'));

    assert.strictEqual(called, false);
    assert.strictEqual(result.ok, false);
    assert.strictEqual(result.errorCode, 'INVALID_TOOL_ARGUMENTS');
    assert.strictEqual(result.retryable, false);
  });

  test('wraps tool exceptions as non-retryable execution errors', async () => {
    const executor = new AgentToolExecutor([
      createTool('explode', async () => {
        throw new Error('boom');
      }),
    ], '/repo');

    const result = await executor.executeTool(createToolCall('explode'));

    assert.strictEqual(result.ok, false);
    assert.strictEqual(result.errorCode, 'TOOL_EXECUTION_ERROR');
    assert.strictEqual(result.retryable, false);
    assert.match(String(result.content), /boom/);
  });

  test('propagates pause_turn control mode on success', async () => {
    const executor = new AgentToolExecutor([
      createTool('pause', async () => 'paused', 'pause_turn'),
    ], '/repo');

    const result = await executor.executeTool(createToolCall('pause'));

    assert.strictEqual(result.ok, true);
    assert.strictEqual(result.controlSignal, 'pause_turn');
  });

  test('adds structured delivery evidence for outbound text tools', async () => {
    const sent: Array<{ chatId: string; text: string }> = [];
    const executor = new AgentToolExecutor([
      createTool('send_text', async (args, context) => {
        await context.channel?.reply(context.channel.chatId, (args as { text: string }).text);
        return 'sent';
      }),
    ], '/repo', {
      surface: 'pet',
      channel: {
        chatId: 'pet-session-123',
        reply: async (chatId, text) => {
          sent.push({ chatId, text });
        },
        sendFile: async () => {},
      },
    });

    const result = await executor.executeTool(
      createToolCall('send_text', JSON.stringify({ text: 'hello structured evidence' })),
    );

    assert.strictEqual(result.status, 'success');
    assert.deepStrictEqual(sent, [{ chatId: 'pet-session-123', text: 'hello structured evidence' }]);
    assert.deepStrictEqual(result.deliveryEvidence, [
      {
        type: 'text',
        status: 'sent',
        surface: 'pet',
        chatId: 'pet-session-123',
        textPreview: 'hello structured evidence',
        textLength: 25,
      },
    ]);
    assert.equal(result.deliveryReceipt?.status, 'accepted');
    assert.equal(result.deliveryReceipt?.type, 'text');
    assert.ok(result.deliveryReceipt?.receiptId);
  });

  test('adds a hashable file DeliveryReceipt after a channel accepts the file', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'xiaoba-delivery-'));
    const filePath = path.join(root, 'report.txt');
    fs.writeFileSync(filePath, 'delivery evidence');
    try {
      const executor = new AgentToolExecutor([
        createTool('send_file', async (args, context) => {
          await context.channel?.sendFile(context.channel.chatId, (args as any).file_path, (args as any).file_name);
          return 'sent';
        }),
      ], root, {
        surface: 'feishu',
        channel: { chatId: 'chat-123', reply: async () => {}, sendFile: async () => {} },
      });
      const result = await executor.executeTool(createToolCall('send_file', JSON.stringify({ file_path: filePath, file_name: 'report.txt' })));
      assert.equal(result.deliveryReceipt?.status, 'accepted');
      assert.equal(result.deliveryReceipt?.fileName, 'report.txt');
      assert.equal(result.deliveryReceipt?.fileSizeBytes, 17);
      assert.match(result.deliveryReceipt?.sha256 || '', /^[a-f0-9]{64}$/);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});
