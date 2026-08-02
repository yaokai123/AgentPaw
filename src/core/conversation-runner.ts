import { Message, ContentBlock } from '../types';
import { existsSync } from 'fs';
import { join } from 'path';
import { AIService } from '../utils/ai-service';
import { SkillActivationSignal } from '../types/skill';
import { ToolCall, ToolDefinition, ToolExecutionContext, ToolExecutor, ToolResult, ToolTranscriptMode } from '../types/tool';
import { StreamCallbacks } from '../providers/provider';
import { Logger } from '../utils/logger';
import { Metrics } from '../utils/metrics';
import { ContextCompressor } from './context-compressor';
import {
  estimateMessagesTokens,
  estimatePromptTokenBreakdown,
  estimateToolsTokens,
} from './token-estimator';
import { compactToolResultForTranscript } from './tool-result-compactor';
import { selectToolSchemas } from './tool-schema-selector';
import { evaluateContextPressure } from './context-pressure-policy';
import { resolveStructuredCompressionRelease } from './context-compression-release-policy';
import { resolveModelContextCapacity } from './model-context-capabilities';
import {
  ContextOptimizationSignals,
  evaluateContextOptimizationSignals,
} from './context-optimization-signals';
import { GracefulShutdown } from '../utils/graceful-shutdown';
import { recordToolEvidence } from '../utils/task-evidence-recorder';
import { ToolQualityStore } from '../utils/tool-quality-store';

function summarizeToolArguments(raw: string): string {
  try {
    const value = JSON.parse(raw);
    if (!value || typeof value !== 'object' || Array.isArray(value)) return 'non_object';
    return `keys:${Object.keys(value).slice(0, 8).sort().join(',') || 'none'}`;
  } catch {
    return 'invalid_json';
  }
}
import { CostEventStore, type CostEventInput } from '../utils/cost-event-store';
import { evaluateCostBudgetPolicy, type CostBudgetEvaluationResult } from '../utils/cost-budget-policy';
import { deliverCostAlertAsync } from '../utils/cost-alert-delivery';
import { ConfigManager } from '../utils/config';
import {
  parseSkillActivationSignal,
  upsertSkillSystemMessage,
} from '../skills/skill-activation-protocol';

function contentToString(content: string | ContentBlock[] | null): string {
  if (!content) return '';
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '[图片]';
  return content.map(block => block.type === 'text' ? block.text : '[图片]').join('');
}

const TOOL_NAME_ALIASES: Record<string, string> = {
  Bash: 'execute_shell',
  bash: 'execute_shell',
  Shell: 'execute_shell',
  shell: 'execute_shell',
  execute_bash: 'execute_shell',
};

function normalizeToolName(name: string): string {
  return TOOL_NAME_ALIASES[name] ?? name;
}

const MIN_MESSAGE_BUDGET = 2000;
const OVERFLOW_REDUCTION_RATIO = 0.6;
const TRANSIENT_RUNNER_HINT_PREFIX = '[transient_runner_hint]';
const MAX_SHRUNK_TOOL_ARGUMENT_CHARS = 1200;
const MAX_AGGRESSIVE_TOOL_ARGUMENT_CHARS = 600;
const SWEBENCH_REFLECTION_TOOL: ToolDefinition = {
  name: 'write_reflection',
  description: 'Record a structured strategy reset after repeated SWE-bench command failures.',
  parameters: {
    type: 'object',
    properties: {
      reflection: {
        type: 'string',
        description: 'At least 100 characters covering observed failures, revised root cause, and a different next validation.',
      },
    },
    required: ['reflection'],
  },
};

/**
 * 对话运行回调
 */
export interface RunnerCallbacks {
  /** 流式文本片段 */
  onText?: (text: string) => void;
  /** AI 思考过程 */
  onThinking?: (thinking: string) => void;
  /** 工具开始执行 */
  onToolStart?: (name: string, toolUseId: string, input: any) => void;
  /** 工具执行完成 */
  onToolEnd?: (name: string, toolUseId: string, result: string) => void;
  /** Structured tool result for evidence/logging; UI callers can ignore this. */
  onToolResult?: (name: string, toolUseId: string, result: ToolResult) => void;
  /** 需要显示工具输出（如 task_planner） */
  onToolDisplay?: (name: string, content: string) => void;
  /** 重试通知 */
  onRetry?: (attempt: number, maxRetries: number) => void;
}

/**
 * 对话运行结果
 */
export interface RunResult {
  /** 最终文本回复 */
  response: string;
  /** 最终文本是否代表用户可见输出 */
  finalResponseVisible: boolean;
  /** session 消息列表 */
  messages: Message[];
  /** 本次 run() 期间新增的消息（不含最终纯文本回复） */
  newMessages: Message[];
}

interface ToolExecutionRecord {
  toolCall: ToolCall;
  toolName: string;
  toolContent: string | ContentBlock[];
  result: ToolResult;
  newMessages?: Message[];
}

/** ConversationRunner 构造选项 */
export interface RunnerOptions {
  maxTurns?: number;
  maxContextTokens?: number;
  /** false 时用 aiService.chat() 代替 chatStream()（默认 true） */
  stream?: boolean;
  /** 供 agent 检查 stop 状态，返回 false 时提前退出循环 */
  shouldContinue?: () => boolean;
  /** 是否启用上下文压缩（默认 true，agent 用 false） */
  enableCompression?: boolean;
  /** 透传给 ToolExecutor 的执行上下文（session/run/surface 等） */
  toolExecutionContext?: Partial<ToolExecutionContext>;
  /** 会话已激活 skill 名称（可选） */
  initialSkillName?: string;
  /** Reduce provider-visible tool schemas without changing execution permissions. */
  enableDynamicToolSchemas?: boolean;
}

/**
 * ConversationRunner - 核心对话循环
 *
 * 封装 "发送消息 → 检查工具调用 → 执行工具 → 回传结果 → 继续推理" 的循环。
 * 依赖 ToolExecutor 抽象，同时支持 ToolManager（主会话）和 AgentToolExecutor（子 agent）。
 */
export class ConversationRunner {
  private maxTurns: number;
  private compressor: ContextCompressor;
  private stream: boolean;
  private shouldContinue?: () => boolean;
  private enableCompression: boolean;
  private toolExecutionContext?: Partial<ToolExecutionContext>;
  private activeSkillName?: string;
  private maxPromptTokens: number;
  private sessionLabel: string;
  private enableDynamicToolSchemas: boolean;

  /** 截断字符串用于日志输出，避免日志过大 */
  private static truncateForLog(text: any, maxLen = 200): string {
    if (!text) return '(empty)';
    if (typeof text !== 'string') {
      text = JSON.stringify(text);
    }
    const oneLine = text.replace(/\n/g, '\\n');
    if (oneLine.length <= maxLen) return oneLine;
    return oneLine.slice(0, maxLen) + `...(${text.length}字符)`;
  }

  constructor(
    private aiService: AIService,
    private toolExecutor: ToolExecutor,
    options?: RunnerOptions,
  ) {
    this.maxTurns = options?.maxTurns ?? 150;
    this.stream = options?.stream ?? true;
    this.shouldContinue = options?.shouldContinue;
    this.enableCompression = options?.enableCompression ?? true;
    this.toolExecutionContext = options?.toolExecutionContext;
    this.activeSkillName = options?.initialSkillName;
    this.enableDynamicToolSchemas = options?.enableDynamicToolSchemas ?? true;

    this.maxPromptTokens = this.resolvePromptBudget(options?.maxContextTokens);
    this.sessionLabel = this.toolExecutionContext?.sessionId
      ? `${this.toolExecutionContext.sessionId} `
      : '';
    this.compressor = new ContextCompressor(this.aiService, {
      maxContextTokens: this.maxPromptTokens,
      compactionThreshold: 0.5,
    });
  }

  /**
   * 执行对话循环
   * @param messages 当前消息列表（会被原地修改，追加工具调用中间消息）
   * @param callbacks 可选的 UI 回调
   * @returns 最终文本回复和完整消息列表
   */
  async run(messages: Message[], callbacks?: RunnerCallbacks): Promise<RunResult> {
    const endOperation = GracefulShutdown.beginOperation(`conversation:${this.sessionLabel || 'unknown'}`);
    try {
      return await this.runInternal(messages, callbacks);
    } finally {
      endOperation();
    }
  }

  private async runInternal(messages: Message[], callbacks?: RunnerCallbacks): Promise<RunResult> {
    const allTools = this.toolExecutor.getToolDefinitions();
    if (
      this.activeSkillName?.startsWith('swebench-')
      && !allTools.some(tool => tool.name === SWEBENCH_REFLECTION_TOOL.name)
    ) {
      allTools.push(SWEBENCH_REFLECTION_TOOL);
    }
    const toolDefinitions = new Map(allTools.map(tool => [tool.name, tool]));
    const newMessages: Message[] = [];
    let nextTurnTransientHints: Message[] = [];
    let hasDeliveredMessageOutThisRun = false;
    let hasWorkspaceEdit = this.activeSkillName === 'swebench-reviewer';
    let turns = 0;
    let thinkingCount = 0;
    let consecutiveShellFailures = 0;
    let reflectionRequired = false;
    let recentShellFailureEvidence: string[] = [];
    const providerEvidenceSeen = new Map<string, number>();

    while (turns++ < this.maxTurns) {
      if (GracefulShutdown.isShuttingDown()) {
        Logger.warning(`[${this.sessionLabel}Turn ${turns}] Graceful shutdown in progress, interrupting loop.`);
        break;
      }

      if (this.shouldContinue && !this.shouldContinue()) {
        break;
      }

      this.replaceMessages(messages, this.sanitizeToolTranscript(messages));


      if (
        this.enableCompression
        && process.env.XIAOBA_CONTEXT_COMPRESSION_POLICY === 'legacy'
      ) {
        const toolTokens = estimateToolsTokens(allTools);
        const messageTokens = estimateMessagesTokens(messages);
        const totalTokens = messageTokens + toolTokens;
        const usagePercent = Math.round((totalTokens / this.maxPromptTokens) * 100);
        Logger.info(`[${this.sessionLabel}Turn ${turns}] 上下文: ${messageTokens} + ${toolTokens} = ${totalTokens} tokens (${usagePercent}%)`);
        
        // 检查压缩：考虑工具tokens，留足安全边际
        const threshold = this.maxPromptTokens * 0.5;
        if (totalTokens > threshold) {
          Logger.info(`上下文使用率 ${usagePercent}%，触发压缩...`);
          const compacted = await this.compressor.compactWithFallback(messages);
          messages.length = 0;
          messages.push(...compacted);
        }
      }

      const phaseTools = this.selectActiveTools(allTools, turns, reflectionRequired);
      const schemaSelection = this.activeSkillName?.startsWith('swebench-')
        ? { tools: phaseTools, mode: 'selected' as const, reason: 'swebench_phase' }
        : selectToolSchemas(phaseTools, messages, {
          activeSkillName: this.activeSkillName,
          surface: this.toolExecutionContext?.surface,
          enabled: this.enableDynamicToolSchemas,
        });
      const activeTools = schemaSelection.tools;
      const fullToolTokens = estimateToolsTokens(phaseTools);
      const selectedToolTokens = estimateToolsTokens(activeTools);
      Metrics.recordToolSchemaEstimate(
        fullToolTokens,
        selectedToolTokens,
        phaseTools.length,
        activeTools.length,
      );
      this.recordCostEvent('tool_schema_selection', turns, {
        toolDefinitionTokens: fullToolTokens,
        selectedToolDefinitionTokens: selectedToolTokens,
        savedToolDefinitionTokens: Math.max(0, fullToolTokens - selectedToolTokens),
        metadata: {
          fullToolCount: phaseTools.length,
          selectedToolCount: activeTools.length,
          selectionMode: schemaSelection.mode,
          selectionReason: schemaSelection.reason,
        },
      });
      if (selectedToolTokens < fullToolTokens) {
        Logger.info(
          `[${this.sessionLabel}Turn ${turns}] tool schemas: mode=${schemaSelection.mode}, `
          + `reason=${schemaSelection.reason}, count=${activeTools.length}/${phaseTools.length}, `
          + `estimated_tokens=${selectedToolTokens}/${fullToolTokens}, `
          + `saved=${fullToolTokens - selectedToolTokens}`,
        );
      }
      const budgetHint = this.buildSkillBudgetHint(turns, hasWorkspaceEdit);
      const transientHintsForTurn = budgetHint
        ? [...nextTurnTransientHints, budgetHint]
        : [...nextTurnTransientHints];
      let requestMessages = this.buildProviderInputMessages(
        messages,
        transientHintsForTurn,
      );

      if (
        this.enableCompression
        && process.env.XIAOBA_CONTEXT_COMPRESSION_POLICY !== 'legacy'
      ) {
        const generativeCompressionEnabled = process.env.XIAOBA_CONTEXT_GENERATIVE_COMPRESSION_ENABLED === 'true';
        const structuredCompressionRelease = resolveStructuredCompressionRelease();
        const structuredCompressionEnabled = structuredCompressionRelease.enabled;
        const payloadCompacted = this.compressor.compactToolPayloads(messages);
        const payloadTokensBefore = estimateMessagesTokens(messages);
        const payloadTokensAfter = estimateMessagesTokens(payloadCompacted);
        if (payloadTokensAfter < payloadTokensBefore) {
          this.replaceMessages(messages, payloadCompacted);
          requestMessages = this.buildProviderInputMessages(messages, transientHintsForTurn);
        }
        let pressure = evaluateContextPressure({
          messageTokens: estimateMessagesTokens(requestMessages),
          toolTokens: selectedToolTokens,
          maxPromptTokens: this.maxPromptTokens,
        });
        let optimizationSignals: ContextOptimizationSignals | undefined;
        if (pressure.profile === 'million' && pressure.trigger === 'optimization_candidate') {
          optimizationSignals = evaluateContextOptimizationSignals(messages);
          if (optimizationSignals.recommended) {
            pressure = evaluateContextPressure({
              messageTokens: estimateMessagesTokens(requestMessages),
              toolTokens: selectedToolTokens,
              maxPromptTokens: this.maxPromptTokens,
              semanticOptimizationRecommended: true,
            });
          }
        }
        const initialLevel = pressure.level;
        const beforeTokens = pressure.actualTokens;

        if (
          (pressure.level === 'semantic' || pressure.level === 'hard')
          && (generativeCompressionEnabled || structuredCompressionEnabled)
        ) {
          const compacted = generativeCompressionEnabled
            ? await this.compressor.compactWithFallback(messages)
            : this.compressor.compactDeterministic(messages, 'structured task capsule');
          this.replaceMessages(messages, compacted);
          requestMessages = this.buildProviderInputMessages(messages, transientHintsForTurn);
          pressure = evaluateContextPressure({
            messageTokens: estimateMessagesTokens(requestMessages),
            toolTokens: selectedToolTokens,
            maxPromptTokens: this.maxPromptTokens,
            semanticOptimizationRecommended: optimizationSignals?.recommended,
          });
        }

        if (pressure.level === 'hard') {
          this.ensurePromptBudget(requestMessages, activeTools, pressure.effectiveInputBudget);
          pressure = evaluateContextPressure({
            messageTokens: estimateMessagesTokens(requestMessages),
            toolTokens: selectedToolTokens,
            maxPromptTokens: this.maxPromptTokens,
            semanticOptimizationRecommended: optimizationSignals?.recommended,
          });
        }

        this.recordCostEvent('context_pressure', turns, {
          estimatedPromptTokens: pressure.actualTokens,
          toolDefinitionTokens: selectedToolTokens,
          metadata: {
            initialLevel,
            finalLevel: pressure.level,
            beforeTokens,
            afterTokens: pressure.actualTokens,
            projectedTokens: pressure.projectedTokens,
            reservedTokens: pressure.reservedTokens,
            generativeCompressionEnabled,
            structuredCompressionEnabled,
            structuredCompressionProfile: structuredCompressionRelease.profile,
            structuredCompressionReason: structuredCompressionRelease.reason,
            thresholds: pressure.thresholds,
            thresholdTokens: pressure.thresholdTokens,
            pressureProfile: pressure.profile,
            pressureTrigger: pressure.trigger,
            optimizationSignals: optimizationSignals ?? { evaluated: false },
            payloadTokensSaved: Math.max(0, payloadTokensBefore - payloadTokensAfter),
          },
        });
        Logger.info(
          `[${this.sessionLabel}Turn ${turns}] context pressure: `
          + `initial=${initialLevel}, final=${pressure.level}, `
          + `tokens=${beforeTokens}->${pressure.actualTokens}, reserve=${pressure.reservedTokens}`,
        );
      }

      nextTurnTransientHints = [];
      this.ensurePromptBudget(requestMessages, activeTools);
      const promptBreakdown = estimatePromptTokenBreakdown(requestMessages, activeTools);
      Metrics.recordPromptEstimate(promptBreakdown);
      this.recordCostEvent('prompt_estimate', turns, {
        estimatedPromptTokens: promptBreakdown.totalEstimated,
        toolDefinitionTokens: promptBreakdown.toolDefinitions,
        metadata: { promptBreakdown },
      });
      Logger.info(
        `[${this.sessionLabel}Turn ${turns}] token estimate: `
        + `system=${promptBreakdown.systemMessages}, user=${promptBreakdown.userMessages}, `
        + `assistant=${promptBreakdown.assistantMessages}, tool_results=${promptBreakdown.toolMessages}, `
        + `tool_definitions=${promptBreakdown.toolDefinitions}, total=${promptBreakdown.totalEstimated}`,
      );
      const budgetEvaluation = await this.evaluateCostBudget(turns, promptBreakdown.totalEstimated);
      if (budgetEvaluation?.decisions.length) {
        this.recordBudgetDecisionEvents(turns, budgetEvaluation);
        const blockingDecision = budgetEvaluation.decisions.find(decision => decision.level === 'block');
        if (blockingDecision) {
          const blockedText = `[成本预算拦截] ${blockingDecision.message}`;
          Logger.warning(`[${this.sessionLabel}Turn ${turns}] ${blockedText}`);
          messages.push({ role: 'assistant', content: blockedText });
          newMessages.push({ role: 'assistant', content: blockedText });
          return {
            response: blockedText,
            finalResponseVisible: true,
            messages,
            newMessages,
          };
        }
      }
      const aiStartTime = Date.now();
      Logger.info(`[${this.sessionLabel}Turn ${turns}] 调用AI推理 (可用工具: ${activeTools.length}个)`);

      let response;
      try {
        response = await this.requestModelResponse(requestMessages, activeTools, callbacks);
        const aiDuration = Date.now() - aiStartTime;
        Logger.info(`[${this.sessionLabel}Turn ${turns}] AI推理完成，耗时: ${aiDuration}ms`);
      } catch (error: any) {
        if (hasDeliveredMessageOutThisRun && this.isMessageSurface()) {
          Logger.warning(`[${this.sessionLabel}Turn ${turns}] 已有外发消息送达，后续推理失败后直接收束: ${error.message}`);
          return {
            response: '',
            finalResponseVisible: false,
            messages,
            newMessages,
          };
        }
        throw error;
      }

      if (response.usage) {
        Metrics.recordAICall(this.stream ? 'stream' : 'chat', response.usage);
        this.recordCostEvent('provider_usage', turns, {
          promptTokens: response.usage.promptTokens,
          completionTokens: response.usage.completionTokens,
          totalTokens: response.usage.totalTokens,
          phase: this.stream ? 'stream' : 'chat',
        });
        Logger.info(`[${this.sessionLabel}Turn ${turns}] AI返回 tokens: ${response.usage.promptTokens}+${response.usage.completionTokens}=${response.usage.totalTokens}`);
      }

      if (!response.toolCalls || response.toolCalls.length === 0) {
        if (
          this.activeSkillName === 'swebench-reviewer'
          && !this.hasReviewerDecision(response.content)
        ) {
          const rejectedContent = response.content || '';
          if (rejectedContent) {
            messages.push({ role: 'assistant', content: rejectedContent });
            newMessages.push({ role: 'assistant', content: rejectedContent });
          }
          if (turns < this.maxTurns) {
            nextTurnTransientHints = [{
              role: 'system',
              content: `${TRANSIENT_RUNNER_HINT_PREFIX} Your previous response did not contain the required reviewer decision. Do not emit tool markup or request tools. Reply now with exactly REVIEW_DECISION: ACCEPT or REVIEW_DECISION: REVISE, followed by one short reason and validation result.`,
            }];
            continue;
          }
          response.content = 'REVIEW_DECISION: REVISE\nReviewer exhausted its decision budget without a valid machine-readable decision.';
        }
        Logger.info(`[${this.sessionLabel}Turn ${turns}] AI最终回复: ${ConversationRunner.truncateForLog(response.content || '', 300)}`);

        // 统一处理：所有最终回复都添加到历史
        messages.push({ role: 'assistant', content: response.content || null });
        newMessages.push({ role: 'assistant', content: response.content || null });

        if (this.isMessageSurface()) {
          let finalText = response.content || '';
          finalText = finalText.replace(/^\[已发送信息\]\s*/, '');
          finalText = finalText.replace(/^\[已发送文件\]\s*/, '');

          if (finalText && this.toolExecutionContext?.channel) {
            try {
              await this.toolExecutionContext.channel.reply(
                this.toolExecutionContext.channel.chatId,
                finalText
              );
              const preview = finalText.length > 100 ? finalText.slice(0, 100) + '...' : finalText;
              Logger.info(`[${this.sessionLabel}Turn ${turns}] Message模式：已自动转发 "${preview}"`);
            } catch (err: any) {
              Logger.error(`[${this.sessionLabel}Turn ${turns}] Message模式发送失败: ${err.message}`);
            }
          }

          return {
            response: finalText,
            finalResponseVisible: true,
            messages,
            newMessages,
          };
        }

        let cleanedResponse = response.content || '';
        cleanedResponse = cleanedResponse.replace(/^\[已发送信息\]\s*/, '');
        cleanedResponse = cleanedResponse.replace(/^\[已发送文件\]\s*/, '');

        return {
          response: cleanedResponse,
          finalResponseVisible: true,
          messages,
          newMessages,
        };
      }

      if (response.content) {
        Logger.info(`[${this.sessionLabel}Turn ${turns}] AI文本: ${ConversationRunner.truncateForLog(response.content, 300)}`);
        // 发送 thinking 回调
        if (callbacks?.onThinking) {
          await callbacks.onThinking(response.content);
        }
      }
      const toolNames = response.toolCalls.map(tc => tc.function.name).join(', ');
      Logger.info(`[${this.sessionLabel}Turn ${turns}] AI选择工具: [${toolNames}]`);

      const assistantMsg: Message = {
        role: 'assistant',
        content: response.content,
        tool_calls: response.toolCalls,
      };
      const executionRecords: ToolExecutionRecord[] = [];
      let shouldPauseTurn = false;

      for (const toolCall of response.toolCalls) {
        if (this.shouldContinue && !this.shouldContinue()) {
          break;
        }

        const toolName = toolCall.function.name;
        const toolUseId = toolCall.id;
        const toolInput = this.parseToolInputForCallback(toolCall.function.arguments);
        callbacks?.onToolStart?.(toolName, toolUseId, toolInput);
        Logger.info(`[${this.sessionLabel}Turn ${turns}] 执行工具: ${toolName} | 参数: ${ConversationRunner.truncateForLog(toolCall.function.arguments, 500)}`);
        const activeToolNames = activeTools.map(tool => tool.name);
        const toolStart = Date.now();
        let result: ToolResult;
        if (reflectionRequired && toolName !== 'write_reflection') {
          result = {
            tool_call_id: toolUseId,
            role: 'tool',
            name: toolName,
            content: 'Three consecutive shell commands failed. Call write_reflection with at least 100 characters covering the observed failures, revised root cause, and a different next validation.',
            ok: false,
            status: 'blocked',
            errorCode: 'REFLECTION_REQUIRED',
            retryable: false,
          };
        } else if (!activeToolNames.includes(toolName)) {
          result = {
            tool_call_id: toolUseId,
            role: 'tool',
            name: toolName,
            content: `Tool "${toolName}" is not available in the current execution phase. Use one of: ${activeToolNames.join(', ') || '(none)'}.`,
            ok: false,
            errorCode: 'TOOL_NOT_AVAILABLE',
            retryable: false,
          };
        } else if (toolName === 'write_reflection') {
          const value = toolInput && typeof toolInput === 'object'
            ? String((toolInput as Record<string, unknown>).reflection || '').trim()
            : '';
          result = value.length >= 100
            ? {
              tool_call_id: toolUseId,
              role: 'tool',
              name: toolName,
              content: `Reflection recorded (${value.length} characters). The shell failure streak is reset; proceed with the revised strategy.`,
              ok: true,
              status: 'success',
            }
            : {
              tool_call_id: toolUseId,
              role: 'tool',
              name: toolName,
              content: `Reflection is too short (${value.length}/100 characters). Explain the observed failures, revised root cause, and a different next validation.`,
              ok: false,
              status: 'failure',
              errorCode: 'REFLECTION_TOO_SHORT',
              retryable: false,
            };
        } else if (this.requiresInitialSwebenchEdit(toolName, hasWorkspaceEdit)) {
          result = {
            tool_call_id: toolUseId,
            role: 'tool',
            name: toolName,
            content: 'This plan-seeded SWE-bench pass must apply an edit before validation. Use edit_file or write_file on the owning source file now.',
            ok: false,
            errorCode: 'EDIT_REQUIRED',
            retryable: false,
          };
        } else if (
          toolName === 'execute_shell'
          && this.activeSkillName?.startsWith('swebench-')
          && this.isSwebenchEnvironmentMutation(toolInput)
        ) {
          result = {
            tool_call_id: toolUseId,
            role: 'tool',
            name: toolName,
            content: 'SWE-bench passes cannot install or editable-link the candidate package. Use the repository checkout directly with the isolated workspace Python path.',
            ok: false,
            status: 'blocked',
            errorCode: 'SWEBENCH_ENV_MUTATION_NOT_ALLOWED',
            retryable: false,
          };
        } else if (
          toolName === 'execute_shell'
          && this.activeSkillName?.startsWith('swebench-')
          && this.requiresDjangoRepositoryRunner(toolInput)
        ) {
          result = {
            tool_call_id: toolUseId,
            role: 'tool',
            name: toolName,
            content: 'This is a Django source checkout. Run focused tests through `python tests/runtests.py <test_label>` so the repository test settings and import path are applied; generic pytest is not accepted as validation evidence.',
            ok: false,
            status: 'blocked',
            errorCode: 'DJANGO_REPOSITORY_RUNNER_REQUIRED',
            retryable: false,
          };
        } else if (
          toolName === 'execute_shell'
          && this.activeSkillName?.startsWith('swebench-')
          && this.isFocusedValidationCommand(toolInput)
          && !this.hasIntactValidationOutput(toolInput)
        ) {
          result = {
            tool_call_id: toolUseId,
            role: 'tool',
            name: toolName,
            content: 'SWE-bench validation cannot pipe or redirect test output because that can hide the test exit status or captured summary. Run the focused command directly; 2>&1 is allowed.',
            ok: false,
            status: 'blocked',
            errorCode: 'VALIDATION_OUTPUT_MASKING_NOT_ALLOWED',
            retryable: false,
          };
        } else if (
          toolName === 'execute_shell'
          && this.isSwebenchEditValidationPhase(turns)
          && !this.isFocusedValidationCommand(toolInput)
        ) {
          result = {
            tool_call_id: toolUseId,
            role: 'tool',
            name: toolName,
            content: 'Late SWE-bench shell access is limited to focused test, compile, lint, or type-check commands.',
            ok: false,
            errorCode: 'VALIDATION_COMMAND_REQUIRED',
            retryable: false,
          };
        } else if (
          toolName === 'write_file'
          && this.activeSkillName?.startsWith('swebench-')
          && this.isAuxiliarySwebenchWrite(toolInput)
        ) {
          result = {
            tool_call_id: toolUseId,
            role: 'tool',
            name: toolName,
            content: 'SWE-bench write_file rejected an auxiliary inspection script. Edit the owning source file directly.',
            ok: false,
            errorCode: 'AUXILIARY_FILE_NOT_ALLOWED',
            retryable: false,
          };
        } else {
          result = await this.executeToolWithRetry(
            toolCall,
            messages,
            {
              ...this.toolExecutionContext,
              activeSkillName: this.activeSkillName,
            },
            turns,
          );
        }
        if (toolName === 'thinking') {
          thinkingCount++;
        }
        const toolDuration = Date.now() - toolStart;
        result = { ...result, durationMs: toolDuration };
        result = await recordToolEvidence(result, {
          sessionId: this.toolExecutionContext?.sessionId,
          runId: this.toolExecutionContext?.runId,
          identity: this.toolExecutionContext,
          turn: turns,
          toolCall,
        });
        try {
          const toolQualityStore = new ToolQualityStore();
          const finding = toolQualityStore.recordFromToolResult({
            result,
            identity: this.toolExecutionContext,
            sessionId: this.toolExecutionContext?.sessionId,
            turn: turns,
            phase: this.activeSkillName || 'conversation',
            parameterSummary: summarizeToolArguments(toolCall.function.arguments),
            runId: this.toolExecutionContext?.runId,
          });
          if (finding.severity === 'high' && !finding.issueId) toolQualityStore.autoRouteHighSeverity(finding.id);
        } catch (error: any) {
          Logger.info(`[${this.sessionLabel}Tool quality inspection skipped: ${error?.message || String(error)}`);
        }
        if (result.evidenceReference) {
          const referenceChars = [
            result.evidenceReference.summary,
            result.evidenceReference.rawPath,
            result.evidenceReference.ledgerPath,
            result.evidenceReference.canvasPath,
          ].join('\n').length;
          this.recordCostEvent('evidence_reference', turns, {
            rawChars: result.evidenceReference.contentChars,
            referenceChars,
            savedChars: Math.max(0, result.evidenceReference.contentChars - referenceChars),
            metadata: {
              toolName,
              nodeId: result.evidenceReference.nodeId,
              backend: result.evidenceReference.backend,
            },
          });
        }
        Metrics.recordToolCall(toolName, toolDuration);
        Logger.info(`[${this.sessionLabel}Turn ${turns}] 工具完成: ${toolName} | 耗时: ${toolDuration}ms | 结果: ${ConversationRunner.truncateForLog(result.content, 300)}`);
        callbacks?.onToolResult?.(toolName, toolUseId, result);
        callbacks?.onToolEnd?.(toolName, toolUseId, contentToString(result.content));
        if (this.activeSkillName?.startsWith('swebench-')) {
          if (toolName === 'write_reflection' && result.ok === true) {
            consecutiveShellFailures = 0;
            reflectionRequired = false;
            recentShellFailureEvidence = [];
          } else if (toolName === 'execute_shell') {
            if (result.ok === true) {
              consecutiveShellFailures = 0;
              recentShellFailureEvidence = [];
            } else if (this.isCountableSwebenchShellFailure(result)) {
              consecutiveShellFailures += 1;
              recentShellFailureEvidence.push(
                ConversationRunner.truncateForLog(contentToString(result.content), 500),
              );
              recentShellFailureEvidence = recentShellFailureEvidence.slice(-3);
              if (consecutiveShellFailures >= 3) {
                reflectionRequired = true;
                nextTurnTransientHints = [{
                  role: 'system',
                  content: [
                    `${TRANSIENT_RUNNER_HINT_PREFIX} Three consecutive executed shell commands failed. Stop editing and command retries.`,
                    'Call write_reflection with at least 100 characters. Address the exact observed stderr/traceback below, revise the root-cause hypothesis, and name a materially different next validation.',
                    ...recentShellFailureEvidence.map((item, index) => `FAILURE_${index + 1}: ${item}`),
                  ].join('\n'),
                }];
              }
            }
          }
        }
        if (
          this.activeSkillName?.startsWith('swebench-')
          && (
            result.errorCode === 'TOOL_NOT_AVAILABLE'
            || result.errorCode === 'VALIDATION_COMMAND_REQUIRED'
            || result.errorCode === 'AUXILIARY_FILE_NOT_ALLOWED'
            || result.errorCode === 'NO_CHANGES'
            || result.errorCode === 'EDIT_REQUIRED'
            || result.errorCode === 'SWEBENCH_ENV_MUTATION_NOT_ALLOWED'
            || result.errorCode === 'DJANGO_REPOSITORY_RUNNER_REQUIRED'
            || result.errorCode === 'VALIDATION_OUTPUT_MASKING_NOT_ALLOWED'
          )
        ) {
          nextTurnTransientHints = [{
            role: 'system',
            content: `${TRANSIENT_RUNNER_HINT_PREFIX} The previous tool action was blocked or made no change (${result.errorCode}). Do not retry inspection through another tool. Use one of the currently available edit/write/focused-validation tools and create a real source diff now.`,
          }];
        }
        if (result.artifactManifest?.some(item =>
          item.action === 'created' || item.action === 'updated'
        )) {
          hasWorkspaceEdit = true;
          providerEvidenceSeen.clear();
        } else if (
          result.ok
          && (toolName === 'edit_file' || toolName === 'write_file')
        ) {
          hasWorkspaceEdit = true;
          providerEvidenceSeen.clear();
        }

        const transcriptMode = this.getToolTranscriptMode(toolName, toolDefinitions);
        if (
          (transcriptMode === 'outbound_message' || transcriptMode === 'outbound_file')
          && result.ok
          && !result.errorCode
        ) {
          hasDeliveredMessageOutThisRun = true;
        }

        let toolContent = compactToolResultForTranscript(
          result,
          this.activeSkillName?.startsWith('swebench-')
            ? { profile: 'swebench' }
            : undefined,
        );
        if (
          this.activeSkillName?.startsWith('swebench-')
          && typeof toolContent === 'string'
          && toolContent.length >= 200
        ) {
          const evidenceKey = result.evidenceReference
            ? `${toolName}\n${result.evidenceReference.summary}`
            : `${toolName}\n${toolContent}`;
          const firstSeenTurn = providerEvidenceSeen.get(evidenceKey);
          if (firstSeenTurn !== undefined) {
            toolContent = `[tool_result_repeated name=${toolName} first_seen_turn=${firstSeenTurn}]`;
          } else {
            providerEvidenceSeen.set(evidenceKey, turns);
          }
        }

        const activation = this.tryParseSkillActivation(toolCall, contentToString(result.content));
        if (activation) {
          this.activeSkillName = activation.skillName;

          if (activation.maxTurns && activation.maxTurns > 0) {
            this.maxTurns = Math.max(this.maxTurns, turns + activation.maxTurns);
          }

          upsertSkillSystemMessage(messages, activation);
          const systemMsg = upsertSkillSystemMessage(messages, activation);
          if (systemMsg) {
            newMessages.push(systemMsg);
          }

          toolContent = `Skill "${activation.skillName}" 已激活`;
        }

        this.handleToolDisplay(toolCall, contentToString(toolContent), callbacks);
        executionRecords.push({
          toolCall,
          toolName,
          toolContent,
          result,
          newMessages: (result as any).newMessages, // 保存图片等额外消息
        });

        if (result.controlSignal === 'pause_turn' && !result.errorCode) {
          shouldPauseTurn = true;
          break;
        }
      }

      const turnMessages = this.buildTurnMessages(
        assistantMsg,
        executionRecords,
        toolDefinitions,
      );
      messages.push(...turnMessages);
      newMessages.push(...turnMessages);

      if (shouldPauseTurn) {
        Logger.info(`[${this.sessionLabel}Turn ${turns}] pause_turn 已触发，本轮收束`);
        return {
          response: '',
          finalResponseVisible: false,
          messages,
          newMessages,
        };
      }
    }

    Logger.warning(`达到最大工具调用轮次 (${this.maxTurns})`);
    return {
      response: this.isMessageSurface() ? '' : '[达到最大工具调用轮次，请继续对话]',
      finalResponseVisible: !this.isMessageSurface(),
      messages,
      newMessages,
    };
  }

  /**
   * 处理需要显示输出的工具
   */
  private parseToolInputForCallback(argumentsJson: string): unknown {
    try {
      return JSON.parse(argumentsJson || '{}');
    } catch {
      return {
        _invalidJson: true,
        raw: argumentsJson,
      };
    }
  }

  private handleToolDisplay(toolCall: ToolCall, content: string, callbacks?: RunnerCallbacks): void {
    const toolName = toolCall.function.name;
    if (!callbacks?.onToolDisplay) {
      return;
    }

    if (toolName.startsWith('codex_job_')) {
      callbacks.onToolDisplay(toolName, content);
      return;
    }

    if (toolName === 'task_planner') {
      try {
        const args = JSON.parse(toolCall.function.arguments);
        if (args.action === 'create' || args.action === 'update') {
          callbacks.onToolDisplay(toolName, content);
        }
      } catch {
        callbacks.onToolDisplay(toolName, content);
      }
    }
  }

  private tryParseSkillActivation(
    toolCall: ToolCall,
    content: string,
  ): SkillActivationSignal | null {
    if (toolCall.function.name !== 'skill') {
      return null;
    }

    return parseSkillActivationSignal(content);
  }

  private buildTurnMessages(
    assistantMsg: Message,
    executionRecords: ToolExecutionRecord[],
    toolDefinitions: Map<string, ToolDefinition>,
  ): Message[] {
    const messages: Message[] = [];
    const transcriptRecords = executionRecords.filter(record =>
      this.shouldIncludeToolResult(record, toolDefinitions)
    );
    const transcriptToolCalls = this.normalizeToolCallsForTranscript(
      transcriptRecords.map(record => record.toolCall)
    );

    const assistant: Message = {
      role: 'assistant',
      content: assistantMsg.content,
      ...(transcriptToolCalls.length ? { tool_calls: transcriptToolCalls } : {}),
    };

    if (assistant.content || assistant.tool_calls?.length) {
      messages.push(assistant);
    }

    for (const record of transcriptRecords) {
      // 检测图片读取结果的特殊标记
      if (typeof record.toolContent === 'object' && record.toolContent && '_imageForNewMessage' in record.toolContent) {
        const imageData = record.toolContent as any;
        // tool result 包含文本 + 图片（避免产生连续的 user 消息）
        messages.push({
          role: 'tool',
          content: [
            { type: 'text', text: `已读取图片: ${imageData.filePath}` },
            imageData.imageBlock,
          ],
          tool_call_id: record.result.tool_call_id,
          name: record.result.name,
        });
      } else {
        // 正常的 tool result
        messages.push({
          role: 'tool',
          content: record.toolContent,
          tool_call_id: record.result.tool_call_id,
          name: record.result.name,
        });

        // 插入额外消息（如图片）
        if (record.newMessages) {
          messages.push(...record.newMessages);
        }
      }
    }

    return this.sanitizeToolTranscript(messages);
  }

  private buildProviderInputMessages(messages: Message[], transientHints: Message[]): Message[] {
    const sanitizedBase = messages.filter(message => {
      if (message.role !== 'system' || typeof message.content !== 'string') {
        return true;
      }
      return !message.content.startsWith(TRANSIENT_RUNNER_HINT_PREFIX);
    });

    const collapsed: Message[] = [];
    for (const message of sanitizedBase) {
      const previous = collapsed[collapsed.length - 1];
      if (
        previous
        && previous.role === 'assistant'
        && message.role === 'assistant'
        && !previous.tool_calls?.length
        && !message.tool_calls?.length
        && typeof previous.content === 'string'
        && typeof message.content === 'string'
        && previous.content.trim()
        && previous.content === message.content
      ) {
        continue;
      }
      collapsed.push(message);
    }

    if (transientHints.length === 0) {
      return collapsed;
    }

    return [...collapsed, ...transientHints];
  }

  private buildSkillBudgetHint(turn: number, hasWorkspaceEdit: boolean): Message | undefined {
    if (!this.activeSkillName?.startsWith('swebench-')) {
      return undefined;
    }
    const remaining = Math.max(0, this.maxTurns - turn + 1);
    let directive = 'Continue focused repository work.';
    if (this.isSwebenchFinalResponsePhase(turn)) {
      directive = this.activeSkillName === 'swebench-reviewer'
        ? 'Final decision turn. Do not call tools. Start the response with exactly REVIEW_DECISION: ACCEPT or REVIEW_DECISION: REVISE, then give one short reason and validation result.'
        : 'Final response turn. Do not call tools. Summarize the patch and the exact validation result.';
    } else if (this.isSwebenchValidationOnlyPhase(turn)) {
      directive = 'Editing is closed. Run the narrowest trusted post-patch validation now. Do not inspect or modify source.';
    } else if (this.activeSkillName === 'swebench-reviewer') {
      const closingStart = Math.max(2, this.maxTurns - 2);
      const concludeStart = Math.max(2, closingStart - 2);
      if (turn >= closingStart) {
        directive = `Investigation is closed. Use only a corrective edit or focused validation. Turn ${this.maxTurns} is the tool-free final decision.`;
      } else if (turn >= concludeStart) {
        directive = 'Conclude investigation now. Correct the candidate or run the narrowest validation; do not start another broad search.';
      }
    } else if (this.activeSkillName === 'swebench-recovery') {
      directive = 'The recovery plan and source excerpt are complete. Do not investigate. Create the source patch now, then run one focused validation.';
    } else if (this.activeSkillName === 'swebench-corrector') {
      directive = 'The correction plan and current source context are complete. Do not investigate. Apply the planned correction now, then run one focused validation.';
    } else if (this.activeSkillName === 'swebench-solver' && turn >= 11) {
      directive = 'Exploration is closed. Create or correct the candidate patch now; shell is available only for focused validation.';
    } else if (!hasWorkspaceEdit && remaining <= 4) {
      directive = 'No workspace edit has been recorded. Your next action must create the best defensible candidate patch; stop broad exploration.';
    } else if (!hasWorkspaceEdit && turn >= 6) {
      directive = 'No workspace edit has been recorded. Reproduce the failure or choose the owning code path now, then edit before further broad reading.';
    } else if (hasWorkspaceEdit && remaining <= 4) {
      directive = 'A workspace edit exists. Use the remaining budget only for focused validation and corrective edits.';
    }
    return {
      role: 'system',
      content: `${TRANSIENT_RUNNER_HINT_PREFIX} SWE-bench execution turn ${turn}/${this.maxTurns}; ${remaining} turns remain. ${directive}`,
    };
  }

  private selectActiveTools(
    allTools: ToolDefinition[],
    turn: number,
    reflectionRequired = false,
  ): ToolDefinition[] {
    if (this.activeSkillName?.startsWith('swebench-')) {
      const codingTools = new Set([
        'read_file',
        'grep',
        'glob',
        'edit_file',
        'write_file',
        'execute_shell',
        'write_reflection',
      ]);
      const scoped = allTools.filter(tool => codingTools.has(tool.name));
      if (this.isSwebenchFinalResponsePhase(turn)) {
        return [];
      }
      if (reflectionRequired) {
        return scoped.filter(tool => tool.name === 'write_reflection');
      }
      if (this.isSwebenchValidationOnlyPhase(turn)) {
        return scoped.filter(tool =>
          tool.name === 'execute_shell' || tool.name === 'write_reflection'
        );
      }
      if (this.isSwebenchEditValidationPhase(turn)) {
        return scoped.filter(tool =>
          tool.name === 'edit_file'
          || tool.name === 'write_file'
          || tool.name === 'execute_shell'
          || tool.name === 'write_reflection'
        );
      }
      return scoped;
    }
    return allTools;
  }

  private isSwebenchEditValidationPhase(turn: number): boolean {
    return (
      (this.activeSkillName === 'swebench-solver' && turn >= 11)
      || (this.activeSkillName === 'swebench-recovery' && turn >= 1)
      || (this.activeSkillName === 'swebench-corrector' && turn >= 1)
      || (
        this.activeSkillName === 'swebench-reviewer'
        && turn >= Math.max(2, this.maxTurns - 2)
        && turn < this.maxTurns
      )
    );
  }

  private isSwebenchValidationOnlyPhase(turn: number): boolean {
    return Boolean(
      this.activeSkillName?.startsWith('swebench-')
      && turn === Math.max(1, this.maxTurns - 1)
    );
  }

  private isSwebenchFinalResponsePhase(turn: number): boolean {
    return Boolean(
      this.activeSkillName?.startsWith('swebench-')
      && turn >= this.maxTurns
    );
  }

  private isFocusedValidationCommand(input: unknown): boolean {
    const value = input && typeof input === 'object'
      ? input as Record<string, unknown>
      : {};
    const command = String(value.command || value.shell_command || '').toLowerCase();
    if (/\bpython(?:\.exe)?\s+-c\b/.test(command)) {
      const correctionProbe = this.activeSkillName === 'swebench-recovery'
        || this.activeSkillName === 'swebench-corrector';
      const inspectionProbe = /\b(?:open|read_text|readlines|listdir|glob)\s*\(/.test(command);
      return correctionProbe && !inspectionProbe;
    }
    return [
      /\bpytest\b/,
      /\bpython(?:\.exe)?\s+-m\s+(?:unittest|pytest|compileall|py_compile)\b/,
      /\bmanage\.py\s+test\b/,
      /\bruntests\.py\b/,
      /\bpython(?:\.exe)?\s+(?:"[^"]*(?:test|spec)[^"]*\.py"|'[^']*(?:test|spec)[^']*\.py'|[^\s;&|]*(?:test|spec)[^\s;&|]*\.py)\b/,
      /\bnpm(?:\.cmd)?\s+(test|run\s+(test|lint|build|typecheck))\b/,
      /\bpnpm\s+(test|run\s+(test|lint|build|typecheck))\b/,
      /\byarn\s+(test|lint|build|typecheck)\b/,
      /\bcargo\s+test\b/,
      /\bgo\s+test\b/,
      /\bdotnet\s+test\b/,
      /\b(mvn|mvnw|gradle|gradlew)\b.*\btest\b/,
      /\b(tox|nox)\b/,
      /\bmake\s+(test|check|lint)\b/,
      /\b(tsc|eslint)\b/,
    ].some(pattern => pattern.test(command));
  }

  private isSwebenchEnvironmentMutation(input: unknown): boolean {
    const value = input && typeof input === 'object'
      ? input as Record<string, unknown>
      : {};
    const command = String(value.command || value.shell_command || '');
    return /\b(?:python(?:\.exe)?\s+-m\s+pip|pip(?:3|\.exe)?)\s+install\b[\s\S]*?(?:^|\s)-e(?:\s|=|$)/i
      .test(command);
  }

  private requiresDjangoRepositoryRunner(input: unknown): boolean {
    const value = input && typeof input === 'object'
      ? input as Record<string, unknown>
      : {};
    const command = String(value.command || value.shell_command || '');
    if (!/\bpytest\b/i.test(command) || /\bruntests\.py\b/i.test(command)) {
      return false;
    }
    const workingDirectory = this.toolExecutionContext?.workingDirectory;
    if (!workingDirectory) return false;
    return existsSync(join(workingDirectory, 'django'))
      && existsSync(join(workingDirectory, 'tests', 'runtests.py'));
  }

  private hasIntactValidationOutput(input: unknown): boolean {
    const value = input && typeof input === 'object'
      ? input as Record<string, unknown>
      : {};
    const command = String(value.command || value.shell_command || '')
      .replace(/2\s*>\s*&1/g, '');
    const shellSyntax = this.stripQuotedShellText(command);
    return !(
      /(^|[^|])\|([^|]|$)/.test(shellSyntax)
      || /(^|[^>])>(?!>)/.test(shellSyntax)
      || />>/.test(shellSyntax)
      || /(^|[^<])<(?!<)/.test(shellSyntax)
    );
  }

  private stripQuotedShellText(command: string): string {
    return command.replace(/"([^"\\]|\\.)*"|'([^'\\]|\\.)*'/g, '""');
  }

  private isCountableSwebenchShellFailure(result: ToolResult): boolean {
    if (result.status === 'blocked') return false;
    return ![
      'REFLECTION_REQUIRED',
      'VALIDATION_COMMAND_REQUIRED',
      'TOOL_NOT_AVAILABLE',
      'EDIT_REQUIRED',
      'AUXILIARY_FILE_NOT_ALLOWED',
      'SWEBENCH_ENV_MUTATION_NOT_ALLOWED',
      'DJANGO_REPOSITORY_RUNNER_REQUIRED',
      'VALIDATION_OUTPUT_MASKING_NOT_ALLOWED',
      'NO_CHANGES',
    ].includes(String(result.errorCode || ''));
  }

  private isAuxiliarySwebenchWrite(input: unknown): boolean {
    const value = input && typeof input === 'object'
      ? input as Record<string, unknown>
      : {};
    const filePath = String(value.file_path || '').replace(/\\/g, '/');
    const name = filePath.split('/').pop() || '';
    return /^_(read|inspect|tmp|debug|probe)/i.test(name);
  }

  private requiresInitialSwebenchEdit(toolName: string, hasWorkspaceEdit: boolean): boolean {
    return (
      !hasWorkspaceEdit
      && toolName !== 'edit_file'
      && toolName !== 'write_file'
      && (
        this.activeSkillName === 'swebench-recovery'
        || this.activeSkillName === 'swebench-corrector'
      )
    );
  }

  private hasReviewerDecision(content: unknown): boolean {
    return /\bREVIEW_DECISION:\s*(ACCEPT|REVISE)\b/i.test(String(content || ''));
  }

  private isMessageSurface(): boolean {
    const surface = this.toolExecutionContext?.surface;
    return surface === 'feishu' || surface === 'weixin' || surface === 'pet';
  }

  private getToolTranscriptMode(
    toolName: string,
    toolDefinitions: Map<string, ToolDefinition>,
  ): ToolTranscriptMode {
    return toolDefinitions.get(toolName)?.transcriptMode ?? 'default';
  }

  private shouldIncludeToolResult(
    record: ToolExecutionRecord,
    toolDefinitions: Map<string, ToolDefinition>,
  ): boolean {
    const transcriptMode = this.getToolTranscriptMode(record.toolName, toolDefinitions);
    return transcriptMode !== 'suppress' || Boolean(record.result.errorCode);
  }

  private shouldNormalizeOutboundRecord(
    record: ToolExecutionRecord,
    transcriptMode: ToolTranscriptMode,
  ): boolean {
    if (record.result.errorCode || record.result.ok === false) {
      return false;
    }

    return transcriptMode === 'outbound_message' || transcriptMode === 'outbound_file';
  }

  private buildOutboundAssistantMessage(
    record: ToolExecutionRecord,
    toolDefinitions: Map<string, ToolDefinition>,
  ): Message | null {
    const transcriptMode = this.getToolTranscriptMode(record.toolName, toolDefinitions);
    let args: Record<string, unknown> = {};

    try {
      args = JSON.parse(record.toolCall.function.arguments || '{}');
    } catch {
      return null;
    }

    if (transcriptMode === 'outbound_message') {
      const text = this.extractOutboundMessage(record.toolName, args);
      if (!text) {
        return null;
      }
      return {
        role: 'assistant',
        content: text,
      };
    }

    if (transcriptMode === 'outbound_file') {
      const fileName = typeof args.file_name === 'string' ? args.file_name.trim() : '';
      if (!fileName) {
        return null;
      }
      return {
        role: 'assistant',
        content: fileName,
      };
    }

    return null;
  }

  private extractOutboundMessage(
    toolName: string,
    args: Record<string, unknown>,
  ): string | null {
    if (toolName === 'reply') {
      const text = typeof args.message === 'string' ? args.message.trim() : '';
      return text || null;
    }

    if (toolName === 'feishu_mention') {
      const message = typeof args.message === 'string' ? args.message.trim() : '';
      const mentions = Array.isArray(args.mentions)
        ? args.mentions
          .map(item => typeof item === 'object' && item && typeof (item as { name?: unknown }).name === 'string'
            ? `@${String((item as { name: string }).name).trim()}`
            : '')
          .filter(Boolean)
        : [];
      const prefix = mentions.join(' ').trim();
      const combined = [prefix, message].filter(Boolean).join(' ').trim();
      return combined || null;
    }

    return null;
  }

  private async requestModelResponse(
    messages: Message[],
    activeTools: ToolDefinition[],
    callbacks?: RunnerCallbacks,
  ) {
    try {
      if (this.stream) {
        const streamCallbacks: StreamCallbacks = {
          onText: (text) => callbacks?.onText?.(text),
          onRetry: (attempt, maxRetries) => callbacks?.onRetry?.(attempt, maxRetries),
        };
        return await this.aiService.chatStream(messages, activeTools, streamCallbacks);
      }
      return await this.aiService.chat(messages, activeTools);
    } catch (error: any) {
      if (!this.isPromptTooLongError(error)) {
        throw error;
      }

      Logger.warning('检测到提示词超长，执行紧急上下文裁剪后重试一次');
      this.forceTrimForOverflow(messages);
      this.ensurePromptBudget(messages, activeTools);

      if (this.stream) {
        const streamCallbacks: StreamCallbacks = {
          onText: (text) => callbacks?.onText?.(text),
        };
        return await this.aiService.chatStream(messages, activeTools, streamCallbacks);
      }
      return await this.aiService.chat(messages, activeTools);
    }
  }

  private ensurePromptBudget(
    messages: Message[],
    tools: ToolDefinition[],
    promptBudget: number = this.maxPromptTokens,
  ): void {
    const toolTokens = estimateToolsTokens(tools);
    const effectivePromptBudget = Math.max(MIN_MESSAGE_BUDGET, Math.floor(promptBudget));
    const messageBudget = Math.max(MIN_MESSAGE_BUDGET, effectivePromptBudget - toolTokens);
    let messageTokens = estimateMessagesTokens(messages);

    if (messageTokens <= messageBudget) {
      return;
    }

    Logger.warning(
      `[上下文守门] 估算超预算: messages=${messageTokens}, tools=${toolTokens}, budget=${this.maxPromptTokens}`
    );

    // 纯机械裁剪（同步，不调用 AI）
    for (let pass = 0; pass < 3 && messageTokens > messageBudget; pass++) {
      const trimmed = this.hardTrimMessages(messages, messageBudget);
      this.replaceMessages(messages, trimmed);
      messageTokens = estimateMessagesTokens(messages);
    }

    if (messageTokens > messageBudget) {
      const minimal = this.buildMinimalFallback(messages);
      this.replaceMessages(messages, minimal);
      messageTokens = estimateMessagesTokens(messages);
    }

    Logger.info(
      `[上下文守门] 裁剪后: messages=${messageTokens}, tools=${toolTokens}, budget=${this.maxPromptTokens}`
    );
  }

  private forceTrimForOverflow(messages: Message[]): void {
    const before = estimateMessagesTokens(messages);
    const target = Math.max(MIN_MESSAGE_BUDGET, Math.floor(before * OVERFLOW_REDUCTION_RATIO));
    const trimmed = this.hardTrimMessages(messages, target);
    this.replaceMessages(messages, trimmed);
  }

  private hardTrimMessages(messages: Message[], targetTokens: number): Message[] {
    const system = messages.filter(msg => msg.role === 'system');
    const groups = this.groupTranscriptMessages(messages.filter(msg => msg.role !== 'system'));

    const recentCount = Math.min(8, groups.length);
    const oldGroups = groups
      .slice(0, -recentCount)
      .map(group => group.map(msg => this.shrinkMessage(msg, true)));
    const recentGroups = groups
      .slice(-recentCount)
      .map(group => group.map(msg => this.shrinkMessage(msg, false)));

    let candidate = this.sanitizeToolTranscript([
      ...system,
      ...oldGroups.flat(),
      ...recentGroups.flat(),
    ]);

    while (estimateMessagesTokens(candidate) > targetTokens && oldGroups.length > 0) {
      oldGroups.shift();
      candidate = this.sanitizeToolTranscript([
        ...system,
        ...oldGroups.flat(),
        ...recentGroups.flat(),
      ]);
    }

    while (estimateMessagesTokens(candidate) > targetTokens && recentGroups.length > 1) {
      recentGroups.shift();
      candidate = this.sanitizeToolTranscript([
        ...system,
        ...oldGroups.flat(),
        ...recentGroups.flat(),
      ]);
    }

    if (estimateMessagesTokens(candidate) > targetTokens && system.length > 1) {
      const trimmedSystem = [
        system[0],
        ...system.slice(1).map(msg => this.shrinkMessage(msg, true)),
      ];
      candidate = this.sanitizeToolTranscript([
        ...trimmedSystem,
        ...oldGroups.flat(),
        ...recentGroups.flat(),
      ]);
    }

    return candidate;
  }

  private groupTranscriptMessages(messages: Message[]): Message[][] {
    const groups: Message[][] = [];

    for (let i = 0; i < messages.length; i++) {
      const message = messages[i];

      if (message.role === 'tool') {
        continue;
      }

      if (message.role !== 'assistant' || !message.tool_calls?.length) {
        groups.push([message]);
        continue;
      }

      const toolCalls = this.normalizeToolCallsForTranscript(message.tool_calls);
      if (toolCalls.length === 0) {
        if (contentToString(message.content).trim()) {
          const assistantWithoutToolCalls: Message = { ...message };
          delete assistantWithoutToolCalls.tool_calls;
          groups.push([assistantWithoutToolCalls]);
        }
        continue;
      }

      const expectedToolCallIds = new Set(toolCalls.map(toolCall => toolCall.id));
      const group: Message[] = [message];
      let j = i + 1;

      while (j < messages.length && messages[j].role === 'tool') {
        const toolMessage = messages[j];
        if (toolMessage.tool_call_id && expectedToolCallIds.has(toolMessage.tool_call_id)) {
          group.push(toolMessage);
        }
        j++;
      }

      groups.push(group);
      i = j - 1;
    }

    return groups;
  }

  private sanitizeToolTranscript(messages: Message[]): Message[] {
    const sanitized: Message[] = [];

    for (let i = 0; i < messages.length; i++) {
      const message = messages[i];

      if (message.role === 'tool') {
        continue;
      }

      if (message.role !== 'assistant' || !message.tool_calls?.length) {
        sanitized.push(message);
        continue;
      }

      const toolCalls = this.normalizeToolCallsForTranscript(message.tool_calls);
      if (toolCalls.length === 0) {
        const assistantWithoutToolCalls: Message = { ...message };
        delete assistantWithoutToolCalls.tool_calls;
        if (contentToString(assistantWithoutToolCalls.content).trim()) {
          sanitized.push(assistantWithoutToolCalls);
        }
        continue;
      }

      const expectedToolCallIds = new Set(toolCalls.map(toolCall => toolCall.id));
      const seenToolCallIds = new Set<string>();
      const toolMessages: Message[] = [];
      let j = i + 1;

      while (j < messages.length && messages[j].role === 'tool') {
        const toolMessage = messages[j];
        const toolCallId = toolMessage.tool_call_id;
        if (toolCallId && expectedToolCallIds.has(toolCallId) && !seenToolCallIds.has(toolCallId)) {
          seenToolCallIds.add(toolCallId);
          toolMessages.push(toolMessage);
        }
        j++;
      }

      if (seenToolCallIds.size === expectedToolCallIds.size) {
        sanitized.push({
          ...message,
          tool_calls: toolCalls,
        }, ...toolMessages);
      } else {
        const assistantWithoutToolCalls: Message = { ...message };
        delete assistantWithoutToolCalls.tool_calls;
        if (contentToString(assistantWithoutToolCalls.content).trim()) {
          sanitized.push(assistantWithoutToolCalls);
        }
      }

      i = j - 1;
    }

    return sanitized;
  }

  private normalizeToolCallsForTranscript(toolCalls: ToolCall[] | undefined): ToolCall[] {
    if (!toolCalls?.length) {
      return [];
    }

    const seen = new Set<string>();
    const normalized: ToolCall[] = [];

    for (const toolCall of toolCalls) {
      if (!toolCall.id || seen.has(toolCall.id)) {
        continue;
      }
      seen.add(toolCall.id);
      normalized.push(toolCall);
    }

    return normalized;
  }

  private buildMinimalFallback(messages: Message[]): Message[] {
    const system = messages.find(msg => msg.role === 'system');
    const nonSystem = messages.filter(msg => msg.role !== 'system');
    const tail = this.groupTranscriptMessages(nonSystem)
      .slice(-2)
      .flatMap(group => group.map(msg => this.shrinkMessage(msg, true)));

    const result: Message[] = [];
    if (system) {
      result.push(this.shrinkMessage(system, true));
    }
    result.push(...tail);

    return this.sanitizeToolTranscript(result);
  }

  private shrinkMessage(message: Message, aggressive: boolean): Message {
    const maxChars = this.resolveMessageCharLimit(message, aggressive);
    const content = message.content || '';
    let nextContent = content;

    if (content.length > maxChars) {
      nextContent = content.slice(0, maxChars) + `\n...[已截断，原始 ${content.length} 字符]`;
    }

    if (message.role === 'tool') {
      const toolName = message.name || 'unknown';
      nextContent = `[tool:${toolName}] 历史输出已省略`;
    }

    const next: Message = {
      ...message,
      content: nextContent,
    };

    if (next.tool_calls?.length) {
      next.tool_calls = next.tool_calls.map(toolCall => ({
        ...toolCall,
        function: {
          ...toolCall.function,
          arguments: this.shrinkToolArguments(
            toolCall.function.arguments,
            aggressive ? MAX_AGGRESSIVE_TOOL_ARGUMENT_CHARS : MAX_SHRUNK_TOOL_ARGUMENT_CHARS,
          ),
        },
      }));
    }

    return next;
  }

  private shrinkToolArguments(args: string, maxChars: number): string {
    if (!args || args.length <= maxChars) {
      return args;
    }

    let preview = args.slice(0, maxChars);
    try {
      const parsed = JSON.parse(args);
      preview = JSON.stringify(parsed).slice(0, maxChars);
    } catch {
      // Keep the raw prefix below; historical malformed args should stay harmless.
    }

    return JSON.stringify({
      _truncated: true,
      preview,
      originalChars: args.length,
    });
  }

  private resolveMessageCharLimit(message: Message, aggressive: boolean): number {
    if (message.role === 'system') return aggressive ? 1200 : 2400;
    if (message.role === 'user') return aggressive ? 600 : 1200;
    if (message.role === 'assistant') return aggressive ? 400 : 900;
    return aggressive ? 120 : 240;
  }

  private replaceMessages(target: Message[], next: Message[]): void {
    target.length = 0;
    target.push(...next);
  }

  private recordCostEvent(
    eventType: CostEventInput['eventType'],
    turn: number,
    input: Partial<CostEventInput> = {},
  ): void {
    const config = ConfigManager.getConfig();
    CostEventStore.recordAsync({
      eventType,
      provider: process.env.XIAOBA_LLM_PROVIDER || config.provider,
      model: process.env.XIAOBA_LLM_MODEL || config.model,
      phase: input.phase || this.activeSkillName || 'conversation',
      skillName: this.activeSkillName,
      identity: this.toolExecutionContext,
      sessionType: this.toolExecutionContext?.surface,
      turn,
      ...input,
      metadata: {
        ...(input.metadata || {}),
        ...(this.toolExecutionContext?.runId ? { runId: this.toolExecutionContext.runId } : {}),
      },
    });
  }

  private async evaluateCostBudget(turn: number, estimatedPromptTokens: number): Promise<CostBudgetEvaluationResult | null> {
    try {
      const config = ConfigManager.getConfig();
      const result = await evaluateCostBudgetPolicy({
        identity: this.toolExecutionContext,
        provider: process.env.XIAOBA_LLM_PROVIDER || config.provider,
        model: process.env.XIAOBA_LLM_MODEL || config.model,
        estimatedPromptTokens,
        turn,
      });
      return result.enabled ? result : null;
    } catch (error: any) {
      Logger.warning(`[${this.sessionLabel}Turn ${turn}] cost budget evaluation failed: ${error.message}`);
      return null;
    }
  }

  private recordBudgetDecisionEvents(turn: number, evaluation: CostBudgetEvaluationResult): void {
    for (const decision of evaluation.decisions) {
      if (decision.level === 'allow') continue;
      this.recordCostEvent('budget_decision', turn, {
        estimatedPromptTokens: evaluation.estimatedPromptTokens,
        estimatedCostUsd: evaluation.estimatedPromptCostUsd,
        budgetDecision: `${decision.level}:${decision.code}`,
        metadata: {
          decision,
          budget: {
            path: evaluation.path,
            tenantId: evaluation.tenantId,
            daily: evaluation.daily,
            rule: evaluation.rule,
          },
        },
      });
      deliverCostAlertAsync({
        decision,
        tenantId: evaluation.tenantId,
        provider: evaluation.provider,
        model: evaluation.model,
        turn,
        identity: this.toolExecutionContext,
        metadata: {
          daily: evaluation.daily,
          rule: evaluation.rule,
        },
      });
      Logger.warning(
        `[${this.sessionLabel}Turn ${turn}] cost budget ${decision.level}: ${decision.code} `
        + `(projected=${decision.projected ?? '-'}, threshold=${decision.threshold ?? '-'})`,
      );
    }
  }

  private resolvePromptBudget(maxContextTokens?: number): number {
    return resolveModelContextCapacity(maxContextTokens).maxPromptTokens;
  }

  private isPromptTooLongError(error: any): boolean {
    const text = String(error?.message || error || '').toLowerCase();
    return (
      text.includes('prompt is too long') ||
      text.includes('maximum context length') ||
      text.includes('context_length_exceeded') ||
      text.includes('input is too long') ||
      text.includes('premature close')
    );
  }

  // ─── 429 重试逻辑 ──────────────────────────────────

  private static readonly MAX_RETRIES = 2;
  private static readonly RETRY_BASE_DELAY_MS = 5000;
  private static readonly RATE_LIMIT_ERROR_CODES = new Set([
    'RATE_LIMIT',
    'HTTP_429',
    'TOO_MANY_REQUESTS',
  ]);

  private static hasRateLimitMarkers(text: string): boolean {
    if (!text) {
      return false;
    }

    const lower = text.toLowerCase();
    if (
      lower.includes('rate limit')
      || lower.includes('too many requests')
      || lower.includes('频率受限')
      || lower.includes('限流')
    ) {
      return true;
    }

    return /(status(?:\s*code)?|http(?:\s*status)?|错误码|code)\s*[:=]?\s*429\b/i.test(text)
      || /\b429\b.{0,24}(too many requests|rate limit|频率受限|限流)/i.test(text)
      || /(too many requests|rate limit|频率受限|限流).{0,24}\b429\b/i.test(text);
  }

  /** 检测工具结果是否为 429 限流错误（避免把正文里的数字 429 误判为限流） */
  private static isRateLimitError(result: ToolResult): boolean {
    const content = String(result.content || '');
    if (result.errorCode && ConversationRunner.RATE_LIMIT_ERROR_CODES.has(result.errorCode)) {
      return true;
    }

    const isFailure = result.ok === false
      || Boolean(result.errorCode)
      || result.retryable === true;

    if (!isFailure) {
      return false;
    }

    return ConversationRunner.hasRateLimitMarkers(content);
  }

  /** 带 429 重试的工具执行 */
  private async executeToolWithRetry(
    toolCall: ToolCall,
    messages: Message[],
    context: Partial<ToolExecutionContext>,
    turn: number,
  ): Promise<ToolResult> {
    let lastResult = await this.toolExecutor.executeTool(toolCall, messages, context);
    let retryCount = 0;

    for (let attempt = 1; attempt <= ConversationRunner.MAX_RETRIES; attempt++) {
      if (!ConversationRunner.isRateLimitError(lastResult)) {
        lastResult.retryCount = retryCount;
        return lastResult;
      }
      const delay = ConversationRunner.RETRY_BASE_DELAY_MS * attempt;
      Logger.warning(`[${this.sessionLabel}Turn ${turn}] ${toolCall.function.name} 触发限流 (429)，${delay}ms 后重试 (${attempt}/${ConversationRunner.MAX_RETRIES})`);
      await new Promise(resolve => setTimeout(resolve, delay));
      retryCount += 1;
      lastResult = await this.toolExecutor.executeTool(toolCall, messages, context);
    }

    lastResult.retryCount = retryCount;
    return lastResult;
  }
}
