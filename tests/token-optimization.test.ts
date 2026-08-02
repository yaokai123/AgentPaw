import { describe, test, beforeEach, afterEach } from 'node:test';
import * as assert from 'node:assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { ContextCompressor } from '../src/core/context-compressor';
import { ConversationRunner } from '../src/core/conversation-runner';
import {
  estimateMessagesTokens,
  estimatePromptTokenBreakdown,
  estimateTokens,
} from '../src/core/token-estimator';
import { compactToolResultForTranscript } from '../src/core/tool-result-compactor';
import { selectToolSchemas } from '../src/core/tool-schema-selector';
import { Metrics } from '../src/utils/metrics';
import { CostEventStore } from '../src/utils/cost-event-store';
import type { Message } from '../src/types';
import type { ToolDefinition, ToolResult } from '../src/types/tool';
import type { ToolCall, ToolExecutor } from '../src/types/tool';
import { PromptManager } from '../src/utils/prompt-manager';

function result(content: string, overrides: Partial<ToolResult> = {}): ToolResult {
  return {
    tool_call_id: 'call-1',
    role: 'tool',
    name: 'execute_shell',
    content,
    ok: true,
    status: 'success',
    ...overrides,
  };
}

function tool(name: string): ToolDefinition {
  return {
    name,
    description: `${name} tool with a deliberately descriptive provider schema`,
    parameters: {
      type: 'object',
      properties: {
        input: { type: 'string', description: 'Focused input for the operation.' },
      },
    },
  };
}

describe('token optimization contracts', () => {
  let originalEvidenceRoot: string | undefined;
  let originalToolEvidence: string | undefined;
  let originalCostBackend: string | undefined;
  let originalCostLogRoot: string | undefined;
  let evidenceRoot: string;

  beforeEach(() => {
    Metrics.reset();
    originalEvidenceRoot = process.env.XIAOBA_EVIDENCE_ROOT;
    originalToolEvidence = process.env.XIAOBA_TOOL_EVIDENCE;
    originalCostBackend = process.env.XIAOBA_COST_BACKEND;
    originalCostLogRoot = process.env.XIAOBA_COST_LOG_ROOT;
    evidenceRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'xiaoba-evidence-'));
    process.env.XIAOBA_EVIDENCE_ROOT = evidenceRoot;
    process.env.XIAOBA_COST_BACKEND = 'jsonl';
    process.env.XIAOBA_COST_LOG_ROOT = path.join(evidenceRoot, 'cost-events');
    delete process.env.XIAOBA_TOOL_EVIDENCE;
  });

  afterEach(async () => {
    await CostEventStore.close();
    if (originalEvidenceRoot === undefined) {
      delete process.env.XIAOBA_EVIDENCE_ROOT;
    } else {
      process.env.XIAOBA_EVIDENCE_ROOT = originalEvidenceRoot;
    }
    if (originalToolEvidence === undefined) {
      delete process.env.XIAOBA_TOOL_EVIDENCE;
    } else {
      process.env.XIAOBA_TOOL_EVIDENCE = originalToolEvidence;
    }
    if (originalCostBackend === undefined) {
      delete process.env.XIAOBA_COST_BACKEND;
    } else {
      process.env.XIAOBA_COST_BACKEND = originalCostBackend;
    }
    if (originalCostLogRoot === undefined) {
      delete process.env.XIAOBA_COST_LOG_ROOT;
    } else {
      process.env.XIAOBA_COST_LOG_ROOT = originalCostLogRoot;
    }
    fs.rmSync(evidenceRoot, { recursive: true, force: true });
  });

  test('keeps short tool results unchanged', () => {
    assert.strictEqual(
      compactToolResultForTranscript(result('focused test passed')),
      'focused test passed',
    );
  });

  test('compacts long tool results while retaining failure evidence and artifacts', () => {
    const content = [
      'test session starts',
      ...Array.from({ length: 300 }, (_, index) => `progress line ${index}`),
      'AssertionError: expected 3 but actual 4',
      'FAILED tests/test_demo.py::test_demo',
    ].join('\n');
    const compacted = compactToolResultForTranscript(result(content, {
      ok: false,
      status: 'failure',
      errorCode: 'TEST_FAILED',
      artifactManifest: [{ path: 'reports/test.log', type: 'log', action: 'created' }],
    }));

    assert.strictEqual(typeof compacted, 'string');
    assert.ok(compacted.length < content.length / 2);
    assert.match(compacted, /tool_result_compacted/);
    assert.match(compacted, /AssertionError/);
    assert.match(compacted, /FAILED tests\/test_demo.py/);
    assert.match(compacted, /reports\/test.log/);
  });

  test('uses a tighter provider-only compaction profile for SWE-bench evidence', () => {
    const content = Array.from(
      { length: 120 },
      (_, index) => `ERROR line ${index}: ${'diagnostic context '.repeat(18)}`,
    ).join('\n');
    const toolResult = result(content, {
      name: 'execute_shell',
      ok: true,
      status: 'success',
    });

    const normal = String(compactToolResultForTranscript(toolResult));
    const swebench = String(compactToolResultForTranscript(toolResult, { profile: 'swebench' }));

    assert.ok(swebench.length <= 2200);
    assert.ok(swebench.length < normal.length);
    assert.match(swebench, /tool_result_compacted/);
  });

  test('keeps raw tool evidence while sending only an evidence reference to the provider', async () => {
    const raw = [
      'test session starts',
      ...Array.from({ length: 500 }, (_, index) => `progress line ${index}`),
      'FAILED tests/test_demo.py::test_demo',
    ].join('\n');
    const requests: Message[][] = [];
    const aiService = {
      chatStream: async (messages: Message[]) => {
        requests.push(messages.map(message => ({ ...message })));
        if (requests.length === 1) {
          return {
            content: null,
            toolCalls: [{
              id: 'call-1',
              type: 'function',
              function: { name: 'execute_shell', arguments: '{}' },
            }],
          };
        }
        return { content: 'done' };
      },
    } as any;
    const executor: ToolExecutor = {
      getToolDefinitions: () => [{
        name: 'execute_shell',
        description: 'run a command',
        parameters: { type: 'object', properties: {} },
      }],
      executeTool: async (toolCall: ToolCall) => result(raw, {
        tool_call_id: toolCall.id,
      }),
    };
    const observed: ToolResult[] = [];
    const runner = new ConversationRunner(aiService, executor, {
      enableCompression: false,
      maxTurns: 2,
      toolExecutionContext: { sessionId: 'test-session' },
    });

    await runner.run([{ role: 'user', content: 'run tests' }], {
      onToolResult: (_name, _id, toolResult) => observed.push(toolResult),
    });

    assert.strictEqual(observed[0].content, raw);
    assert.ok(observed[0].evidenceReference);
    assert.strictEqual(observed[0].evidenceReference!.backend, 'filesystem');
    assert.ok(path.isAbsolute(observed[0].evidenceReference!.rawPath));
    assert.ok(fs.existsSync(path.resolve(observed[0].evidenceReference!.rawPath)));
    assert.ok(fs.existsSync(path.resolve(observed[0].evidenceReference!.ledgerPath)));
    assert.ok(fs.existsSync(path.resolve(observed[0].evidenceReference!.canvasPath)));
    const providerTool = requests[1].find(message => message.role === 'tool');
    assert.ok(providerTool);
    assert.match(String(providerTool!.content), /tool_result_evidence/);
    assert.match(String(providerTool!.content), /FAILED tests\/test_demo.py/);
    assert.match(String(providerTool!.content), /raw=/);
    assert.ok(String(providerTool!.content).length < raw.length / 2);

    const rawEvidence = JSON.parse(fs.readFileSync(path.resolve(observed[0].evidenceReference!.rawPath), 'utf8'));
    assert.strictEqual(rawEvidence.content, raw);
    assert.strictEqual(rawEvidence.privacy.redacted, true);
    const ledgerLine = fs.readFileSync(path.resolve(observed[0].evidenceReference!.ledgerPath), 'utf8').trim();
    assert.match(ledgerLine, /tool_call_summary/);
    assert.match(fs.readFileSync(path.resolve(observed[0].evidenceReference!.canvasPath), 'utf8'), /flowchart LR/);
  });

  test('redacts sensitive text in raw evidence and records reference savings metrics', async () => {
    const secretRaw = 'token=super-secret-token path=C:\\Users\\alice\\repo host=10.1.2.3 ' + 'detail '.repeat(200);
    const requests: Message[][] = [];
    const aiService = {
      chatStream: async (messages: Message[]) => {
        requests.push(messages.map(message => ({ ...message })));
        if (requests.length === 1) {
          return {
            content: null,
            toolCalls: [{
              id: 'call-secret',
              type: 'function',
              function: { name: 'execute_shell', arguments: '{"command":"echo token=super-secret-token"}' },
            }],
          };
        }
        return { content: 'done' };
      },
    } as any;
    const executor: ToolExecutor = {
      getToolDefinitions: () => [tool('execute_shell')],
      executeTool: async (toolCall: ToolCall) => result(secretRaw, {
        tool_call_id: toolCall.id,
      }),
    };
    const observed: ToolResult[] = [];
    const runner = new ConversationRunner(aiService, executor, {
      enableCompression: false,
      maxTurns: 2,
      toolExecutionContext: { sessionId: 'secret-session' },
    });

    await runner.run([{ role: 'user', content: 'run secret command' }], {
      onToolResult: (_name, _id, toolResult) => observed.push(toolResult),
    });

    const rawEvidence = JSON.parse(fs.readFileSync(path.resolve(observed[0].evidenceReference!.rawPath), 'utf8'));
    assert.match(rawEvidence.content, /token=\[REDACTED\]/);
    assert.match(rawEvidence.content, /C:\\Users\\\[USER\]/);
    assert.match(rawEvidence.content, /\[REDACTED_IP\]/);
    assert.match(rawEvidence.arguments_summary, /token=\[REDACTED\]/);

    const evidence = Metrics.getSummary().evidenceReferences;
    assert.strictEqual(evidence.records, 1);
    assert.ok(evidence.rawChars > evidence.referenceChars);
    assert.ok(evidence.savedChars > 0);
  });

  test('records prompt estimates by message role and tool definitions', () => {
    const messages: Message[] = [
      { role: 'system', content: 'system rules' },
      { role: 'user', content: 'user request' },
      { role: 'assistant', content: 'working' },
      { role: 'tool', name: 'demo', tool_call_id: 'call-1', content: 'tool output' },
    ];
    const tools: ToolDefinition[] = [{
      name: 'demo',
      description: 'demo tool',
      parameters: { type: 'object', properties: {} },
    }];
    const breakdown = estimatePromptTokenBreakdown(messages, tools);
    Metrics.recordPromptEstimate(breakdown);
    Metrics.recordPromptEstimate(breakdown);

    const summary = Metrics.getSummary();
    assert.ok(summary.estimatedPromptTokens.systemMessages > 0);
    assert.ok(summary.estimatedPromptTokens.toolDefinitions > 0);
    assert.strictEqual(
      summary.estimatedPromptTokens.totalEstimated,
      breakdown.totalEstimated * 2,
    );

    Metrics.reset();
    assert.strictEqual(Metrics.getSummary().estimatedPromptTokens.totalEstimated, 0);
  });

  test('keeps the EngineerCat durable role prompt within its provider budget', async () => {
    const parts = await PromptManager.buildSystemPromptParts({ roleName: 'engineer-cat' });
    const baseTokens = estimateTokens(parts.basePrompt);

    assert.ok(baseTokens > 0);
    assert.ok(
      baseTokens <= 1800,
      `EngineerCat base prompt exceeded budget: ${baseTokens} tokens`,
    );
    assert.match(parts.basePrompt, /engineer_task_run/);
    assert.match(parts.basePrompt, /codex_job_resume/);
    assert.match(parts.basePrompt, /implementation\.md/);
    assert.match(parts.basePrompt, /不得 self-close/);
    assert.ok(parts.behaviorPrompt.length > 0);
  });

  test('selects a bounded coding schema for a Chinese optimization request', () => {
    const tools = [
      'read_file',
      'grep',
      'glob',
      'edit_file',
      'write_file',
      'execute_shell',
      'send_text',
      'send_file',
      'skill',
      'spawn_subagent',
      'check_subagent',
      'stop_subagent',
      'resume_subagent',
      'ingest_log',
      'engineer_task_run',
    ].map(tool);

    const selection = selectToolSchemas(
      tools,
      [{ role: 'user', content: '优化这个项目并运行测试' }],
      { surface: 'feishu' },
    );
    const names = selection.tools.map(item => item.name);

    assert.strictEqual(selection.mode, 'selected');
    assert.deepStrictEqual(names, [
      'read_file',
      'grep',
      'glob',
      'edit_file',
      'write_file',
      'execute_shell',
      'send_text',
      'skill',
    ]);
    assert.ok(!names.includes('spawn_subagent'));
    assert.ok(!names.includes('engineer_task_run'));
  });

  test('keeps active skill execution tools but honors an explicitly disabled selector', () => {
    const tools = [
      'read_file',
      'grep',
      'glob',
      'edit_file',
      'write_file',
      'execute_shell',
      'send_text',
      'send_file',
      'skill',
      'spawn_subagent',
      'engineer_task_run',
      'engineer_task_status',
    ].map(tool);
    const messages: Message[] = [{ role: 'user', content: 'remember this preference' }];

    const active = selectToolSchemas(tools, messages, { activeSkillName: 'remember' }).tools;
    assert.ok(active.some(item => item.name === 'execute_shell'));
    assert.ok(!active.some(item => item.name === 'engineer_task_status'));
    assert.strictEqual(
      selectToolSchemas(tools, messages, { enabled: false }).tools.length,
      tools.length,
    );
  });

  test('prioritizes the requested Engineer action over unrelated subagent controls', () => {
    const tools = [
      'read_file',
      'grep',
      'glob',
      'edit_file',
      'write_file',
      'execute_shell',
      'send_text',
      'send_file',
      'ingest_log',
      'spawn_subagent',
      'check_subagent',
      'stop_subagent',
      'resume_subagent',
      'ask_parent',
      'skill',
      'engineer_task_run',
      'engineer_task_status',
      'engineer_task_cancel',
      'engineer_task_queue_status',
      'engineer_task_requeue',
      'codex_job_start',
      'codex_job_status',
      'codex_job_cancel',
      'codex_session_list',
    ].map(tool);

    const selection = selectToolSchemas(
      tools,
      [{ role: 'user', content: '维护项目，并用 Codex 后台执行' }],
      {
        activeSkillName: 'engineer-task-runner',
        surface: 'feishu',
      },
    );
    const names = selection.tools.map(item => item.name);

    assert.ok(names.includes('engineer_task_run'));
    assert.ok(names.includes('codex_job_start'));
    assert.ok(names.includes('execute_shell'));
    assert.ok(names.includes('send_text'));
    assert.ok(!names.includes('engineer_task_cancel'));
    assert.ok(names.length <= 10);
  });

  test('preserves a previously used tool in later provider schemas', () => {
    const tools = [
      'read_file',
      'grep',
      'glob',
      'edit_file',
      'write_file',
      'execute_shell',
      'send_text',
      'send_file',
      'skill',
      'spawn_subagent',
      'check_subagent',
    ].map(tool);
    const messages: Message[] = [
      { role: 'user', content: 'check the code' },
      {
        role: 'assistant',
        content: null,
        tool_calls: [{
          id: 'call-1',
          type: 'function',
          function: { name: 'spawn_subagent', arguments: '{}' },
        }],
      },
      {
        role: 'tool',
        name: 'spawn_subagent',
        tool_call_id: 'call-1',
        content: 'started',
      },
      { role: 'user', content: '继续检查代码' },
    ];

    const selection = selectToolSchemas(tools, messages);
    assert.ok(selection.tools.some(item => item.name === 'spawn_subagent'));
  });

  test('selects delivery tools for a Chinese report sending request', () => {
    const tools = [
      'read_file',
      'grep',
      'glob',
      'edit_file',
      'write_file',
      'execute_shell',
      'send_text',
      'send_file',
      'skill',
      'spawn_subagent',
      'check_subagent',
    ].map(tool);

    const selection = selectToolSchemas(
      tools,
      [{ role: 'user', content: '请把评测报告作为文件发送给我' }],
      { surface: 'feishu' },
    );
    const names = selection.tools.map(item => item.name);

    assert.strictEqual(selection.mode, 'selected');
    assert.ok(names.includes('send_text'));
    assert.ok(names.includes('send_file'));
    assert.ok(names.includes('skill'));
    assert.ok(!names.includes('spawn_subagent'));
  });

  test('keeps injected extension tools visible by default', () => {
    const tools = [
      'read_file',
      'grep',
      'glob',
      'edit_file',
      'write_file',
      'execute_shell',
      'send_text',
      'send_file',
      'skill',
      'spawn_subagent',
      'check_subagent',
      'product_write_artifact',
    ].map(tool);

    const selection = selectToolSchemas(
      tools,
      [{ role: 'user', content: 'Create a product readiness note.' }],
    );

    assert.ok(selection.tools.some(item => item.name === 'product_write_artifact'));
  });

  test('records full versus selected tool schema token estimates', () => {
    Metrics.recordToolSchemaEstimate(1200, 300, 15, 5);
    Metrics.recordToolSchemaEstimate(1000, 1000, 10, 10);

    const selection = Metrics.getSummary().toolSchemaSelection;
    assert.deepStrictEqual(selection, {
      requests: 2,
      fullDefinitionTokens: 2200,
      selectedDefinitionTokens: 1300,
      savedDefinitionTokens: 900,
    });
  });

  test('sends only selected schemas to the provider while retaining the full executor catalog', async () => {
    const catalog = [
      'read_file',
      'grep',
      'glob',
      'edit_file',
      'write_file',
      'execute_shell',
      'send_text',
      'send_file',
      'skill',
      'spawn_subagent',
      'check_subagent',
      'engineer_task_run',
    ].map(tool);
    const providerTools: ToolDefinition[][] = [];
    const aiService = {
      chatStream: async (_messages: Message[], tools: ToolDefinition[]) => {
        providerTools.push(tools);
        return { content: 'done' };
      },
    } as any;
    const executor: ToolExecutor = {
      getToolDefinitions: () => catalog,
      executeTool: async () => {
        throw new Error('not expected');
      },
    };
    const runner = new ConversationRunner(aiService, executor, {
      enableCompression: false,
      maxTurns: 1,
      toolExecutionContext: { surface: 'feishu' },
    });

    await runner.run([{ role: 'user', content: '优化代码并运行测试' }]);

    assert.ok(providerTools[0].length < catalog.length);
    assert.ok(providerTools[0].some(item => item.name === 'execute_shell'));
    assert.strictEqual(executor.getToolDefinitions().length, catalog.length);
    assert.ok(Metrics.getSummary().toolSchemaSelection.savedDefinitionTokens > 0);
  });

  test('rejects an AI compaction result that increases token usage', async () => {
    const aiService = {
      chatStream: async () => ({
        content: `<summary>${'verbose '.repeat(4000)}</summary>`,
        usage: { promptTokens: 10, completionTokens: 1000, totalTokens: 1010 },
      }),
    } as any;
    const compressor = new ContextCompressor(aiService);
    const messages: Message[] = [
      { role: 'system', content: 'base' },
      { role: 'user', content: 'u1' },
      { role: 'assistant', content: 'a1' },
      { role: 'user', content: 'u2' },
      { role: 'assistant', content: 'a2' },
      { role: 'user', content: 'u3' },
      { role: 'assistant', content: 'a3' },
      { role: 'user', content: 'u4' },
      { role: 'assistant', content: 'a4' },
    ];

    const before = estimateMessagesTokens(messages);
    const compacted = await compressor.compactWithFallback(messages);
    assert.ok(estimateMessagesTokens(compacted) <= before);
  });
});
