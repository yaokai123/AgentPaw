import * as path from 'path';
import { Tool, ToolDefinition, ToolExecutionContext, ToolStructuredOutput } from '../types/tool';
import {
  createEvidenceStoreFromEnv,
  EvidenceLocation,
  EvidenceStore,
  FilesystemEvidenceStore,
} from '../utils/evidence-store';
import { normalizeRuntimeIdentity, RuntimeIdentityContext } from '../types/runtime-identity';

type EvidenceMode = 'summary' | 'raw' | 'ledger' | 'canvas';

const DEFAULT_LIMIT = 12000;
const MAX_LIMIT = 60000;

export class InspectEvidenceTool implements Tool {
  definition: ToolDefinition = {
    name: 'inspect_evidence',
    description: 'Inspect a stored task evidence reference. Use this to drill into raw tool output, JSONL ledger, or Mermaid canvas paths from a tool_result_evidence reference.',
    parameters: {
      type: 'object',
      properties: {
        node_id: {
          type: 'string',
          description: 'Optional evidence node id, such as execute_shell-001-call-1. Used with ledger_path to locate the raw result.',
        },
        raw_path: {
          type: 'string',
          description: 'Path from raw= in a tool_result_evidence reference.',
        },
        ledger_path: {
          type: 'string',
          description: 'Path from ledger= in a tool_result_evidence reference.',
        },
        canvas_path: {
          type: 'string',
          description: 'Path from canvas= in a tool_result_evidence reference.',
        },
        mode: {
          type: 'string',
          description: 'What to inspect: summary, raw, ledger, or canvas. Defaults to summary.',
          enum: ['summary', 'raw', 'ledger', 'canvas'],
          default: 'summary',
        },
        limit: {
          type: 'number',
          description: 'Maximum characters to return. Defaults to 12000, capped at 60000.',
          default: DEFAULT_LIMIT,
        },
      },
      required: [],
    },
    workflow: { eligible: true, sideEffect: 'workspace_read', idempotency: 'idempotent', defaultTimeoutMs: 15_000, retryLimit: 1 },
  };

  async execute(args: any, context: ToolExecutionContext): Promise<ToolStructuredOutput> {
    const mode = this.parseMode(args?.mode);
    const limit = this.parseLimit(args?.limit);
    const store = this.createStore(context);

    try {
      const ledgerPath = await this.resolveEvidencePath(args?.ledger_path, context, store);
      const rawPath = await this.resolveEvidencePath(args?.raw_path, context, store);
      const canvasPath = await this.resolveEvidencePath(args?.canvas_path, context, store);
      const nodeId = typeof args?.node_id === 'string' ? args.node_id.trim() : '';

      if (mode === 'canvas') {
        if (!canvasPath) return this.blocked('canvas_path is required for mode=canvas.');
        return this.readText(canvasPath, 'canvas', limit, context, store);
      }

      if (mode === 'ledger') {
        if (!ledgerPath) return this.blocked('ledger_path is required for mode=ledger.');
        return this.readLedger(ledgerPath, nodeId, limit, context, store);
      }

      const resolvedRawPath = rawPath || (ledgerPath && nodeId
        ? await this.rawPathFromLedger(ledgerPath, nodeId, context, store)
        : undefined);
      if (!resolvedRawPath) {
        return this.blocked('raw_path is required, or provide ledger_path plus node_id.');
      }

      return mode === 'raw'
        ? this.readRaw(resolvedRawPath, limit, context, store)
        : this.readSummary(resolvedRawPath, ledgerPath, canvasPath, limit, context, store);
    } catch (error: any) {
      return {
        content: `inspect_evidence failed: ${error.message}`,
        status: 'failure',
        ok: false,
        errorCode: 'TOOL_EXECUTION_ERROR',
      };
    }
  }

  private parseMode(value: unknown): EvidenceMode {
    return value === 'raw' || value === 'ledger' || value === 'canvas' ? value : 'summary';
  }

  private parseLimit(value: unknown): number {
    const parsed = Number(value);
    if (!Number.isFinite(parsed) || parsed <= 0) return DEFAULT_LIMIT;
    return Math.min(Math.floor(parsed), MAX_LIMIT);
  }

  private createStore(context: ToolExecutionContext): EvidenceStore {
    if (String(process.env.XIAOBA_EVIDENCE_BACKEND || '').trim().toLowerCase() === 'mysql') {
      return createEvidenceStoreFromEnv();
    }
    return new FilesystemEvidenceStore(
      process.env.XIAOBA_EVIDENCE_ROOT || path.join(context.workingDirectory, 'data', 'evidence'),
    );
  }

  private async resolveEvidencePath(
    value: unknown,
    context: ToolExecutionContext,
    store: EvidenceStore,
  ): Promise<EvidenceLocation | undefined> {
    if (typeof value !== 'string' || !value.trim()) return undefined;
    const input = value.trim();
    const location = store.resolveReference(input, context.workingDirectory);
    if (!await store.exists(location.referencePath, context.workingDirectory)) {
      throw new Error(`evidence path does not exist: ${input}`);
    }
    return location;
  }

  private async rawPathFromLedger(
    ledgerPath: EvidenceLocation,
    nodeId: string,
    context: ToolExecutionContext,
    store: EvidenceStore,
  ): Promise<EvidenceLocation | undefined> {
    const entry = (await this.readLedgerEntries(ledgerPath, context, store))
      .find(item => item.node_id === nodeId);
    if (!entry || typeof entry.result_ref !== 'string') return undefined;
    return this.resolveEvidencePath(entry.result_ref, context, store);
  }

  private async readText(
    location: EvidenceLocation,
    label: string,
    limit: number,
    context: ToolExecutionContext,
    store: EvidenceStore,
  ): Promise<ToolStructuredOutput> {
    const text = await store.readText(location.referencePath, context.workingDirectory);
    return {
      content: [
        `evidence_${label}: ${location.referencePath}`,
        `chars: ${text.length}`,
        '',
        this.truncate(text, limit),
      ].join('\n'),
      status: 'success',
      ok: true,
    };
  }

  private async readLedger(
    ledgerPath: EvidenceLocation,
    nodeId: string,
    limit: number,
    context: ToolExecutionContext,
    store: EvidenceStore,
  ): Promise<ToolStructuredOutput> {
    const entries = await this.readLedgerEntries(ledgerPath, context, store);
    const selected = nodeId ? entries.filter(item => item.node_id === nodeId) : entries;
    const guard = this.guardEvidenceListAccess(selected, context);
    if (guard) return guard;
    return {
      content: [
        `evidence_ledger: ${ledgerPath.referencePath}`,
        `entries: ${entries.length}`,
        nodeId ? `selected_node: ${nodeId}` : '',
        '',
        this.truncate(selected.map(item => JSON.stringify(item)).join('\n'), limit),
      ].filter(Boolean).join('\n'),
      status: 'success',
      ok: true,
    };
  }

  private async readSummary(
    rawPath: EvidenceLocation,
    ledgerPath: EvidenceLocation | undefined,
    canvasPath: EvidenceLocation | undefined,
    limit: number,
    context: ToolExecutionContext,
    store: EvidenceStore,
  ): Promise<ToolStructuredOutput> {
    const raw = await this.readRawEntry(rawPath, context, store);
    const guard = this.guardEvidenceAccess(raw, context);
    if (guard) return guard;
    const content = typeof raw.content === 'string'
      ? raw.content
      : JSON.stringify(raw.content);
    const preview = this.truncate(content, Math.min(limit, 3000));
    return {
      content: [
        `evidence_node: ${raw.node_id || '(unknown)'}`,
        `tool: ${raw.tool_name || '(unknown)'}`,
        `status: ${raw.status || '(unknown)'}`,
        raw.error_code ? `error_code: ${raw.error_code}` : '',
        `raw: ${rawPath.referencePath}`,
        ledgerPath ? `ledger: ${ledgerPath.referencePath}` : '',
        canvasPath ? `canvas: ${canvasPath.referencePath}` : '',
        `content_chars: ${content.length}`,
        '',
        preview,
      ].filter(Boolean).join('\n'),
      status: 'success',
      ok: true,
    };
  }

  private async readRaw(
    rawPath: EvidenceLocation,
    limit: number,
    context: ToolExecutionContext,
    store: EvidenceStore,
  ): Promise<ToolStructuredOutput> {
    const raw = await this.readRawEntry(rawPath, context, store);
    const guard = this.guardEvidenceAccess(raw, context);
    if (guard) return guard;
    const content = typeof raw.content === 'string'
      ? raw.content
      : JSON.stringify(raw.content, null, 2);
    return {
      content: [
        `evidence_raw: ${rawPath.referencePath}`,
        `node_id: ${raw.node_id || '(unknown)'}`,
        `tool: ${raw.tool_name || '(unknown)'}`,
        `status: ${raw.status || '(unknown)'}`,
        raw.error_code ? `error_code: ${raw.error_code}` : '',
        `content_chars: ${content.length}`,
        '',
        this.truncate(content, limit),
      ].filter(Boolean).join('\n'),
      status: 'success',
      ok: true,
    };
  }

  private async readRawEntry(
    rawPath: EvidenceLocation,
    context: ToolExecutionContext,
    store: EvidenceStore,
  ): Promise<any> {
    return JSON.parse(await store.readText(rawPath.referencePath, context.workingDirectory));
  }

  private async readLedgerEntries(
    ledgerPath: EvidenceLocation,
    context: ToolExecutionContext,
    store: EvidenceStore,
  ): Promise<any[]> {
    return (await store.readText(ledgerPath.referencePath, context.workingDirectory))
      .split(/\r?\n/)
      .map(line => line.trim())
      .filter(Boolean)
      .map(line => JSON.parse(line));
  }

  private guardEvidenceListAccess(entries: any[], context: ToolExecutionContext): ToolStructuredOutput | undefined {
    for (const entry of entries) {
      const blocked = this.guardEvidenceAccess(entry, context);
      if (blocked) return blocked;
    }
    return undefined;
  }

  private guardEvidenceAccess(entry: any, context: ToolExecutionContext): ToolStructuredOutput | undefined {
    const evidenceIdentity = normalizeRuntimeIdentity(entry?.identity || entry?.audit_evidence?.identity);
    const requestIdentity = normalizeRuntimeIdentity(context);
    const checks: Array<keyof RuntimeIdentityContext> = ['tenantId', 'workspaceId'];

    for (const field of checks) {
      const expected = requestIdentity[field];
      const actual = evidenceIdentity[field];
      if (expected && actual && expected !== actual) {
        return {
          content: `inspect_evidence blocked: cross-tenant evidence access denied (${field} mismatch).`,
          status: 'blocked',
          ok: false,
          errorCode: 'CROSS_TENANT_EVIDENCE_ACCESS',
        };
      }
    }

    return undefined;
  }

  private blocked(content: string): ToolStructuredOutput {
    return {
      content,
      status: 'blocked',
      ok: false,
      errorCode: 'INVALID_EVIDENCE_REFERENCE',
    };
  }

  private truncate(text: string, limit: number): string {
    if (text.length <= limit) return text;
    return `${text.slice(0, limit)}\n...[truncated: original_chars=${text.length}]`;
  }
}
