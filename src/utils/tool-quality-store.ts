import * as fs from 'fs';
import * as path from 'path';
import { randomUUID } from 'crypto';
import type { ToolResult } from '../types/tool';
import { IssueTrackerStore } from '../dashboard/issue-tracker-store';
import {
  normalizeRuntimeIdentity,
  type RuntimeIdentityContext,
} from '../types/runtime-identity';

export type ToolQualityOutcome = 'success' | 'failure' | 'blocked' | 'unknown';
export type ToolQualityCategory =
  | 'authorization_denied'
  | 'invalid_input'
  | 'timeout_or_unavailable'
  | 'execution_failure'
  | 'unknown';
export type ToolQualitySeverity = 'info' | 'warning' | 'high';

export interface ToolQualityInspectionEvent {
  id: string;
  schemaVersion: 1;
  occurredAt: string;
  eventKey: string;
  toolName: string;
  outcome: ToolQualityOutcome;
  category: ToolQualityCategory;
  severity: ToolQualitySeverity;
  identity: RuntimeIdentityContext;
  evidence: {
    rawRef?: string;
    ledgerRef?: string;
    sessionRef?: string;
  };
  status?: string;
  errorCode?: string;
  durationMs?: number;
  retryCount?: number;
  phase?: string;
  parameterSummary?: string;
  runId?: string;
  issueId?: string;
  reviewStatus?: 'closed' | 'reopened';
  reviewedAt?: string;
  reviewedBy?: string;
}

export interface ToolQualityScorecard {
  toolName: string;
  total: number;
  successes: number;
  failures: number;
  blocked: number;
  unknown: number;
  successRate: number;
  averageDurationMs: number;
  retryRate: number;
  reviewerInterventionRate: number;
  repeatFailures: number;
  unresolvedHighSeverity: number;
  routedFindings: number;
  latestOccurredAt?: string;
  categories: Record<string, number>;
}

interface ToolQualityDocument {
  schemaVersion: 1;
  findings: ToolQualityInspectionEvent[];
}

const DEFAULT_PATH = path.join('data', 'tool-quality', 'findings.json');
const MAX_FINDINGS = 5000;

export class ToolQualityStore {
  constructor(private readonly root = process.cwd()) {}

  recordFromToolResult(input: {
    result: ToolResult;
    identity?: RuntimeIdentityContext;
    sessionId?: string;
    turn?: number;
    phase?: string;
    parameterSummary?: string;
    runId?: string;
  }): ToolQualityInspectionEvent {
    const identity = normalizeRuntimeIdentity(input.identity, {
      sessionId: input.sessionId,
    });
    const reference = input.result.evidenceReference;
    const eventKey = reference?.nodeId || [
      identity.sessionId || input.sessionId || 'unknown-session',
      input.turn ?? 'unknown-turn',
      input.result.tool_call_id || 'unknown-call',
    ].join(':');
    const existing = this.load().findings.find(item => item.eventKey === eventKey);
    if (existing) return existing;

    const classification = classifyToolResult(input.result);
    const event: ToolQualityInspectionEvent = {
      id: `tool-quality-${randomUUID()}`,
      schemaVersion: 1,
      occurredAt: new Date().toISOString(),
      eventKey,
      toolName: input.result.name,
      outcome: classification.outcome,
      category: classification.category,
      severity: classification.severity,
      identity,
      evidence: {
        rawRef: reference?.rawPath,
        ledgerRef: reference?.ledgerPath,
        sessionRef: identity.sessionId || input.sessionId,
      },
      status: input.result.status,
      errorCode: input.result.errorCode,
      durationMs: input.result.durationMs,
      retryCount: input.result.retryCount || 0,
      phase: input.phase,
      parameterSummary: input.parameterSummary,
      runId: input.runId,
    };
    const doc = this.load();
    doc.findings.unshift(event);
    doc.findings = doc.findings.slice(0, MAX_FINDINGS);
    this.save(doc);
    return event;
  }

  list(query: {
    toolName?: string;
    outcome?: string;
    category?: string;
    severity?: string;
    tenantId?: string;
    workspaceId?: string;
    runId?: string;
    routed?: string;
    limit?: number;
    offset?: number;
  } = {}): { findings: ToolQualityInspectionEvent[]; total: number; limit: number; offset: number } {
    const limit = clamp(query.limit, 100, 500);
    const offset = Math.max(0, Number.isFinite(Number(query.offset)) ? Number(query.offset) : 0);
    const routed = query.routed === 'true' ? true : query.routed === 'false' ? false : undefined;
    const findings = this.load().findings.filter(item => (
      (!query.toolName || item.toolName === query.toolName)
      && (!query.outcome || item.outcome === query.outcome)
      && (!query.category || item.category === query.category)
      && (!query.severity || item.severity === query.severity)
      && (!query.tenantId || item.identity.tenantId === query.tenantId)
      && (!query.workspaceId || item.identity.workspaceId === query.workspaceId)
      && (!query.runId || item.runId === query.runId)
      && (routed === undefined || Boolean(item.issueId) === routed)
    ));
    return { findings: findings.slice(offset, offset + limit), total: findings.length, limit, offset };
  }

  get(findingId: string): ToolQualityInspectionEvent | undefined {
    return this.load().findings.find(item => item.id === findingId);
  }

  scorecards(query: { toolName?: string; tenantId?: string; workspaceId?: string; limit?: number } = {}): ToolQualityScorecard[] {
    const limit = clamp(query.limit, 50, 200);
    const groups = new Map<string, ToolQualityInspectionEvent[]>();
    for (const finding of this.load().findings) {
      if (query.toolName && finding.toolName !== query.toolName) continue;
      if (query.tenantId && finding.identity.tenantId !== query.tenantId) continue;
      if (query.workspaceId && finding.identity.workspaceId !== query.workspaceId) continue;
      const group = groups.get(finding.toolName) || [];
      group.push(finding);
      groups.set(finding.toolName, group);
    }
    return [...groups.entries()]
      .map(([toolName, findings]) => buildScorecard(toolName, findings))
      .sort((a, b) => b.unresolvedHighSeverity - a.unresolvedHighSeverity
        || b.repeatFailures - a.repeatFailures
        || b.total - a.total
        || a.toolName.localeCompare(b.toolName))
      .slice(0, limit);
  }

  route(findingId: string, issueId: string): ToolQualityInspectionEvent {
    const doc = this.load();
    const finding = doc.findings.find(item => item.id === findingId);
    if (!finding) throw new Error(`Unknown tool quality finding: ${findingId}`);
    if (finding.severity !== 'high') throw new Error('Only high severity findings can be routed to an issue.');
    if (finding.issueId && finding.issueId !== issueId) throw new Error(`Finding is already routed to ${finding.issueId}`);
    finding.issueId = issueId;
    this.save(doc);
    return finding;
  }

  autoRouteHighSeverity(findingId: string): ToolQualityInspectionEvent {
    const finding = this.get(findingId);
    if (!finding || finding.severity !== 'high' || finding.issueId) return finding || (() => { throw new Error(`Unknown tool quality finding: ${findingId}`); })();
    const issues = new IssueTrackerStore(this.root);
    const owner = autoRouteOwner(finding.category);
    const issue = issues.createIssue({
      title: `[Tool quality] ${finding.toolName}: ${finding.category}`,
      description: `Finding ${finding.id}; eventKey=${finding.eventKey}; evidence=${finding.evidence.ledgerRef || finding.evidence.rawRef || 'unavailable'}`,
      typeId: 'tracking',
      assigneeKind: 'agent',
      assigneeId: owner,
    });
    issues.assign(issue.id, owner, `Auto-routed high-severity ${finding.category} finding ${finding.id}`);
    return this.route(finding.id, issue.id);
  }

  review(findingId: string, status: 'closed' | 'reopened', reviewedBy = 'reviewer-cat'): ToolQualityInspectionEvent {
    const doc = this.load();
    const finding = doc.findings.find(item => item.id === findingId);
    if (!finding) throw new Error(`Unknown tool quality finding: ${findingId}`);
    if (!finding.issueId) throw new Error('A finding must be routed before review');
    finding.reviewStatus = status;
    finding.reviewedAt = new Date().toISOString();
    finding.reviewedBy = reviewedBy;
    this.save(doc);
    return finding;
  }

  private load(): ToolQualityDocument {
    const filePath = this.filePath();
    if (!fs.existsSync(filePath)) return { schemaVersion: 1, findings: [] };
    const raw = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
    return {
      schemaVersion: 1,
      findings: Array.isArray(raw.findings) ? raw.findings : [],
    };
  }

  private save(doc: ToolQualityDocument): void {
    const filePath = this.filePath();
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, `${JSON.stringify(doc, null, 2)}\n`, 'utf-8');
  }

  private filePath(): string {
    return path.resolve(this.root, process.env.XIAOBA_TOOL_QUALITY_PATH || DEFAULT_PATH);
  }
}

function autoRouteOwner(category: ToolQualityCategory): string {
  return category === 'timeout_or_unavailable' || category === 'execution_failure'
    ? 'engineer-cat'
    : 'inspector-cat';
}

export function classifyToolResult(result: ToolResult): Pick<ToolQualityInspectionEvent, 'outcome' | 'category' | 'severity'> {
  const errorCode = String(result.errorCode || '').toUpperCase();
  if (result.ok === true || result.status === 'success') {
    return { outcome: 'success', category: 'unknown', severity: 'info' };
  }
  if (result.auditEvidence?.decision === 'denied' || /DENIED|UNAUTHORIZED|FORBIDDEN|POLICY/.test(errorCode)) {
    return { outcome: 'blocked', category: 'authorization_denied', severity: 'high' };
  }
  if (/^ROOM_(GREP|GLOB)_TOO_BROAD$/.test(errorCode)) {
    return { outcome: 'blocked', category: 'invalid_input', severity: 'warning' };
  }
  if (result.status === 'timeout' || /TIMEOUT|UNAVAILABLE|CONNECTION|NETWORK/.test(errorCode)) {
    return { outcome: 'failure', category: 'timeout_or_unavailable', severity: 'high' };
  }
  if (/INVALID|VALIDATION|PARSE|MISSING.*(ARG|INPUT|PARAM)|TOOL_NOT_AVAILABLE/.test(errorCode)) {
    return { outcome: result.status === 'blocked' ? 'blocked' : 'failure', category: 'invalid_input', severity: 'warning' };
  }
  if (result.ok === false || result.status === 'failure' || result.status === 'cancelled' || result.status === 'blocked') {
    return { outcome: result.status === 'blocked' ? 'blocked' : 'failure', category: 'execution_failure', severity: 'high' };
  }
  return { outcome: 'unknown', category: 'unknown', severity: 'warning' };
}

function buildScorecard(toolName: string, findings: ToolQualityInspectionEvent[]): ToolQualityScorecard {
  const categories: Record<string, number> = {};
  const failuresByCategory = new Map<string, number>();
  let successes = 0;
  let failures = 0;
  let blocked = 0;
  let unknown = 0;
  let durationTotal = 0;
  let durationCount = 0;
  let unresolvedHighSeverity = 0;
  let routedFindings = 0;
  let retried = 0;
  let reviewed = 0;
  let latestOccurredAt: string | undefined;
  for (const finding of findings) {
    categories[finding.category] = (categories[finding.category] || 0) + 1;
    if (!latestOccurredAt || finding.occurredAt > latestOccurredAt) latestOccurredAt = finding.occurredAt;
    if (finding.outcome === 'success') successes += 1;
    else if (finding.outcome === 'blocked') blocked += 1;
    else if (finding.outcome === 'failure') failures += 1;
    else unknown += 1;
    if (finding.outcome !== 'success') {
      const key = finding.category;
      failuresByCategory.set(key, (failuresByCategory.get(key) || 0) + 1);
    }
    if (typeof finding.durationMs === 'number' && Number.isFinite(finding.durationMs) && finding.durationMs >= 0) {
      durationTotal += finding.durationMs;
      durationCount += 1;
    }
    if (finding.issueId) routedFindings += 1;
    if ((finding.retryCount || 0) > 0) retried += 1;
    if (finding.reviewStatus) reviewed += 1;
    if (finding.severity === 'high' && !finding.issueId) unresolvedHighSeverity += 1;
  }
  const repeatFailures = [...failuresByCategory.values()].reduce((total, count) => total + Math.max(0, count - 1), 0);
  return {
    toolName,
    total: findings.length,
    successes,
    failures,
    blocked,
    unknown,
    successRate: findings.length ? Math.round((successes / findings.length) * 10000) / 100 : 0,
    averageDurationMs: durationCount ? Math.round(durationTotal / durationCount) : 0,
    retryRate: findings.length ? Math.round((retried / findings.length) * 10000) / 100 : 0,
    reviewerInterventionRate: findings.length ? Math.round((reviewed / findings.length) * 10000) / 100 : 0,
    repeatFailures,
    unresolvedHighSeverity,
    routedFindings,
    latestOccurredAt,
    categories,
  };
}

function clamp(value: unknown, fallback: number, max: number): number {
  const parsed = Number.parseInt(String(value || ''), 10);
  if (!Number.isFinite(parsed) || parsed <= 0) return fallback;
  return Math.min(parsed, max);
}
