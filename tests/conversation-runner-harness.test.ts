import { describe, test } from 'node:test';
import * as assert from 'node:assert';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { ConversationRunner } from '../src/core/conversation-runner';
import type { ChatResponse, Message } from '../src/types';
import type { ToolCall, ToolDefinition, ToolExecutor, ToolResult, ToolTranscriptMode } from '../src/types/tool';

function user(content: string): Message {
  return { role: 'user', content };
}

function assistant(content: string, toolCalls?: Message['tool_calls']): Message {
  return { role: 'assistant', content, tool_calls: toolCalls };
}

function tool(name: string, content: string, toolCallId: string): Message {
  return { role: 'tool', name, content, tool_call_id: toolCallId };
}

function system(content: string): Message {
  return { role: 'system', content };
}

function createToolDefinition(
  name: string,
  options: {
    transcriptMode?: ToolTranscriptMode;
    controlMode?: 'pause_turn';
  } = {},
): ToolDefinition {
  return {
    name,
    description: `${name} tool`,
    parameters: {
      type: 'object',
      properties: {},
    },
    ...options,
  };
}

class InvalidJsonToolExecutor implements ToolExecutor {
  callCount = 0;

  getToolDefinitions(): ToolDefinition[] {
    return [createToolDefinition('demo')];
  }

  async executeTool(toolCall: ToolCall): Promise<ToolResult> {
    this.callCount += 1;
    try {
      JSON.parse(toolCall.function.arguments);
    } catch (error: any) {
      return {
        tool_call_id: toolCall.id,
        role: 'tool',
        name: toolCall.function.name,
        content: `工具参数解析错误: ${error.message}`,
        ok: false,
        errorCode: 'INVALID_TOOL_ARGUMENTS',
        retryable: false,
      };
    }
    return {
      tool_call_id: toolCall.id,
      role: 'tool',
      name: toolCall.function.name,
      content: 'ok',
      ok: true,
    };
  }
}

class TwoStepAIService {
  requests: Message[][] = [];

  async chatStream(messages: Message[]): Promise<ChatResponse> {
    this.requests.push(messages.map(message => ({ ...message })));

    if (this.requests.length === 1) {
      return {
        content: null,
        toolCalls: [
          {
            id: 'call-invalid-json',
            type: 'function',
            function: {
              name: 'demo',
              arguments: '{bad json',
            },
          },
        ],
      };
    }

    return {
      content: 'recovered',
    };
  }

  async chat(messages: Message[]): Promise<ChatResponse> {
    return this.chatStream(messages);
  }
}

class RecordingAIService {
  requests: Message[][] = [];

  async chatStream(messages: Message[]): Promise<ChatResponse> {
    this.requests.push(messages.map(message => ({ ...message })));
    return { content: 'ok' };
  }

  async chat(messages: Message[]): Promise<ChatResponse> {
    return this.chatStream(messages);
  }
}

class ReviewerDecisionRetryAIService {
  requests: Message[][] = [];

  async chatStream(messages: Message[]): Promise<ChatResponse> {
    this.requests.push(messages.map(message => ({ ...message })));
    if (this.requests.length === 1) {
      return { content: '<tool_calls><invoke name="grep"></invoke></tool_calls>' };
    }
    return { content: 'REVIEW_DECISION: ACCEPT\nPatch is complete; focused validation passed.' };
  }

  async chat(messages: Message[]): Promise<ChatResponse> {
    return this.chatStream(messages);
  }
}

class RepeatedEvidenceAIService {
  requests: Message[][] = [];

  async chatStream(messages: Message[]): Promise<ChatResponse> {
    this.requests.push(messages.map(message => ({ ...message })));
    if (this.requests.length <= 2) {
      return {
        content: null,
        toolCalls: [{
          id: `read-${this.requests.length}`,
          type: 'function',
          function: { name: 'read_file', arguments: '{}' },
        }],
      };
    }
    return { content: 'done' };
  }

  async chat(messages: Message[]): Promise<ChatResponse> {
    return this.chatStream(messages);
  }
}

class RepeatedEvidenceExecutor implements ToolExecutor {
  getToolDefinitions(): ToolDefinition[] {
    return [createToolDefinition('read_file')];
  }

  async executeTool(toolCall: ToolCall): Promise<ToolResult> {
    return {
      tool_call_id: toolCall.id,
      role: 'tool',
      name: toolCall.function.name,
      content: `same repository evidence\n${'detail '.repeat(80)}`,
      ok: true,
      status: 'success',
    };
  }
}

class ReflectionGateAIService {
  requests: Message[][] = [];
  step = 0;

  async chatStream(messages: Message[]): Promise<ChatResponse> {
    this.requests.push(messages.map(message => ({ ...message })));
    this.step += 1;
    if (this.step <= 3) {
      return {
        content: null,
        toolCalls: [{
          id: `shell-${this.step}`,
          type: 'function',
          function: { name: 'execute_shell', arguments: '{"command":"python -m pytest focused.py"}' },
        }],
      };
    }
    if (this.step === 4) {
      return {
        content: null,
        toolCalls: [{
          id: 'premature-edit',
          type: 'function',
          function: { name: 'edit_file', arguments: '{}' },
        }],
      };
    }
    if (this.step === 5) {
      return {
        content: null,
        toolCalls: [{
          id: 'reflection',
          type: 'function',
          function: {
            name: 'write_reflection',
            arguments: JSON.stringify({
              reflection: 'The three failures show that I kept invoking the same unavailable test entrypoint without checking the repository runner. The revised root cause is an invalid validation command rather than proof that the source edit is wrong. I will stop editing, use the repository-specific focused runner already provided in context, and compare the exact assertion output before choosing a new source change.',
            }),
          },
        }],
      };
    }
    return { content: 'strategy reset complete' };
  }

  async chat(messages: Message[]): Promise<ChatResponse> {
    return this.chatStream(messages);
  }
}

class ReflectionGateExecutor implements ToolExecutor {
  calls: string[] = [];

  getToolDefinitions(): ToolDefinition[] {
    return [
      createToolDefinition('execute_shell'),
      createToolDefinition('edit_file'),
    ];
  }

  async executeTool(toolCall: ToolCall): Promise<ToolResult> {
    this.calls.push(toolCall.function.name);
    if (toolCall.function.name === 'execute_shell') {
      return {
        tool_call_id: toolCall.id,
        role: 'tool',
        name: toolCall.function.name,
        content: 'focused test failed',
        ok: false,
        status: 'failure',
        errorCode: 'COMMAND_FAILED',
      };
    }
    return {
      tool_call_id: toolCall.id,
      role: 'tool',
      name: toolCall.function.name,
      content: 'Reflection recorded (340 characters).',
      ok: true,
      status: 'success',
    };
  }
}

class PauseAfterFirstToolAIService {
  requests: Message[][] = [];

  async chatStream(messages: Message[]): Promise<ChatResponse> {
    this.requests.push(messages.map(message => ({ ...message })));
    return {
      content: null,
      toolCalls: [
        { id: 'pause-call', type: 'function', function: { name: 'pause_tool', arguments: '{}' } },
        { id: 'later-call', type: 'function', function: { name: 'demo', arguments: '{}' } },
      ],
    };
  }

  async chat(messages: Message[]): Promise<ChatResponse> {
    return this.chatStream(messages);
  }
}

class PauseToolExecutor implements ToolExecutor {
  callNames: string[] = [];

  getToolDefinitions(): ToolDefinition[] {
    return [
      createToolDefinition('pause_tool', { controlMode: 'pause_turn' }),
      createToolDefinition('demo'),
    ];
  }

  async executeTool(toolCall: ToolCall): Promise<ToolResult> {
    this.callNames.push(toolCall.function.name);
    return {
      tool_call_id: toolCall.id,
      role: 'tool',
      name: toolCall.function.name,
      content: `${toolCall.function.name} done`,
      ok: true,
      controlSignal: toolCall.function.name === 'pause_tool' ? 'pause_turn' : undefined,
    };
  }
}

class SuppressedToolAIService {
  requests: Message[][] = [];

  async chatStream(messages: Message[]): Promise<ChatResponse> {
    this.requests.push(messages.map(message => ({ ...message })));
    if (this.requests.length === 1) {
      return {
        content: null,
        toolCalls: [
          { id: 'suppressed-call', type: 'function', function: { name: 'quiet_tool', arguments: '{}' } },
        ],
      };
    }
    return { content: 'after suppress' };
  }

  async chat(messages: Message[]): Promise<ChatResponse> {
    return this.chatStream(messages);
  }
}

class SuppressedToolExecutor implements ToolExecutor {
  getToolDefinitions(): ToolDefinition[] {
    return [createToolDefinition('quiet_tool', { transcriptMode: 'suppress' })];
  }

  async executeTool(toolCall: ToolCall): Promise<ToolResult> {
    return {
      tool_call_id: toolCall.id,
      role: 'tool',
      name: toolCall.function.name,
      content: 'quiet ok',
      ok: true,
    };
  }
}

function assertValidToolTranscript(messages: Message[]): void {
  let pendingToolCallIds: Set<string> | null = null;

  for (const message of messages.filter(msg => msg.role !== 'system')) {
    if (message.role === 'assistant' && message.tool_calls?.length) {
      assert.strictEqual(pendingToolCallIds, null, 'previous assistant tool calls were not completed');
      pendingToolCallIds = new Set(message.tool_calls.map(toolCall => toolCall.id));
      continue;
    }

    if (message.role === 'tool') {
      assert.ok(pendingToolCallIds, `orphan tool message ${message.name || ''}`);
      assert.ok(message.tool_call_id, 'tool message missing tool_call_id');
      assert.ok(pendingToolCallIds!.has(message.tool_call_id!), `unexpected tool_call_id ${message.tool_call_id}`);
      pendingToolCallIds!.delete(message.tool_call_id!);
      if (pendingToolCallIds!.size === 0) {
        pendingToolCallIds = null;
      }
      continue;
    }

    assert.strictEqual(pendingToolCallIds, null, 'non-tool message appeared before all tool results');
  }

  assert.strictEqual(pendingToolCallIds, null, 'assistant tool calls were left without tool results');
}

describe('ConversationRunner harness safeguards', () => {
  test('requires reflection after three consecutive SWE-bench shell failures', async () => {
    const aiService = new ReflectionGateAIService();
    const executor = new ReflectionGateExecutor();
    const observedErrors: Array<string | undefined> = [];
    const runner = new ConversationRunner(aiService as any, executor, {
      enableCompression: false,
      maxTurns: 6,
      initialSkillName: 'swebench-solver',
    });

    const result = await runner.run([user('fix the focused regression')], {
      onToolResult: (_name, _id, toolResult) => observedErrors.push(toolResult.errorCode),
    });

    assert.strictEqual(result.response, 'strategy reset complete');
    assert.deepStrictEqual(executor.calls, [
      'execute_shell',
      'execute_shell',
      'execute_shell',
    ]);
    assert.ok(observedErrors.includes('REFLECTION_REQUIRED'));
    assert.ok(aiService.requests.some(request => request.some(message =>
      typeof message.content === 'string'
      && message.content.includes('Three consecutive executed shell commands failed'))));
    assert.ok(aiService.requests.some(request => request.some(message =>
      typeof message.content === 'string'
      && message.content.includes('focused test failed'))));
  });

  test('does not count policy-blocked shell actions toward the reflection gate', () => {
    const runner = new ConversationRunner({} as any, new InvalidJsonToolExecutor(), {
      enableCompression: false,
      maxTurns: 6,
      initialSkillName: 'swebench-solver',
    });

    assert.strictEqual((runner as any).isCountableSwebenchShellFailure({
      status: 'blocked',
      errorCode: 'VALIDATION_COMMAND_REQUIRED',
    }), false);
    assert.strictEqual((runner as any).isCountableSwebenchShellFailure({
      status: 'failure',
      errorCode: 'COMMAND_FAILED',
    }), true);
  });
  test('SWE-bench reviewer reserves a tool-free final decision turn', () => {
    const runner = new ConversationRunner({} as any, new InvalidJsonToolExecutor(), {
      enableCompression: false,
      maxTurns: 12,
    });
    (runner as any).activeSkillName = 'swebench-reviewer';
    const tools = [
      createToolDefinition('read_file'),
      createToolDefinition('grep'),
      createToolDefinition('edit_file'),
      createToolDefinition('write_file'),
      createToolDefinition('execute_shell'),
    ];

    assert.deepStrictEqual(
      (runner as any).selectActiveTools(tools, 4).map((item: ToolDefinition) => item.name),
      ['read_file', 'grep', 'edit_file', 'write_file', 'execute_shell'],
    );
    assert.deepStrictEqual(
      (runner as any).selectActiveTools(tools, 9).map((item: ToolDefinition) => item.name),
      ['read_file', 'grep', 'edit_file', 'write_file', 'execute_shell'],
    );
    assert.deepStrictEqual(
      (runner as any).selectActiveTools(tools, 10).map((item: ToolDefinition) => item.name),
      ['edit_file', 'write_file', 'execute_shell'],
    );
    assert.deepStrictEqual(
      (runner as any).selectActiveTools(tools, 11).map((item: ToolDefinition) => item.name),
      ['execute_shell'],
    );
    assert.deepStrictEqual((runner as any).selectActiveTools(tools, 12), []);
  });

  test('SWE-bench solver and recovery enforce hard edit deadlines', () => {
    const runner = new ConversationRunner({} as any, new InvalidJsonToolExecutor(), {
      enableCompression: false,
      maxTurns: 16,
    });
    const tools = [
      createToolDefinition('read_file'),
      createToolDefinition('grep'),
      createToolDefinition('glob'),
      createToolDefinition('edit_file'),
      createToolDefinition('write_file'),
      createToolDefinition('execute_shell'),
    ];

    (runner as any).activeSkillName = 'swebench-solver';
    assert.deepStrictEqual(
      (runner as any).selectActiveTools(tools, 10).map((item: ToolDefinition) => item.name),
      ['read_file', 'grep', 'glob', 'edit_file', 'write_file', 'execute_shell'],
    );
    assert.deepStrictEqual(
      (runner as any).selectActiveTools(tools, 11).map((item: ToolDefinition) => item.name),
      ['edit_file', 'write_file', 'execute_shell'],
    );
    assert.deepStrictEqual(
      (runner as any).selectActiveTools(tools, 15).map((item: ToolDefinition) => item.name),
      ['execute_shell'],
    );
    assert.deepStrictEqual(
      (runner as any).selectActiveTools(tools, 16).map((item: ToolDefinition) => item.name),
      [],
    );

    (runner as any).maxTurns = 8;
    (runner as any).activeSkillName = 'swebench-recovery';
    assert.deepStrictEqual(
      (runner as any).selectActiveTools(tools, 1).map((item: ToolDefinition) => item.name),
      ['edit_file', 'write_file', 'execute_shell'],
    );
    assert.deepStrictEqual(
      (runner as any).selectActiveTools(tools, 3).map((item: ToolDefinition) => item.name),
      ['edit_file', 'write_file', 'execute_shell'],
    );
    assert.deepStrictEqual(
      (runner as any).selectActiveTools(tools, 7).map((item: ToolDefinition) => item.name),
      ['execute_shell'],
    );
    assert.deepStrictEqual(
      (runner as any).selectActiveTools(tools, 8).map((item: ToolDefinition) => item.name),
      [],
    );
    assert.match(
      String((runner as any).buildSkillBudgetHint(1, false)?.content),
      /Do not investigate/,
    );
    assert.strictEqual(
      (runner as any).requiresInitialSwebenchEdit('execute_shell', false),
      true,
    );
    assert.strictEqual(
      (runner as any).requiresInitialSwebenchEdit('edit_file', false),
      false,
    );
    assert.strictEqual(
      (runner as any).requiresInitialSwebenchEdit('execute_shell', true),
      false,
    );

    (runner as any).activeSkillName = 'swebench-corrector';
    assert.deepStrictEqual(
      (runner as any).selectActiveTools(tools, 1).map((item: ToolDefinition) => item.name),
      ['edit_file', 'write_file', 'execute_shell'],
    );
    assert.deepStrictEqual(
      (runner as any).selectActiveTools(tools, 7).map((item: ToolDefinition) => item.name),
      ['execute_shell'],
    );
    assert.match(
      String((runner as any).buildSkillBudgetHint(1, false)?.content),
      /Do not investigate/,
    );
  });

  test('adaptive six-turn SWE-bench review preserves a two-turn closing window', () => {
    const runner = new ConversationRunner({} as any, new InvalidJsonToolExecutor(), {
      enableCompression: false,
      maxTurns: 6,
      initialSkillName: 'swebench-reviewer',
    });
    const tools = [
      createToolDefinition('read_file'),
      createToolDefinition('grep'),
      createToolDefinition('edit_file'),
      createToolDefinition('write_file'),
      createToolDefinition('execute_shell'),
    ];

    assert.deepStrictEqual(
      (runner as any).selectActiveTools(tools, 3).map((item: ToolDefinition) => item.name),
      ['read_file', 'grep', 'edit_file', 'write_file', 'execute_shell'],
    );
    assert.deepStrictEqual(
      (runner as any).selectActiveTools(tools, 4).map((item: ToolDefinition) => item.name),
      ['edit_file', 'write_file', 'execute_shell'],
    );
    assert.deepStrictEqual(
      (runner as any).selectActiveTools(tools, 5).map((item: ToolDefinition) => item.name),
      ['execute_shell'],
    );
    assert.deepStrictEqual((runner as any).selectActiveTools(tools, 6), []);
    assert.match(
      String((runner as any).buildSkillBudgetHint(4, true)?.content),
      /Turn 6 is the tool-free final decision/,
    );
  });

  test('SWE-bench provider transcript references repeated evidence after first use', async () => {
    const aiService = new RepeatedEvidenceAIService();
    const runner = new ConversationRunner(
      aiService as any,
      new RepeatedEvidenceExecutor(),
      {
        enableCompression: false,
        maxTurns: 4,
        initialSkillName: 'swebench-solver',
      },
    );

    await runner.run([user('inspect the same focused evidence twice')]);

    const thirdRequestTools = aiService.requests[2].filter(message => message.role === 'tool');
    assert.strictEqual(thirdRequestTools.length, 2);
    assert.match(String(thirdRequestTools[0].content), /same repository evidence/);
    assert.match(String(thirdRequestTools[1].content), /tool_result_repeated/);
  });

  test('SWE-bench skills expose only repository coding tools', () => {
    const runner = new ConversationRunner({} as any, new InvalidJsonToolExecutor(), {
      enableCompression: false,
    });
    (runner as any).activeSkillName = 'swebench-solver';
    const tools = [
      createToolDefinition('read_file'),
      createToolDefinition('grep'),
      createToolDefinition('glob'),
      createToolDefinition('edit_file'),
      createToolDefinition('write_file'),
      createToolDefinition('execute_shell'),
      createToolDefinition('send_text'),
      createToolDefinition('spawn_subagent'),
      createToolDefinition('skill'),
    ];

    assert.deepStrictEqual(
      (runner as any).selectActiveTools(tools, 1).map((item: ToolDefinition) => item.name),
      ['read_file', 'grep', 'glob', 'edit_file', 'write_file', 'execute_shell'],
    );
  });

  test('late SWE-bench phases accept validation but reject exploration', () => {
    const runner = new ConversationRunner({} as any, new InvalidJsonToolExecutor(), {
      enableCompression: false,
    });

    assert.strictEqual(
      (runner as any).isFocusedValidationCommand({ command: 'python -m pytest tests/test_demo.py -q' }),
      true,
    );
    assert.strictEqual(
      (runner as any).isFocusedValidationCommand({ command: 'cd repo && python test_fix.py' }),
      true,
    );
    assert.strictEqual(
      (runner as any).isFocusedValidationCommand({ command: 'python -c "print(1 + 1)"' }),
      false,
    );
    (runner as any).activeSkillName = 'swebench-corrector';
    assert.strictEqual(
      (runner as any).isFocusedValidationCommand({ command: 'python -c "print(1 + 1)"' }),
      true,
    );
    assert.strictEqual(
      (runner as any).isFocusedValidationCommand({
        command: 'python -m py_compile django/utils/autoreload.py',
      }),
      true,
    );
    assert.strictEqual(
      (runner as any).isFocusedValidationCommand({ command: 'git diff && rg TODO src' }),
      false,
    );
    assert.strictEqual(
      (runner as any).isFocusedValidationCommand({ command: 'python -c "print(open(\"src/a.py\").read())"' }),
      false,
    );
    assert.strictEqual(
      (runner as any).hasIntactValidationOutput({
        command: 'python tests/runtests.py staticfiles_tests 2>&1',
      }),
      true,
    );
    assert.strictEqual(
      (runner as any).hasIntactValidationOutput({
        command: 'python -c "print(len(result) > 0)"',
      }),
      true,
    );
    assert.strictEqual(
      (runner as any).hasIntactValidationOutput({
        command: 'python tests/runtests.py staticfiles_tests | findstr OK',
      }),
      false,
    );
    assert.strictEqual(
      (runner as any).hasIntactValidationOutput({
        command: 'python tests/runtests.py staticfiles_tests > result.txt',
      }),
      false,
    );
    assert.strictEqual(
      (runner as any).isSwebenchEnvironmentMutation({
        command: 'python -m pip install -e .',
      }),
      true,
    );
    assert.strictEqual(
      (runner as any).isSwebenchEnvironmentMutation({
        command: 'python -m pytest tests/test_demo.py',
      }),
      false,
    );
  });

  test('Django source checkouts require the repository test runner', () => {
    const workspace = mkdtempSync(path.join(tmpdir(), 'xiaoba-django-runner-'));
    try {
      mkdirSync(path.join(workspace, 'django'), { recursive: true });
      mkdirSync(path.join(workspace, 'tests'), { recursive: true });
      writeFileSync(path.join(workspace, 'tests', 'runtests.py'), 'print("OK")\n');
      const runner = new ConversationRunner({} as any, new InvalidJsonToolExecutor(), {
        enableCompression: false,
        initialSkillName: 'swebench-solver',
        toolExecutionContext: { workingDirectory: workspace },
      });

      assert.strictEqual(
        (runner as any).requiresDjangoRepositoryRunner({
          command: 'python -m pytest tests/test_demo.py -q',
        }),
        true,
      );
      assert.strictEqual(
        (runner as any).requiresDjangoRepositoryRunner({
          command: 'python tests/runtests.py auth_tests',
        }),
        false,
      );
      assert.strictEqual((runner as any).isCountableSwebenchShellFailure({
        status: 'blocked',
        errorCode: 'DJANGO_REPOSITORY_RUNNER_REQUIRED',
      }), false);
    } finally {
      rmSync(workspace, { recursive: true, force: true });
    }
  });

  test('SWE-bench rejects auxiliary inspection scripts but permits normal source paths', () => {
    const runner = new ConversationRunner({} as any, new InvalidJsonToolExecutor(), {
      enableCompression: false,
      initialSkillName: 'swebench-recovery',
    });

    assert.strictEqual(
      (runner as any).isAuxiliarySwebenchWrite({ file_path: 'D:\\repo\\_read_files.py' }),
      true,
    );
    assert.strictEqual(
      (runner as any).isAuxiliarySwebenchWrite({ file_path: 'D:\\repo\\django\\utils\\autoreload.py' }),
      false,
    );
  });

  test('SWE-bench reviewer retries malformed tool markup and closes with a decision', async () => {
    const aiService = new ReviewerDecisionRetryAIService();
    const runner = new ConversationRunner(aiService as any, new InvalidJsonToolExecutor(), {
      enableCompression: false,
      maxTurns: 2,
      initialSkillName: 'swebench-reviewer',
    });

    const result = await runner.run([user('review the existing patch')]);

    assert.match(result.response, /^REVIEW_DECISION: ACCEPT/);
    assert.strictEqual(aiService.requests.length, 2);
    assert.ok(aiService.requests[1].some(message =>
      message.role === 'system'
      && String(message.content).includes('did not contain the required reviewer decision'),
    ));
  });

  test('bad tool JSON is returned as a tool error instead of aborting the run', async () => {
    const aiService = new TwoStepAIService();
    const executor = new InvalidJsonToolExecutor();
    const runner = new ConversationRunner(aiService as any, executor, {
      enableCompression: false,
    });
    const toolStarts: unknown[] = [];

    const result = await runner.run([user('call demo with malformed args')], {
      onToolStart: (_name, _id, input) => {
        toolStarts.push(input);
      },
    });

    assert.strictEqual(result.response, 'recovered');
    assert.strictEqual(executor.callCount, 1);
    assert.strictEqual(aiService.requests.length, 2);
    assert.deepStrictEqual(toolStarts, [{ _invalidJson: true, raw: '{bad json' }]);
    assert.ok(result.newMessages.some(message =>
      message.role === 'tool'
      && message.name === 'demo'
      && String(message.content).includes('工具参数解析错误')
      && message.errorCode === undefined,
    ));
    assert.ok(aiService.requests[1].some(message =>
      message.role === 'tool'
      && message.name === 'demo'
      && String(message.content).includes('工具参数解析错误')
    ));
  });

  test('hard trimming keeps provider-visible tool transcripts well paired', () => {
    const runner = new ConversationRunner({} as any, new InvalidJsonToolExecutor(), {
      enableCompression: false,
    });
    const messages: Message[] = [
      system('base'),
      user('first'),
      assistant('', [
        { id: 'call-1', type: 'function', function: { name: 'demo', arguments: '{"a":1}' } },
        { id: 'call-2', type: 'function', function: { name: 'demo', arguments: '{"b":2}' } },
      ]),
      tool('demo', 'result 1', 'call-1'),
      tool('demo', 'result 2', 'call-2'),
      user('u2'),
      assistant('a2'),
      user('u3'),
      assistant('a3'),
      user('u4'),
      assistant('a4'),
      user('u5'),
      assistant('a5'),
    ];

    const trimmed = (runner as any).hardTrimMessages(messages, 100000) as Message[];

    assertValidToolTranscript(trimmed);
    assert.ok(trimmed.some(message =>
      message.role === 'assistant'
      && message.tool_calls?.some(toolCall => toolCall.id === 'call-1')
    ));
    assert.ok(trimmed.some(message => message.role === 'tool' && message.tool_call_id === 'call-2'));
  });

  test('historical orphan and incomplete tool transcripts are sanitized before provider requests', async () => {
    const aiService = new RecordingAIService();
    const runner = new ConversationRunner(aiService as any, new InvalidJsonToolExecutor(), {
      enableCompression: false,
    });
    const messages: Message[] = [
      system('base'),
      tool('demo', 'orphan result', 'orphan-call'),
      assistant('', [
        { id: 'missing-result', type: 'function', function: { name: 'demo', arguments: '{}' } },
      ]),
      user('continue'),
    ];

    await runner.run(messages);

    assert.strictEqual(aiService.requests.length, 1);
    assertValidToolTranscript(aiService.requests[0]);
    assert.ok(!aiService.requests[0].some(message => message.role === 'tool'));
    assert.ok(!aiService.requests[0].some(message =>
      message.role === 'assistant' && message.tool_calls?.some(toolCall => toolCall.id === 'missing-result')
    ));
    assertValidToolTranscript(messages);
  });

  test('pause_turn after a partial multi-tool response only records executed tool calls', async () => {
    const aiService = new PauseAfterFirstToolAIService();
    const executor = new PauseToolExecutor();
    const runner = new ConversationRunner(aiService as any, executor, {
      enableCompression: false,
    });

    const result = await runner.run([user('pause after first tool')]);

    assert.strictEqual(result.finalResponseVisible, false);
    assert.deepStrictEqual(executor.callNames, ['pause_tool']);
    assertValidToolTranscript(result.messages);
    const assistantWithTools = result.newMessages.find(message =>
      message.role === 'assistant' && message.tool_calls?.length
    );
    assert.deepStrictEqual(
      assistantWithTools?.tool_calls?.map(toolCall => toolCall.id),
      ['pause-call'],
    );
    assert.ok(!result.newMessages.some(message =>
      message.role === 'assistant' && message.tool_calls?.some(toolCall => toolCall.id === 'later-call')
    ));
  });

  test('successful suppress transcript tools do not leave dangling assistant tool calls', async () => {
    const aiService = new SuppressedToolAIService();
    const runner = new ConversationRunner(aiService as any, new SuppressedToolExecutor(), {
      enableCompression: false,
    });

    const result = await runner.run([user('run quiet tool')]);

    assert.strictEqual(result.response, 'after suppress');
    assert.strictEqual(aiService.requests.length, 2);
    assertValidToolTranscript(result.messages);
    assert.ok(!result.newMessages.some(message => message.role === 'tool' && message.name === 'quiet_tool'));
    assert.ok(!result.newMessages.some(message =>
      message.role === 'assistant' && message.tool_calls?.some(toolCall => toolCall.id === 'suppressed-call')
    ));
  });

  test('duplicate historical tool call ids are normalized before provider requests', async () => {
    const aiService = new RecordingAIService();
    const runner = new ConversationRunner(aiService as any, new InvalidJsonToolExecutor(), {
      enableCompression: false,
    });
    const messages: Message[] = [
      user('dedupe'),
      assistant('', [
        { id: 'dup-call', type: 'function', function: { name: 'demo', arguments: '{"first":true}' } },
        { id: 'dup-call', type: 'function', function: { name: 'demo', arguments: '{"second":true}' } },
      ]),
      tool('demo', 'single result', 'dup-call'),
      user('continue'),
    ];

    await runner.run(messages);

    assertValidToolTranscript(aiService.requests[0]);
    const assistantWithTools = aiService.requests[0].find(message =>
      message.role === 'assistant' && message.tool_calls?.length
    );
    assert.deepStrictEqual(
      assistantWithTools?.tool_calls?.map(toolCall => toolCall.id),
      ['dup-call'],
    );
  });
});
