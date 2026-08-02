import { afterEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { ConversationRunner } from '../src/core/conversation-runner';
import type { ChatResponse, Message } from '../src/types';
import type { ToolCall, ToolDefinition, ToolExecutor, ToolResult } from '../src/types/tool';
import { saveCostBudgetPolicyDocument } from '../src/utils/cost-budget-policy';
import { CostEventStore } from '../src/utils/cost-event-store';

const previousEnv = { ...process.env };

class CountingAIService {
  calls = 0;

  async chatStream(): Promise<ChatResponse> {
    this.calls += 1;
    return { content: 'should not be called' };
  }

  async chat(): Promise<ChatResponse> {
    return this.chatStream();
  }
}

class EmptyToolExecutor implements ToolExecutor {
  getToolDefinitions(): ToolDefinition[] {
    return [];
  }

  async executeTool(toolCall: ToolCall): Promise<ToolResult> {
    return {
      tool_call_id: toolCall.id,
      role: 'tool',
      name: toolCall.function.name,
      content: 'unused',
      ok: true,
    };
  }
}

describe('ConversationRunner cost budget enforcement', () => {
  afterEach(async () => {
    await CostEventStore.close();
    process.env = { ...previousEnv };
    CostEventStore.setMysqlModuleForTest(null);
  });

  test('blocks the provider request when per-turn estimated tokens exceed policy', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'xiaoba-runner-budget-'));
    process.env.XIAOBA_COST_BACKEND = 'jsonl';
    process.env.XIAOBA_COST_LOG_ROOT = path.join(root, 'events');
    process.env.XIAOBA_COST_BUDGET_POLICY_PATH = path.join(root, 'policy.json');
    process.env.XIAOBA_LLM_PROVIDER = 'deepseek';
    process.env.XIAOBA_LLM_MODEL = 'deepseek-chat';
    saveCostBudgetPolicyDocument({
      schema_version: 1,
      tenants: {
        'tenant-a': { perTurnEstimatedTokenLimit: 1 },
      },
    });

    const aiService = new CountingAIService();
    const runner = new ConversationRunner(aiService as any, new EmptyToolExecutor(), {
      enableCompression: false,
      toolExecutionContext: {
        tenantId: 'tenant-a',
        userId: 'user-a',
        sessionId: 'session-a',
        workingDirectory: root,
      },
    });
    const messages: Message[] = [{ role: 'user', content: 'hello, please introduce yourself' }];

    const result = await runner.run(messages);

    assert.equal(aiService.calls, 0);
    assert.match(result.response, /成本预算拦截/);
    assert.equal(result.finalResponseVisible, true);

    fs.rmSync(root, { recursive: true, force: true });
  });
});
