import * as path from 'path';
import { ContentBlock } from '../types';
import {
  ToolArtifactManifestItem,
  ToolDeliveryEvidence,
  ToolExecutionContext,
  ToolOutput,
  ToolStructuredOutput,
  ToolResultStatus,
} from '../types/tool';

export interface ToolOutputClassification {
  ok: boolean;
  status: ToolResultStatus;
  errorCode?: string;
  retryable?: boolean;
}

export function isStructuredToolOutput(output: ToolOutput): output is ToolStructuredOutput {
  return Boolean(
    output
    && typeof output === 'object'
    && !Array.isArray(output)
    && 'content' in output
  );
}

export function toolOutputContent(output: ToolOutput): string | ContentBlock[] {
  return isStructuredToolOutput(output) ? output.content : output;
}

export function classifyToolOutput(output: ToolOutput): ToolOutputClassification {
  if (isStructuredToolOutput(output)) {
    const fallback = classifyToolOutput(output.content);
    return {
      ok: output.ok ?? fallback.ok,
      status: output.status ?? fallback.status,
      errorCode: output.errorCode ?? fallback.errorCode,
      retryable: output.retryable ?? fallback.retryable,
    };
  }

  if (typeof output !== 'string') {
    return { ok: true, status: 'success' };
  }

  if (/^(execution blocked|执行被阻止|blocked|permission denied|access denied)/i.test(output)) {
    return { ok: false, status: 'blocked', errorCode: 'POLICY_DENIED', retryable: false };
  }

  if (/timeout|timed out|超时/i.test(output)) {
    return { ok: false, status: 'timeout', errorCode: 'TOOL_TIMEOUT', retryable: false };
  }

  if (/rate limit|too many requests|429|限流/i.test(output)) {
    return { ok: false, status: 'failure', errorCode: 'RATE_LIMIT', retryable: true };
  }

  if (/^(error|failed|failure|tool execution error|file does not exist|file_path cannot be empty|file_name cannot be empty|current session has no channel|错误|文件不存在|读取文件失败|写入文件失败|文件发送失败|当前不在聊天会话中)/i.test(output)) {
    return { ok: false, status: 'failure', errorCode: 'TOOL_EXECUTION_ERROR', retryable: false };
  }

  return { ok: true, status: 'success' };
}

export function artifactManifestForTool(
  toolName: string,
  args: unknown,
  context: ToolExecutionContext,
  ok: boolean,
): ToolArtifactManifestItem[] | undefined {
  if (!ok) {
    return undefined;
  }

  const record = args && typeof args === 'object' ? args as Record<string, unknown> : {};
  const filePath = typeof record.file_path === 'string'
    ? record.file_path
    : typeof record.path === 'string'
      ? record.path
      : '';

  if (!filePath) {
    return undefined;
  }

  const normalizedPath = path.isAbsolute(filePath)
    ? filePath
    : path.join(context.workingDirectory, filePath);
  const type = artifactType(normalizedPath);

  if (toolName === 'send_file') {
    return [{ path: normalizedPath, type, action: 'sent' }];
  }

  if (toolName === 'write_file') {
    return [{ path: normalizedPath, type, action: 'created' }];
  }

  if (toolName === 'edit_file') {
    return [{ path: normalizedPath, type, action: 'updated' }];
  }

  return undefined;
}

export function deliveryEvidenceForTool(
  toolName: string,
  args: unknown,
  context: ToolExecutionContext,
  ok: boolean,
): ToolDeliveryEvidence[] | undefined {
  if (!context.channel) {
    return undefined;
  }

  const record = args && typeof args === 'object' ? args as Record<string, unknown> : {};

  if (toolName === 'send_text') {
    const text = typeof record.text === 'string' ? record.text.trim() : '';
    if (!text) {
      return undefined;
    }
    return [{
      type: 'text',
      status: ok ? 'sent' : 'failed',
      surface: context.surface,
      chatId: context.channel.chatId,
      textPreview: text.slice(0, 120),
      textLength: text.length,
    }];
  }

  if (toolName === 'send_file') {
    const filePath = typeof record.file_path === 'string' ? record.file_path : '';
    const fileName = typeof record.file_name === 'string' ? record.file_name : '';
    if (!filePath && !fileName) {
      return undefined;
    }
    return [{
      type: 'file',
      status: ok ? 'sent' : 'failed',
      surface: context.surface,
      chatId: context.channel.chatId,
      filePath: filePath
        ? path.isAbsolute(filePath) ? filePath : path.join(context.workingDirectory, filePath)
        : undefined,
      fileName: fileName || undefined,
    }];
  }

  return undefined;
}

function artifactType(filePath: string): string {
  const ext = path.extname(filePath).replace(/^\./, '').toLowerCase();
  return ext || 'file';
}
