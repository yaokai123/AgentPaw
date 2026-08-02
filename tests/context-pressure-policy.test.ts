import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { ContextCompressor } from '../src/core/context-compressor';
import {
  evaluateContextPressure,
  resolveContextPressureThresholds,
} from '../src/core/context-pressure-policy';
import { ConversationRunner } from '../src/core/conversation-runner';
import { estimateMessagesTokens, estimateToolsTokens } from '../src/core/token-estimator';
import { selectToolSchemas } from '../src/core/tool-schema-selector';
import type { Message } from '../src/types';
import type { ToolCall, ToolDefinition, ToolExecutor, ToolResult } from '../src/types/tool';

function tool(name: string): ToolDefinition {
  return {
    name,
    description: `${name} ${'bounded repository capability '.repeat(35)}`,
    parameters: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'workspace relative path' },
        input: { type: 'string', description: 'focused task input' },
      },
    },
  };
}

const catalogNames = [
  'read_file', 'grep', 'glob', 'edit_file', 'write_file', 'execute_shell',
  'send_text', 'send_file', 'skill', 'spawn_subagent', 'check_subagent',
  'stop_subagent', 'resume_subagent', 'ask_parent', 'ingest_log',
  'inspect_evidence', 'analyze_log', 'inspect_pending_logs',
  'run_inspector_batch', 'run_pending_log_batch', 'engineer_task_run',
  'engineer_task_status', 'engineer_task_cancel', 'engineer_task_queue_status',
  'engineer_task_requeue', 'codex_job_start', 'codex_job_status',
  'codex_job_cancel', 'codex_session_list', 'reviewer_eval_prepare',
  'reviewer_module_test', 'reviewer_xiaoba_cli_e2e',
];

describe('context pressure policy', () => {
  test('uses ordered soft, semantic, and hard pressure levels with bounded reserve', () => {
    assert.equal(evaluateContextPressure({
      messageTokens: 4_000,
      toolTokens: 500,
      maxPromptTokens: 10_000,
      reservedTokens: 1_000,
    }).level, 'normal');
    assert.equal(evaluateContextPressure({
      messageTokens: 5_000,
      toolTokens: 500,
      maxPromptTokens: 10_000,
      reservedTokens: 1_000,
    }).level, 'soft');
    assert.equal(evaluateContextPressure({
      messageTokens: 6_500,
      toolTokens: 500,
      maxPromptTokens: 10_000,
      reservedTokens: 1_000,
    }).level, 'semantic');
    assert.equal(evaluateContextPressure({
      messageTokens: 8_000,
      toolTokens: 500,
      maxPromptTokens: 10_000,
      reservedTokens: 1_000,
    }).level, 'hard');
  });

  test('falls back to safe defaults when configured thresholds are unordered', () => {
    assert.deepEqual(resolveContextPressureThresholds({
      soft: 0.8,
      semantic: 0.7,
      hard: 0.9,
    }), {
      soft: 0.6,
      semantic: 0.75,
      hard: 0.9,
    });
  });

  test('lightweight compaction keeps evidence references and tool protocol pairs', () => {
    const compressor = new ContextCompressor({} as any);
    const messages: Message[] = [
      { role: 'user', content: 'run focused tests' },
      {
        role: 'assistant',
        content: null,
        tool_calls: [{
          id: 'call-1',
          type: 'function',
          function: { name: 'execute_shell', arguments: JSON.stringify({ command: 'x'.repeat(4_000) }) },
        }],
      },
      {
        role: 'tool',
        name: 'execute_shell',
        tool_call_id: 'call-1',
        content: `[tool_result_evidence]\nnode=tool-1\nraw=evidence://run-1/tool-1\n${'log '.repeat(3_000)}`,
      },
    ];

    const compacted = compressor.compactToolPayloads(messages);
    assert.equal(compacted.length, messages.length);
    assert.equal(compacted[1].role, 'assistant');
    assert.equal(compacted[2].tool_call_id, 'call-1');
    assert.match(String(compacted[2].content), /evidence:\/\/run-1\/tool-1/);
    assert.ok(String(compacted[2].content).length < String(messages[2].content).length / 2);
    assert.ok(String(compacted[1].tool_calls?.[0].function.arguments).length < 2_000);
  });

  test('structured task capsule keeps verbatim constraints, open items, evidence, and recovery state', () => {
    const compressor = new ContextCompressor({} as any);
    const messages: Message[] = [{ role: 'system', content: 'runtime contract' }];
    for (let turn = 0; turn < 5; turn += 1) {
      messages.push({
        role: 'user',
        content: turn === 0
          ? 'Fix auth. MUST NOT edit production secrets. checkpoint=cp-auth-1'
          : `investigation ${turn} ${'background '.repeat(80)}`,
      });
      messages.push({
        role: 'assistant',
        content: turn === 1
          ? 'FAILED authorization test. NEXT run tenant isolation verification.'
          : `progress ${turn}`,
      });
    }
    messages.splice(5, 0, {
      role: 'tool',
      name: 'execute_shell',
      tool_call_id: 'call-auth',
      content: '[tool_result_evidence]\nraw=evidence://run-auth/tool-1\nledger=data/evidence/auth/ledger.jsonl',
    });

    const compacted = compressor.compactDeterministic(messages, 'test structured capsule');
    const flattened = compacted.map(message => String(message.content || '')).join('\n');
    assert.match(flattened, /Structured Task Capsule/);
    assert.match(flattened, /MUST NOT edit production secrets/);
    assert.match(flattened, /NEXT run tenant isolation verification/);
    assert.match(flattened, /evidence:\/\/run-auth\/tool-1/);
    assert.match(flattened, /checkpoint=cp-auth-1/);
    assert.match(flattened, /investigation 4/);
  });

  test('structured task capsule binds recent pre-request facts and evidence to their user task', () => {
    const compressor = new ContextCompressor({} as any);
    const messages: Message[] = [{ role: 'system', content: 'runtime contract' }];
    for (let turn = 0; turn < 5; turn += 1) {
      messages.push({
        role: 'user',
        content: turn === 3
          ? 'TASK_AUTH investigate tenant authorization without changing production data.'
          : `TASK_${turn} background request ${'history '.repeat(40)}`,
      });
      messages.push({
        role: 'assistant',
        content: turn === 3
          ? 'OPEN_ITEM_AUTH NEXT verify tenant isolation before release.'
          : `progress ${turn}`,
      });
      if (turn === 3) {
        messages.push({
          role: 'tool',
          name: 'execute_shell',
          tool_call_id: 'call-auth-recent',
          content: '[tool_result_evidence]\nraw=evidence://run-auth/recent-tool\nledger=data/evidence/auth/recent-ledger.jsonl',
        });
      }
    }

    const compacted = compressor.compactDeterministic(messages, 'recent association regression');
    const flattened = compacted.map(message => String(message.content || '')).join('\n');
    assert.match(flattened, /OPEN_ITEM_AUTH NEXT verify tenant isolation before release/);
    assert.match(flattened, /raw=evidence:\/\/run-auth\/recent-tool/);
    assert.match(flattened, /task=m\d+ "TASK_AUTH investigate tenant authorization/);
    assert.match(flattened, /fact=m\d+:assistant\] OPEN_ITEM_AUTH/);
    assert.match(flattened, /never move them across task anchors/);
  });

  test('selects schemas before pressure evaluation and avoids the legacy false-positive summary', async () => {
    const previousPolicy = process.env.XIAOBA_CONTEXT_COMPRESSION_POLICY;
    process.env.XIAOBA_CONTEXT_COMPRESSION_POLICY = 'tiered';
    const tools = catalogNames.map(tool);
    const messages: Message[] = [{
      role: 'user',
      content: `Fix the authentication implementation and run focused tests. ${'context '.repeat(80)}`,
    }];
    const selected = selectToolSchemas(tools, messages).tools;
    const messageTokens = estimateMessagesTokens(messages);
    const fullTokens = estimateToolsTokens(tools);
    const selectedTokens = estimateToolsTokens(selected);
    const maxContextTokens = Math.ceil((messageTokens + fullTokens) / 0.55);
    const selectedPressure = evaluateContextPressure({
      messageTokens,
      toolTokens: selectedTokens,
      maxPromptTokens: maxContextTokens,
    });
    assert.ok(messageTokens + fullTokens > maxContextTokens * 0.5);
    assert.equal(selectedPressure.level, 'normal');

    let summaryCalls = 0;
    let providerCalls = 0;
    const aiService = {
      chatStream: async (_messages: Message[], providerTools?: ToolDefinition[]) => {
        if (providerTools === undefined) summaryCalls += 1;
        else providerCalls += 1;
        return { content: 'done' };
      },
    } as any;
    const executor: ToolExecutor = {
      getToolDefinitions: () => tools,
      executeTool: async (call: ToolCall): Promise<ToolResult> => ({
        role: 'tool',
        tool_call_id: call.id,
        name: call.function.name,
        content: 'unused',
        ok: true,
      }),
    };

    try {
      const runner = new ConversationRunner(aiService, executor, {
        maxTurns: 1,
        maxContextTokens,
      });
      await runner.run(messages);
      assert.equal(summaryCalls, 0);
      assert.equal(providerCalls, 1);
    } finally {
      if (previousPolicy === undefined) delete process.env.XIAOBA_CONTEXT_COMPRESSION_POLICY;
      else process.env.XIAOBA_CONTEXT_COMPRESSION_POLICY = previousPolicy;
    }
  });

  test('bounds oversized tool payloads even while a million-token profile is normal', async () => {
    const previousPolicy = process.env.XIAOBA_CONTEXT_COMPRESSION_POLICY;
    process.env.XIAOBA_CONTEXT_COMPRESSION_POLICY = 'tiered';
    const tools = [tool('execute_shell')];
    const rawPayload = `[tool_result_evidence]\nraw=evidence://run-million/tool-1\n${'verbose log line\n'.repeat(1_000)}`;
    const messages: Message[] = [
      { role: 'user', content: 'Inspect the command evidence.' },
      {
        role: 'assistant',
        content: null,
        tool_calls: [{
          id: 'call-million',
          type: 'function',
          function: { name: 'execute_shell', arguments: '{}' },
        }],
      },
      {
        role: 'tool',
        name: 'execute_shell',
        tool_call_id: 'call-million',
        content: rawPayload,
      },
      { role: 'user', content: 'Continue from that evidence without replaying the full log.' },
    ];
    let providerMessages: Message[] = [];
    const aiService = {
      chatStream: async (input: Message[]) => {
        providerMessages = input;
        return { content: 'done' };
      },
    } as any;
    const executor: ToolExecutor = {
      getToolDefinitions: () => tools,
      executeTool: async (call: ToolCall): Promise<ToolResult> => ({
        role: 'tool',
        tool_call_id: call.id,
        name: call.function.name,
        content: 'unused',
        ok: true,
      }),
    };

    try {
      const runner = new ConversationRunner(aiService, executor, {
        maxTurns: 1,
        maxContextTokens: 1_000_000,
      });
      await runner.run(messages);
      const visibleToolResult = providerMessages.find(message => message.role === 'tool');
      assert.ok(visibleToolResult);
      assert.match(String(visibleToolResult.content), /evidence:\/\/run-million\/tool-1/);
      assert.ok(String(visibleToolResult.content).length < rawPayload.length / 2);
    } finally {
      if (previousPolicy === undefined) delete process.env.XIAOBA_CONTEXT_COMPRESSION_POLICY;
      else process.env.XIAOBA_CONTEXT_COMPRESSION_POLICY = previousPolicy;
    }
  });

  test('semantic compaction keeps the tool schema required to continue the task', async () => {
    const previousPolicy = process.env.XIAOBA_CONTEXT_COMPRESSION_POLICY;
    const previousGenerative = process.env.XIAOBA_CONTEXT_GENERATIVE_COMPRESSION_ENABLED;
    process.env.XIAOBA_CONTEXT_COMPRESSION_POLICY = 'tiered';
    process.env.XIAOBA_CONTEXT_GENERATIVE_COMPRESSION_ENABLED = 'true';
    const tools = catalogNames.map(tool);
    const messages: Message[] = [{
      role: 'system',
      content: 'Structured evidence and checkpoints are authoritative.',
    }];
    for (let turn = 0; turn < 6; turn += 1) {
      messages.push({
        role: 'user',
        content: `Fix authentication and run focused tests. GOAL_AUTH NEXT_RUN_AUTH_TEST ${'history '.repeat(350)}`,
      });
      messages.push({
        role: 'assistant',
        content: `Keep FILE_src/auth.ts and EVIDENCE_run/tool-${turn}. ${'analysis '.repeat(120)}`,
      });
    }

    let summaryCalls = 0;
    let providerTools: ToolDefinition[] = [];
    const aiService = {
      chatStream: async (_messages: Message[], visibleTools?: ToolDefinition[]) => {
        if (visibleTools === undefined) {
          summaryCalls += 1;
          return { content: '<summary>GOAL_AUTH NEXT_RUN_AUTH_TEST FILE_src/auth.ts EVIDENCE_run/tool-5</summary>' };
        }
        providerTools = visibleTools;
        return { content: 'done' };
      },
    } as any;
    const executor: ToolExecutor = {
      getToolDefinitions: () => tools,
      executeTool: async (call: ToolCall): Promise<ToolResult> => ({
        role: 'tool',
        tool_call_id: call.id,
        name: call.function.name,
        content: 'unused',
        ok: true,
      }),
    };

    try {
      const runner = new ConversationRunner(aiService, executor, {
        maxTurns: 1,
        maxContextTokens: 10_000,
      });
      await runner.run(messages);
      assert.equal(summaryCalls, 1);
      assert.ok(providerTools.some(candidate => candidate.name === 'execute_shell'));
    } finally {
      if (previousPolicy === undefined) delete process.env.XIAOBA_CONTEXT_COMPRESSION_POLICY;
      else process.env.XIAOBA_CONTEXT_COMPRESSION_POLICY = previousPolicy;
      if (previousGenerative === undefined) delete process.env.XIAOBA_CONTEXT_GENERATIVE_COMPRESSION_ENABLED;
      else process.env.XIAOBA_CONTEXT_GENERATIVE_COMPRESSION_ENABLED = previousGenerative;
    }
  });
});
