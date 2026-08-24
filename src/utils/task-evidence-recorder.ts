import { ContentBlock } from '../types';
import { ToolCall, ToolEvidenceReference, ToolResult } from '../types/tool';
import { RuntimeIdentityContext, normalizeRuntimeIdentity, runtimeIdentityRecord } from '../types/runtime-identity';
import { createEvidenceStoreFromEnv, EvidenceLocation, EvidenceStore } from './evidence-store';
import { Metrics } from './metrics';
import { redactSensitiveText } from './privacy-redaction';
import { buildTaskCanvas, renderTaskCanvasMermaid } from './task-canvas';
import { ExecutionRunStore } from '../core/execution-run-store';
import { CostEventStore } from './cost-event-store';

const MAX_SUMMARY_CHARS = 520;
const MAX_ARGUMENT_CHARS = 700;
const KEY_LINE_PATTERN = /\b(error|failed|failure|exception|traceback|warning|assert|expected|actual|pass|resolved|blocked|timeout|created|updated|sent)\b/i;

export interface ToolEvidenceContext {
  sessionId?: string;
  runId?: string;
  identity?: RuntimeIdentityContext;
  turn: number;
  toolCall: ToolCall;
}

export async function recordToolEvidence(
  result: ToolResult,
  context: ToolEvidenceContext,
): Promise<ToolResult> {
  if (process.env.XIAOBA_TOOL_EVIDENCE === '0' || result.name === 'inspect_evidence') {
    return result;
  }

  try {
    const timestamp = new Date().toISOString();
    const sessionId = context.sessionId || context.runId || 'unknown-session';
    const identity = normalizeRuntimeIdentity(context.identity, { sessionId });
    const identityRecord = runtimeIdentityRecord(identity);
    const safeSessionId = safeId(sessionId);
    const date = timestamp.slice(0, 10);
    const nodeId = `${safeId(result.name)}-${String(context.turn).padStart(3, '0')}-${safeId(result.tool_call_id).slice(0, 16)}`;
    const store = createEvidenceStoreFromEnv();
    const rawLocation = store.rawLocation(date, safeSessionId, nodeId);
    const ledgerLocation = store.ledgerLocation(date, safeSessionId);
    const canvasLocation = store.canvasLocation(date, safeSessionId);
    const contentText = contentToText(result.content);
    const redactedContent = redactSensitiveText(contentText);
    const summary = summarizeToolResult(result, redactedContent);
    const rawEntry = {
      schema_version: 1,
      entry_type: 'tool_result_raw',
      timestamp,
      node_id: nodeId,
      session_id: sessionId,
      run_id: context.runId,
      identity: identityRecord,
      turn: context.turn,
      tool_call_id: result.tool_call_id,
      tool_name: result.name,
      status: result.status || (result.ok === false ? 'failure' : 'success'),
      ok: result.ok !== false,
      error_code: result.errorCode,
      retryable: result.retryable,
      duration_ms: result.durationMs,
      artifact_manifest: result.artifactManifest,
      delivery_evidence: result.deliveryEvidence,
      sandbox_evidence: result.sandboxEvidence,
      audit_evidence: result.auditEvidence,
      privacy: {
        redacted: true,
        policy: 'common-secret-and-local-path-redaction',
      },
      arguments_summary: redactSensitiveText(summarizeArguments(context.toolCall.function.arguments)),
      content_type: typeof result.content === 'string' ? 'text' : 'content_blocks',
      content: typeof result.content === 'string'
        ? redactedContent
        : JSON.parse(redactedContent),
    };
    await store.writeJson(rawLocation, rawEntry);

    const reference: ToolEvidenceReference = {
      nodeId,
      backend: store.backend,
      rawPath: rawLocation.referencePath,
      ledgerPath: ledgerLocation.referencePath,
      canvasPath: canvasLocation.referencePath,
      summary,
      contentChars: contentText.length,
    };
    Metrics.recordEvidenceReference(contentText.length, formatEvidenceReferenceForTranscript(reference).length);

    const ledgerEntry = {
      schema_version: 1,
      entry_type: 'tool_call_summary',
      timestamp,
      node_id: nodeId,
      session_id: sessionId,
      run_id: context.runId,
      identity: identityRecord,
      turn: context.turn,
      tool_call_id: result.tool_call_id,
      tool_name: result.name,
      status: rawEntry.status,
      ok: rawEntry.ok,
      error_code: result.errorCode,
      duration_ms: result.durationMs,
      audit_decision: result.auditEvidence?.decision,
      audit_policy_id: result.auditEvidence?.policyId,
      sandbox: result.sandboxEvidence?.type,
      artifact_manifest: result.artifactManifest,
      delivery_evidence: result.deliveryEvidence,
      retry_count: result.retryCount,
      subagent: result.name === 'spawn_subagent' ? summarizeSubagent(context.toolCall, redactedContent) : undefined,
      arguments_summary: rawEntry.arguments_summary,
      summary,
      result_ref: reference.rawPath,
      canvas_ref: reference.canvasPath,
    };
    await store.appendJsonLine(ledgerLocation, ledgerEntry);
    await writeCanvasFromLedger(store, ledgerLocation, canvasLocation, { sessionId, runId: context.runId });

    return {
      ...result,
      evidenceReference: reference,
    };
  } catch {
    return result;
  }
}

export function formatEvidenceReferenceForTranscript(reference: ToolEvidenceReference): string {
  return [
    `[tool_result_evidence node_id=${reference.nodeId}]`,
    `summary=${reference.summary}`,
    `raw=${reference.rawPath}`,
    `ledger=${reference.ledgerPath}`,
    `canvas=${reference.canvasPath}`,
    `original_chars=${reference.contentChars}`,
  ].join('\n');
}

function writeCanvasFromLedger(
  store: EvidenceStore,
  ledgerLocation: EvidenceLocation,
  canvasLocation: EvidenceLocation,
  context: { sessionId: string; runId?: string },
): Promise<void> {
  return store.readText(ledgerLocation.referencePath, process.cwd()).then(async ledgerText => {
    const entries = ledgerText
    .split(/\r?\n/)
    .filter(Boolean)
    .map(line => JSON.parse(line) as {
      node_id: string;
      timestamp: string;
      tool_name: string;
      status: string;
      summary: string;
      result_ref: string;
    });

    const [execution, cost] = await Promise.all([
      context.runId ? new ExecutionRunStore().get(context.runId).catch(() => undefined) : undefined,
      context.runId ? CostEventStore.query({ runId: context.runId, limit: 500 }).catch(() => undefined) : undefined,
    ]);
    const canvas = buildTaskCanvas(entries, {
      sessionId: context.sessionId,
      runId: context.runId,
      execution,
      cost: cost ? { totalTokens: cost.aggregates.totals.totalTokens, estimatedCostUsd: cost.aggregates.totals.estimatedCostUsd } : undefined,
    });
    return store.writeText(canvasLocation, renderTaskCanvasMermaid(canvas));
  });
}

function summarizeSubagent(toolCall: ToolCall, content: string): { id?: string; skillName?: string; task?: string } {
  try {
    const args = JSON.parse(toolCall.function.arguments || '{}');
    const id = content.match(/子智能体\s+([^\s]+)\s+已派遣/)?.[1];
    return { id, skillName: typeof args.skill_name === 'string' ? args.skill_name : undefined, task: typeof args.task_description === 'string' ? truncate(args.task_description, 160) : undefined };
  } catch { return {}; }
}

function summarizeToolResult(result: ToolResult, contentText: string): string {
  const status = result.status || (result.ok === false ? 'failure' : 'success');
  const lines = contentText.replace(/\r\n/g, '\n').split('\n').map(line => line.trim()).filter(Boolean);
  const keyLines = unique(lines.filter(line => KEY_LINE_PATTERN.test(line))).slice(0, 4);
  const fallback = lines.slice(0, 3);
  const pieces = [
    `${result.name} ${status}`,
    result.errorCode ? `error=${result.errorCode}` : '',
    ...keyLines,
    ...(keyLines.length ? [] : fallback),
  ].filter(Boolean);
  return truncate(pieces.join(' | '), MAX_SUMMARY_CHARS);
}

function summarizeArguments(args: string): string {
  if (!args) return '{}';
  try {
    return truncate(JSON.stringify(JSON.parse(args)), MAX_ARGUMENT_CHARS);
  } catch {
    return truncate(args, MAX_ARGUMENT_CHARS);
  }
}

function contentToText(content: string | ContentBlock[]): string {
  if (typeof content === 'string') return content;
  return JSON.stringify(content);
}

function unique(values: string[]): string[] {
  return Array.from(new Set(values));
}

function truncate(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  return `${text.slice(0, maxChars)}...`;
}

function safeId(value: string): string {
  return value.replace(/[^A-Za-z0-9_.-]+/g, '_').replace(/^_+|_+$/g, '') || 'unknown';
}

function safeMermaidId(value: string): string {
  return `N_${safeId(value).replace(/[^A-Za-z0-9_]/g, '_')}`;
}

function escapeMermaidLabel(value: string): string {
  return value.replace(/\\/g, '/').replace(/"/g, '\\"').replace(/\[/g, '(').replace(/\]/g, ')');
}
