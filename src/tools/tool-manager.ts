import { Tool, ToolDefinition, ToolCall, ToolResult, ToolExecutionContext, ToolExecutor } from '../types/tool';
import { ContentBlock } from '../types';
import { Logger } from '../utils/logger';
import { ReadTool } from './read-tool';
import { WriteTool } from './write-tool';
import { ShellTool } from './bash-tool';
import { EditTool } from './edit-tool';
import { GlobTool } from './glob-tool';
import { GrepTool } from './grep-tool';
import { SkillTool } from './skill-tool';
import { SendFileTool } from './send-file-tool';
import { SendTextTool } from './send-text-tool';
import { IngestLogTool } from './ingest-log-tool';
import { InspectEvidenceTool } from './inspect-evidence-tool';
import { SpawnSubagentTool } from './spawn-subagent-tool';
import { CheckSubagentTool } from './check-subagent-tool';
import { StopSubagentTool } from './stop-subagent-tool';
import { ResumeSubagentTool } from './resume-subagent-tool';
import { AskParentTool } from './ask-parent-tool';
import {
  artifactManifestForTool,
  classifyToolOutput as classifyStructuredToolOutput,
  deliveryEvidenceForTool,
  deliveryReceiptForTool,
  isStructuredToolOutput,
  toolOutputContent,
} from '../utils/tool-result-evidence';
import { authorizeToolExecution } from './authorization/tool-authorization';
import * as path from 'path';

/**
 * 工具名别名映射（Claude Code 工具名 → XiaoBa 内部注册名）
 */
const TOOL_NAME_ALIASES: Record<string, string> = {
  Bash: 'execute_shell',
  bash: 'execute_shell',
  Shell: 'execute_shell',
  execute_bash: 'execute_shell',
  Read: 'read_file',
  Write: 'write_file',
  Edit: 'edit_file',
};

function resolveToolName(name: string): string {
  return TOOL_NAME_ALIASES[name] ?? name;
}

function isRateLimitLikeMessage(message: string): boolean {
  const lower = message.toLowerCase();
  return lower.includes('rate limit')
    || lower.includes('too many requests')
    || lower.includes('频率受限')
    || lower.includes('限流')
    || /(status(?:\s*code)?|http(?:\s*status)?|错误码|code)\s*[:=]?\s*429\b/i.test(message)
    || /\b429\b.{0,24}(too many requests|rate limit|频率受限|限流)/i.test(message)
    || /(too many requests|rate limit|频率受限|限流).{0,24}\b429\b/i.test(message);
}

function classifyToolOutput(output: string | ContentBlock[]): {
  ok: boolean;
  errorCode?: string;
  retryable?: boolean;
} {
  if (typeof output !== 'string') {
    return { ok: true };
  }

  if (/^执行被阻止[:：]/.test(output)) {
    return { ok: false, errorCode: 'POLICY_DENIED', retryable: false };
  }

  if (/^(错误|文件不存在|读取文件失败|写入文件失败|文件发送失败|当前不在聊天会话中)/.test(output)) {
    return { ok: false, errorCode: 'TOOL_EXECUTION_ERROR', retryable: false };
  }

  return { ok: true };
}

/**
 * 工具管理器 - 管理所有可用的工具
 */
export class ToolManager implements ToolExecutor {
  private tools: Map<string, Tool> = new Map();
  private workingDirectory: string;
  private contextDefaults: Partial<ToolExecutionContext>;
  private extraTools: Tool[];

  constructor(
    workingDirectory: string = process.cwd(),
    contextDefaults: Partial<ToolExecutionContext> = {},
    extraTools: Tool[] = [],
  ) {
    this.workingDirectory = workingDirectory;
    this.contextDefaults = contextDefaults;
    this.extraTools = extraTools;
    this.registerDefaultTools();
  }

  private registerDefaultTools(): void {
    // 基础文件工具 (6)
    this.registerTool(new ReadTool());
    this.registerTool(new WriteTool());
    this.registerTool(new EditTool());
    this.registerTool(new GlobTool());
    this.registerTool(new GrepTool());
    this.registerTool(new ShellTool());

    // 通信工具 (2)
    this.registerTool(new SendTextTool());
    this.registerTool(new SendFileTool());
    this.registerTool(new IngestLogTool());
    this.registerTool(new InspectEvidenceTool());

    // 元工具
    this.registerTool(new SpawnSubagentTool());

    // Sub-Agent 管理 (2)
    this.registerTool(new CheckSubagentTool());
    this.registerTool(new StopSubagentTool());
    this.registerTool(new ResumeSubagentTool());
    this.registerTool(new AskParentTool());

    // Skill 调用 (1)
    this.registerTool(new SkillTool());

    // 额外工具由组合层注入，基础 runtime 不直接依赖 role registry。
    for (const tool of this.extraTools) {
      this.registerTool(tool);
    }
  }

  registerTool(tool: Tool): void {
    this.tools.set(tool.definition.name, tool);
  }

  setContextDefaults(contextDefaults: Partial<ToolExecutionContext>): void {
    this.contextDefaults = {
      ...this.contextDefaults,
      ...contextDefaults,
    };
  }

  /**
   * 获取所有工具定义（直接返回全部，不再过滤）
   */
  getToolDefinitions(): ToolDefinition[] {
    const allowed = this.allowedToolNames();
    return Array.from(this.tools.values())
      .filter(tool => !allowed || allowed.has(tool.definition.name))
      .map(tool => tool.definition);
  }

  /**
   * 执行工具调用
   */
  async executeTool(
    toolCall: ToolCall,
    conversationHistory?: any[],
    contextOverrides?: Partial<ToolExecutionContext>,
  ): Promise<ToolResult> {
    const toolName = resolveToolName(toolCall.function.name);
    const tool = this.tools.get(toolName);
    const allowed = this.allowedToolNames(contextOverrides);
    if (allowed && !allowed.has(toolName)) {
      return {
        tool_call_id: toolCall.id,
        role: 'tool',
        name: toolName,
        content: `Execution blocked: tool "${toolName}" is not enabled for this surface task.`,
        status: 'blocked',
        ok: false,
        errorCode: 'SURFACE_TOOL_NOT_ALLOWED',
        retryable: false,
      };
    }

    if (!tool) {
      return {
        tool_call_id: toolCall.id,
        role: 'tool',
        name: toolName,
        content: `错误：未找到工具 "${toolName}"`,
        status: 'failure',
        ok: false,
        errorCode: 'TOOL_NOT_FOUND',
        retryable: false,
      };
    }

    try {
      const context: ToolExecutionContext = {
        workingDirectory: this.workingDirectory,
        conversationHistory: conversationHistory || [],
        ...this.contextDefaults,
        ...contextOverrides,
      };

      let args: unknown;
      try {
        args = JSON.parse(toolCall.function.arguments);
      } catch (error: any) {
        return {
          tool_call_id: toolCall.id,
          role: 'tool',
          name: toolCall.function.name,
          content: `工具参数解析错误: ${error.message}`,
          status: 'failure',
          ok: false,
          errorCode: 'INVALID_TOOL_ARGUMENTS',
          retryable: false,
        };
      }

      const taskBudgetGuard = validateBoundedSurfaceToolCall(toolName, args, context, conversationHistory || []);
      if (taskBudgetGuard) {
        return {
          tool_call_id: toolCall.id,
          role: 'tool',
          name: toolCall.function.name,
          content: `Execution blocked: ${taskBudgetGuard.message}`,
          status: 'blocked',
          ok: false,
          errorCode: taskBudgetGuard.errorCode,
          retryable: false,
        };
      }

      const authorization = authorizeToolExecution({
        toolName,
        requestedName: toolCall.function.name,
        args,
        context,
      });
      if (!authorization.allowed) {
        return {
          tool_call_id: toolCall.id,
          role: 'tool',
          name: toolCall.function.name,
          content: `Execution blocked: ${authorization.reason}`,
          status: 'blocked',
          ok: false,
          errorCode: authorization.errorCode,
          retryable: false,
          auditEvidence: { ...authorization.auditEvidence, ...(context.runId ? { runId: context.runId } : {}) },
        };
      }

      const output = await tool.execute(args, context);
      const classification = classifyStructuredToolOutput(output);
      const outputContent = toolOutputContent(output);
      const structuredOutput = isStructuredToolOutput(output) ? output : undefined;

      // 处理特殊返回格式（如图片需要额外消息）
      if (output && typeof output === 'object' && 'toolContent' in output && 'newMessages' in output) {
        const specialOutput = output as { toolContent: string; newMessages: any[] };
        return {
          tool_call_id: toolCall.id,
          role: 'tool',
          name: toolCall.function.name,
          content: specialOutput.toolContent,
          status: 'success',
          ok: true,
          controlSignal: tool.definition.controlMode,
          newMessages: specialOutput.newMessages,
        };
      }

      return {
        tool_call_id: toolCall.id,
        role: 'tool',
        name: toolCall.function.name,
        content: outputContent,
        status: classification.status,
        ok: classification.ok,
        errorCode: classification.errorCode,
        retryable: classification.retryable,
        artifactManifest: structuredOutput?.artifactManifest
          ?? artifactManifestForTool(toolName, args, context, classification.ok),
        deliveryEvidence: structuredOutput?.deliveryEvidence
          ?? deliveryEvidenceForTool(toolName, args, context, classification.ok),
        deliveryReceipt: structuredOutput?.deliveryReceipt
          ?? deliveryReceiptForTool(toolName, args, context, classification.ok, classification.errorCode),
        sandboxEvidence: structuredOutput?.sandboxEvidence,
        auditEvidence: { ...authorization.auditEvidence, ...(context.runId ? { runId: context.runId } : {}) },
        newMessages: structuredOutput?.newMessages,
        controlSignal: tool.definition.controlMode,
      };
    } catch (error: any) {
      const message = String(error?.message || error || '');
      const isRateLimit = isRateLimitLikeMessage(message);
      return {
        tool_call_id: toolCall.id,
        role: 'tool',
        name: toolCall.function.name,
        content: `工具执行错误: ${message}`,
        status: 'failure',
        ok: false,
        errorCode: isRateLimit ? 'RATE_LIMIT' : 'TOOL_EXECUTION_ERROR',
        retryable: isRateLimit,
      };
    }
  }

  private allowedToolNames(contextOverrides?: Partial<ToolExecutionContext>): Set<string> | undefined {
    const raw = contextOverrides?.allowedToolNames ?? this.contextDefaults.allowedToolNames;
    if (!Array.isArray(raw)) return undefined;
    return new Set(raw.filter(name => typeof name === 'string' && name.trim()).map(name => name.trim()));
  }

  getToolCount(): number {
    return this.tools.size;
  }

  getTool<T extends Tool = Tool>(name: string): T | undefined {
    return this.tools.get(name) as T | undefined;
  }

  getAllTools(): Tool[] {
    return Array.from(this.tools.values());
  }
}

function validateBoundedSurfaceToolCall(
  toolName: string,
  args: unknown,
  context: ToolExecutionContext,
  conversationHistory: any[],
): { message: string; errorCode: string } | undefined {
  if (!context.boundedTask || !['glob', 'grep'].includes(toolName) || !args || typeof args !== 'object') {
    return undefined;
  }

  const values = args as Record<string, unknown>;
  const pattern = String(values.pattern || '').trim();
  if (toolName === 'glob' && ['**/*', '**/**', '*'].includes(pattern)) {
    return { message: 'Room tasks cannot use an unbounded glob pattern. Read the explicitly named files first, or use one targeted path/pattern such as "dashboard/*.md".', errorCode: 'ROOM_GLOB_TOO_BROAD' };
  }

  if (toolName === 'grep') {
    const searchPath = String(values.path || '').trim();
    const resolved = path.resolve(context.workingDirectory, searchPath || '.');
    if (resolved === path.resolve(context.workingDirectory)) {
      return { message: 'Room tasks cannot grep the repository root. Search one named file or a targeted subdirectory so the Dashboard event loop remains responsive.', errorCode: 'ROOM_GREP_TOO_BROAD' };
    }
  }

  if (roomRequestNamesAFile(conversationHistory)) {
    return { message: `This Room request already names a file. Use read_file on that path instead of ${toolName} so the bounded task can reserve a turn for its final answer.`, errorCode: toolName === 'grep' ? 'ROOM_GREP_TOO_BROAD' : 'ROOM_GLOB_TOO_BROAD' };
  }

  return undefined;
}

function roomRequestNamesAFile(conversationHistory: any[]): boolean {
  return conversationHistory.some(message => {
    if (message?.role !== 'user' || typeof message?.content !== 'string') return false;
    return /(?:^|[\s`"'])(?:[A-Za-z0-9_.-]+\/)+[A-Za-z0-9_.-]+\.[A-Za-z0-9_-]+(?:$|[\s`"',.:;!?])/m.test(message.content);
  });
}
