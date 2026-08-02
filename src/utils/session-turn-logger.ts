import * as fs from 'fs';
import * as path from 'path';
import { Message, ContentBlock } from '../types';
import {
  ToolArtifactManifestItem,
  ToolAuditEvidence,
  ToolDeliveryEvidence,
  DeliveryReceipt,
  ToolEvidenceReference,
  ToolSandboxEvidence,
  ToolResultStatus,
} from '../types/tool';
import { StructuredLogSink } from './structured-log-sink';

const SESSION_LOG_DIR = path.join('logs', 'sessions');
const MAX_TOOL_RESULT_LENGTH = Number(process.env.XIAOBA_SESSION_TOOL_RESULT_LIMIT || 10000);
const SESSION_LOG_SCHEMA_VERSION = 2;

type ArtifactAction = 'created' | 'updated' | 'sent';

interface ArtifactManifestItem extends ToolArtifactManifestItem {
  path: string;
  type: string;
  action: ArtifactAction;
}

interface DeliveryEvidenceItem extends ToolDeliveryEvidence {}
interface DeliveryReceiptItem extends DeliveryReceipt {}
interface SandboxEvidenceItem extends ToolSandboxEvidence {}
interface AuditEvidenceItem extends ToolAuditEvidence {}

export interface SessionTurnLogEntry {
  schema_version: number;
  entry_type: 'turn';
  turn_id: string;
  turn: number;
  timestamp: string;
  session_id: string;
  session_type: string;
  user: {
    text: string;
    images?: string[];
  };
  assistant: {
    text: string;
    tool_calls: ToolCallLog[];
  };
  tokens: {
    prompt: number;
    completion: number;
  };
}

export interface SessionRuntimeLogEntry {
  schema_version: number;
  entry_type: 'runtime';
  event_id: string;
  timestamp: string;
  session_id: string;
  session_type: string;
  level: string;
  message: string;
}

export type SessionLogEntry = SessionTurnLogEntry | SessionRuntimeLogEntry;

interface ToolCallLog {
  id: string;
  tool_call_id?: string;
  name: string;
  arguments: any;
  result: string;
  duration_ms?: number;
  status?: ToolResultStatus;
  error_code?: string;
  errorCode?: string;
  artifact_manifest?: ArtifactManifestItem[];
  artifactManifest?: ArtifactManifestItem[];
  delivery_evidence?: DeliveryEvidenceItem[];
  deliveryEvidence?: DeliveryEvidenceItem[];
  delivery_receipt?: DeliveryReceiptItem;
  deliveryReceipt?: DeliveryReceiptItem;
  sandbox_evidence?: SandboxEvidenceItem;
  sandboxEvidence?: SandboxEvidenceItem;
  audit_evidence?: AuditEvidenceItem;
  auditEvidence?: AuditEvidenceItem;
  evidence_reference?: ToolEvidenceReference;
  evidenceReference?: ToolEvidenceReference;
  skill_id?: string;
}

/**
 * SessionTurnLogger - 记录每轮对话的完整交互
 *
 * 默认开启，永久保留，用于分析、日报生成、skill 提取
 */
export class SessionTurnLogger {
  private sessionType: string;
  private sessionId: string;
  private logFilePath: string;
  private turnCounter = 0;

  constructor(sessionType: string, sessionId: string) {
    this.sessionType = sessionType;
    this.sessionId = sessionId;

    const date = new Date();
    const dateStr = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
    const dir = path.join(path.resolve(SESSION_LOG_DIR), sessionType, dateStr);

    fs.mkdirSync(dir, { recursive: true });
    const safeSessionId = sessionId.replace(/[:<>"|?*]/g, '_');
    this.logFilePath = path.join(dir, `${sessionType}_${safeSessionId}.jsonl`);
  }

  getLogFilePath(): string {
    return this.logFilePath;
  }

  /**
   * 记录一轮对话
   */
  logTurn(
    userInput: string | ContentBlock[],
    assistantText: string,
    toolCalls: ToolCallLog[],
    tokens: { prompt: number; completion: number }
  ): void {
    this.turnCounter++;
    const turnId = `${this.safeId(this.sessionId)}.turn.${this.turnCounter}`;

    const userText = this.extractText(userInput);
    const userImages = this.extractImages(userInput);

    const turnLog: SessionTurnLogEntry = {
      schema_version: SESSION_LOG_SCHEMA_VERSION,
      entry_type: 'turn',
      turn_id: turnId,
      turn: this.turnCounter,
      timestamp: new Date().toISOString(),
      session_id: this.sessionId,
      session_type: this.sessionType,
      user: {
        text: userText,
        ...(userImages.length > 0 && { images: userImages }),
      },
      assistant: {
        text: assistantText,
        tool_calls: toolCalls.map((tc, index) => this.normalizeToolCall(tc, turnId, index)),
      },
      tokens,
    };

    this.appendLog(turnLog);
  }

  logRuntime(level: string, message: string): void {
    const runtimeEntry: SessionRuntimeLogEntry = {
      schema_version: SESSION_LOG_SCHEMA_VERSION,
      entry_type: 'runtime',
      event_id: `${this.safeId(this.sessionId)}.runtime.${Date.now()}.${Math.random().toString(36).slice(2, 8)}`,
      timestamp: new Date().toISOString(),
      session_id: this.sessionId,
      session_type: this.sessionType,
      level,
      message,
    };
    this.appendLog(runtimeEntry);
  }

  private extractText(content: string | ContentBlock[]): string {
    if (typeof content === 'string') return content;
    return content
      .filter(block => block.type === 'text')
      .map(block => (block as any).text)
      .join('');
  }

  private extractImages(content: string | ContentBlock[]): string[] {
    if (typeof content === 'string') return [];
    return content
      .filter(block => block.type === 'image')
      .map((block, idx) => `image_${idx}`);
  }

  private normalizeToolCall(tc: ToolCallLog, turnId: string, index: number): ToolCallLog {
    const result = this.truncate(String(tc.result ?? ''), MAX_TOOL_RESULT_LENGTH);
    const status = tc.status || 'success';
    const errorCode = tc.error_code || tc.errorCode;
    const artifactSource = tc.artifact_manifest?.length
      ? tc.artifact_manifest
      : tc.artifactManifest?.length
        ? tc.artifactManifest
        : undefined;
    const artifactManifest = artifactSource?.length
      ? artifactSource.map(item => ({
        ...item,
        path: this.redactPath(item.path),
      }))
      : [];
    const deliverySource = tc.delivery_evidence?.length
      ? tc.delivery_evidence
      : tc.deliveryEvidence?.length
        ? tc.deliveryEvidence
        : undefined;
    const deliveryEvidence = deliverySource?.length
      ? deliverySource.map(item => this.normalizeDeliveryEvidence(item))
      : [];
    const deliveryReceipt = tc.delivery_receipt || tc.deliveryReceipt;

    return {
      ...tc,
      tool_call_id: tc.tool_call_id || tc.id || `${turnId}.tool.${index + 1}`,
      result,
      status,
      ...(errorCode && { error_code: errorCode }),
      ...(artifactManifest.length > 0 && { artifact_manifest: artifactManifest }),
      ...(deliveryEvidence.length > 0 && { delivery_evidence: deliveryEvidence }),
      ...(deliveryReceipt && { delivery_receipt: this.normalizeDeliveryReceipt(deliveryReceipt) }),
      ...((tc.sandbox_evidence || tc.sandboxEvidence) && {
        sandbox_evidence: this.normalizeSandboxEvidence(tc.sandbox_evidence || tc.sandboxEvidence),
      }),
      ...((tc.audit_evidence || tc.auditEvidence) && {
        audit_evidence: this.normalizeAuditEvidence(tc.audit_evidence || tc.auditEvidence),
      }),
      ...((tc.evidence_reference || tc.evidenceReference) && {
        evidence_reference: this.normalizeEvidenceReference(tc.evidence_reference || tc.evidenceReference),
      }),
      ...(tc.skill_id && { skill_id: tc.skill_id }),
    };
  }

  private normalizeEvidenceReference(reference: ToolEvidenceReference | undefined): ToolEvidenceReference | undefined {
    if (!reference) return undefined;
    return {
      ...reference,
      rawPath: this.redactPath(reference.rawPath),
      ledgerPath: this.redactPath(reference.ledgerPath),
      canvasPath: this.redactPath(reference.canvasPath),
    };
  }

  private normalizeSandboxEvidence(item: SandboxEvidenceItem | undefined): SandboxEvidenceItem | undefined {
    if (!item) return undefined;
    return {
      ...item,
      mountSource: this.redactPath(item.mountSource),
    };
  }

  private normalizeAuditEvidence(item: AuditEvidenceItem | undefined): AuditEvidenceItem | undefined {
    if (!item) return undefined;
    return {
      ...item,
      ...(item.resourceScope && { resourceScope: this.redactPath(item.resourceScope) }),
    };
  }

  private normalizeDeliveryEvidence(item: DeliveryEvidenceItem): DeliveryEvidenceItem {
    return {
      ...item,
      ...(item.filePath && { filePath: this.redactPath(item.filePath) }),
      ...(item.chatId && { chatId: this.redactChatId(item.chatId) }),
    };
  }

  private normalizeDeliveryReceipt(item: DeliveryReceiptItem): DeliveryReceiptItem {
    return {
      ...item,
      ...(item.chatId && { chatId: this.redactChatId(item.chatId) }),
    };
  }

  private redactChatId(value: string | undefined): string | undefined {
    if (!value) return value;
    if (value.length <= 8) return value;
    return `${value.slice(0, 4)}...[redacted]`;
  }

  private stringify(value: any): string {
    if (typeof value === 'string') return value;
    try {
      return JSON.stringify(value);
    } catch {
      return String(value);
    }
  }

  private redactPath(value: string): string {
    return value
      .replace(/([A-Za-z]:[\\/]+Users[\\/]+)[^\\/\\\s"']+/g, '$1[USER]')
      .replace(/\/(?:Users|home|share\/home)\/[^/\s"']+/g, match => {
        const prefix = match.startsWith('/share/home/') ? '/share/home' : match.startsWith('/Users/') ? '/Users' : '/home';
        return `${prefix}/[USER]`;
      })
      .replace(/\/(?:tmp|var\/tmp)\/[^/\s"']+/g, match => {
        const prefix = match.startsWith('/var/tmp/') ? '/var/tmp' : '/tmp';
        return `${prefix}/[TEMP]`;
      });
  }

  private safeId(value: string): string {
    return value.replace(/[^A-Za-z0-9_.-]+/g, '_').replace(/^_+|_+$/g, '') || 'session';
  }

  private unique(values: string[]): string[] {
    return Array.from(new Set(values));
  }

  private truncate(text: string, maxLength: number): string {
    if (text.length <= maxLength) return text;
    return text.slice(0, maxLength) + '... [truncated]';
  }

  private appendLog(entry: SessionLogEntry): void {
    try {
      fs.appendFileSync(this.logFilePath, JSON.stringify(entry) + '\n');
      StructuredLogSink.emit(entry);
    } catch (error) {
      // 日志写入失败不影响主流程
      console.error('[SessionTurnLogger] Failed to write log:', error);
    }
  }
}
