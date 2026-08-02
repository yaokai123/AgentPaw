import { ContentBlock } from './index';
import { RuntimeIdentityContext } from './runtime-identity';

/**
 * 工具参数定义
 */
export interface ToolParameter {
  type: string;
  description?: string;
  required?: boolean;
  enum?: string[];
  items?: ToolParameter | {
    type: string;
    properties?: Record<string, ToolParameter>;
    required?: string[];
  };
  properties?: Record<string, ToolParameter>;
  default?: any;
}

/**
 * 工具定义
 */
export type ToolTranscriptMode = 'default' | 'outbound_message' | 'outbound_file' | 'suppress';
export type ToolControlMode = 'pause_turn';
export type ToolResultStatus = 'success' | 'failure' | 'timeout' | 'cancelled' | 'blocked';
export type ToolArtifactAction = 'created' | 'updated' | 'sent';
export type ToolWorkflowSideEffect = 'none' | 'workspace_read' | 'workspace_write' | 'external';
export type ToolWorkflowIdempotency = 'idempotent' | 'unknown' | 'non_idempotent';

/** Declarative metadata consumed by the restricted workflow executor. */
export interface ToolWorkflowMetadata {
  eligible: boolean;
  sideEffect: ToolWorkflowSideEffect;
  idempotency: ToolWorkflowIdempotency;
  defaultTimeoutMs?: number;
  retryLimit?: number;
  requiresApproval?: boolean;
  /** Required for any future workspace/external workflow node; absent means ineligible. */
  writeContract?: {
    idempotencyKeyStrategy: 'run_node_attempt';
    recovery: 'resume_safe';
    verifierId: string;
    verifierRequiredBeforeSuccess: true;
  };
}

export interface ToolArtifactManifestItem {
  path: string;
  type: string;
  action: ToolArtifactAction;
}

export interface ToolDeliveryEvidence {
  type: 'text' | 'file';
  status: 'sent' | 'failed';
  surface?: ToolSurface;
  chatId?: string;
  textPreview?: string;
  textLength?: number;
  filePath?: string;
  fileName?: string;
}

/**
 * A delivery receipt records the outcome of one outbound attempt. `accepted`
 * means the configured surface callback accepted the handoff; it is not a
 * claim that an external user opened the file.
 */
export interface DeliveryReceipt {
  schemaVersion: 1;
  receiptId: string;
  type: 'text' | 'file';
  status: 'accepted' | 'failed';
  surface?: ToolSurface;
  chatId?: string;
  attemptedAt: string;
  fileName?: string;
  fileSizeBytes?: number;
  sha256?: string;
  errorCode?: string;
}

export interface ToolSandboxEvidence {
  type: 'docker';
  enabled: boolean;
  image: string;
  workdir: string;
  mountSource: string;
  mountTarget: string;
  mountMode: 'ro' | 'rw';
  network: 'none' | string;
  cpus?: string;
  memory?: string;
  timeoutMs: number;
  exitCode?: number | null;
  timedOut?: boolean;
}

export interface ToolAuditEvidence {
  type: 'tool_authorization';
  decision: 'allowed' | 'denied';
  toolName: string;
  requestedName?: string;
  reason?: string;
  policyId: string;
  risk: 'low' | 'medium' | 'high';
  resourceScope?: string;
  resourceType?: string;
  resourceAction?: string;
  resourceSensitivity?: 'public' | 'internal' | 'sensitive' | 'secret';
  argsPreview?: string;
  tenantId?: string;
  workspaceId?: string;
  userId?: string;
  agentId?: string;
  sessionId?: string;
  taskId?: string;
  runId?: string;
  roleName?: string;
  timestamp: string;
}

export interface ToolEvidenceReference {
  nodeId: string;
  backend?: 'filesystem' | string;
  rawPath: string;
  ledgerPath: string;
  canvasPath: string;
  summary: string;
  contentChars: number;
}

export interface ToolStructuredOutput {
  content: string | ContentBlock[];
  status?: ToolResultStatus;
  ok?: boolean;
  errorCode?: string;
  retryable?: boolean;
  retryCount?: number;
  artifactManifest?: ToolArtifactManifestItem[];
  deliveryEvidence?: ToolDeliveryEvidence[];
  deliveryReceipt?: DeliveryReceipt;
  sandboxEvidence?: ToolSandboxEvidence;
  newMessages?: import('./index').Message[];
}

export type ToolOutput = string | ContentBlock[] | ToolStructuredOutput;

export interface ToolDefinition {
  name: string;
  description: string;
  parameters: {
    type: 'object';
    properties: Record<string, ToolParameter>;
    required?: string[];
  };
  /**
   * 控制工具结果如何进入后续 transcript。
   * default: 保留 tool_result；
   * outbound_message/outbound_file: 成功后折叠为用户已看到的外发结果。
   * suppress: 成功后不进入后续 transcript（适合控制类工具）。
   */
  transcriptMode?: ToolTranscriptMode;
  /**
   * 控制工具对当前 run 的控制语义。
   * 例如 pause_turn 会显式结束当前这一轮推理，等待新的外部事件。
   */
  controlMode?: ToolControlMode;
  /**
   * Marks whether this tool can be called by the restricted workflow executor.
   * Absence is deliberately treated as ineligible to avoid changing existing
   * conversational tool permissions by accident.
   */
  workflow?: ToolWorkflowMetadata;
}

/**
 * 工具调用请求
 */
export interface ToolCall {
  id: string;
  type: 'function';
  function: {
    name: string;
    arguments: string; // JSON字符串
  };
}

/**
 * 工具调用结果
 */
export interface ToolResult {
  tool_call_id: string;
  role: 'tool';
  name: string;
  content: string | import('./index').ContentBlock[];
  status?: ToolResultStatus;
  ok?: boolean;
  errorCode?: string;
  retryable?: boolean;
  retryCount?: number;
  durationMs?: number;
  artifactManifest?: ToolArtifactManifestItem[];
  deliveryEvidence?: ToolDeliveryEvidence[];
  deliveryReceipt?: DeliveryReceipt;
  sandboxEvidence?: ToolSandboxEvidence;
  auditEvidence?: ToolAuditEvidence;
  evidenceReference?: ToolEvidenceReference;
  controlSignal?: ToolControlMode;
  newMessages?: import('./index').Message[];
}

export type ToolSurface = 'cli' | 'feishu' | 'weixin' | 'pet' | 'agent' | 'research' | 'unknown';
export type ToolPermissionProfile = 'strict' | 'default' | 'relaxed';

/**
 * 平台通道回调（通过 ToolExecutionContext 传递给工具，替代 bind/unbind 模式）
 * 飞书、微信等平台共用此接口，chatId 对应各平台的会话标识。
 */
export interface ChannelCallbacks {
  /** 当前会话的 chatId（飞书 chatId / 微信会话 ID） */
  chatId: string;
  /** 发送文本消息 */
  reply: (chatId: string, text: string) => Promise<void>;
  /** 发送文件 */
  sendFile: (chatId: string, filePath: string, fileName: string) => Promise<void>;
}

/** @deprecated Use ChannelCallbacks instead */
export type FeishuChannelCallbacks = ChannelCallbacks;

/**
 * 工具执行上下文
 */
export interface ToolExecutionContext extends RuntimeIdentityContext {
  workingDirectory: string;
  conversationHistory: any[];
  surface?: ToolSurface;
  permissionProfile?: ToolPermissionProfile;
  runId?: string;
  abortSignal?: AbortSignal;
  activeSkillName?: string;
  roleName?: string;
  /** Optional surface-scoped tool allowlist. Omit to preserve all registered tools. */
  allowedToolNames?: string[];
  /** Applies short-task execution safeguards without changing the public surface type. */
  boundedTask?: boolean;
  /** 平台通道回调（飞书/微信等聊天会话时由平台层注入） */
  channel?: ChannelCallbacks;
}

/**
 * 工具接口
 */
export interface Tool {
  definition: ToolDefinition;
  execute(args: any, context: ToolExecutionContext): Promise<ToolOutput>;
}

/**
 * 工具执行器接口 — ConversationRunner 依赖此抽象
 * ToolManager 和 AgentToolExecutor 均实现此接口
 */
export interface ToolExecutor {
  getToolDefinitions(allowedNames?: string[]): ToolDefinition[];
  executeTool(
    toolCall: ToolCall,
    conversationHistory?: any[],
    contextOverrides?: Partial<ToolExecutionContext>
  ): Promise<ToolResult>;
}
