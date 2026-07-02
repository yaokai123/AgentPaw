import { Router } from 'express';
import { SkillManager } from '../../skills/skill-manager';
import { ConfigManager } from '../../utils/config';
import { ServiceManager } from '../service-manager';
import * as os from 'os';
import * as fs from 'fs';
import * as path from 'path';
import * as dotenv from 'dotenv';
import * as https from 'https';
import * as http from 'http';
import { execFileSync } from 'child_process';
import { getDashboardActiveRole, registerDashboardApiExtensions } from '../../bootstrap/dashboard-api';
import { createPetRouter } from '../../pet/channel';
import { createRoomRouter } from '../room-channel';
import { PathResolver } from '../../utils/path-resolver';
import { RoleResolver } from '../../utils/role-resolver';
import { SkillParser } from '../../skills/skill-parser';
import { listSkillRegistry } from '../../skills/skill-registry';
import { listSkillEvalScorecards, runSkillEval } from '../../skills/skill-eval-runner';
import {
  deprecateSkillRelease,
  loadSkillReleaseState,
  publishSkillRelease,
  rollbackSkillRelease,
} from '../../skills/skill-release-manager';
import { aggregateSkillMetrics, querySkillMetrics } from '../../skills/skill-metrics-store';
import { createSkillImprovementDraft } from '../../skills/skill-improvement-runner';
import type { Skill } from '../../types/skill';
import matter from 'gray-matter';
import { APP_VERSION } from '../../version';
import {
  deleteTenantToolPolicy,
  deleteTenantToolRole,
  deleteTenantToolUser,
  loadToolPolicyDocument,
  saveToolPolicyDocument,
  upsertTenantToolRole,
  upsertTenantToolUser,
  upsertTenantToolPolicy,
  validateTenantPolicy,
  validateToolPolicyDocument,
} from '../../tools/authorization/tool-policy-store';
import { auditRowsToCsv, ToolAuditStore } from '../../utils/tool-audit-store';
import { costRowsToCsv, CostEventStore } from '../../utils/cost-event-store';
import {
  loadCostBudgetPolicyDocument,
  saveCostBudgetPolicyDocument,
  validateCostBudgetPolicyDocument,
} from '../../utils/cost-budget-policy';
import { IssueTrackerStore } from '../issue-tracker-store';
// import { ReportGenerator } from '../../utils/report-generator';
// import { LogUploader } from '../../utils/log-uploader';

const DASHBOARD_PAGES = new Set(['services', 'room', 'pet', 'config', 'skills', 'roles', 'store', 'governance', 'cost', 'skill-factory', 'issues']);
const AUDIT_LOG_ROOT = path.join('logs', 'sessions');
const DEFAULT_AUDIT_LIMIT = 100;
const MAX_AUDIT_LIMIT = 500;
const DEFAULT_AUDIT_FILE_LIMIT = 80;
const MAX_AUDIT_FILE_LIMIT = 300;
const DEFAULT_AUDIT_PRESET_PATH = path.join('data', 'policies', 'tool-audit-presets.json');
const DEFAULT_COST_PRESET_PATH = path.join('data', 'policies', 'cost-report-presets.json');
const DISABLED_SKILL_SUFFIX = '.disabled';
const SAFE_INSTALL_DIR_PATTERN = /^[a-z0-9][a-z0-9._-]{0,80}$/i;
const SAFE_DEPENDENCY_PATTERN = /^(?:@[\w.-]+\/)?[\w.-]+(?:@[\w.*~^><=| -]+)?$/;
const GITHUB_REPO_PATTERN = /^(?:https:\/\/github\.com\/|git\+https:\/\/github\.com\/)?([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?\/?$/;
let dashboardNavigationRequest: { id: number; page: string; createdAt: number } | null = null;
let dashboardNavigationRequestId = 0;

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function isSensitiveConfigKey(key: string): boolean {
  return /(^|_)(API_KEY|APP_SECRET|SECRET|PASSWORD|TOKEN)$/i.test(key);
}

function isMaskedConfigValue(value: string): boolean {
  return value.startsWith('****');
}

function isSafeDependencySpecifier(value: unknown): value is string {
  return typeof value === 'string'
    && value.trim() === value
    && value.length > 0
    && value.length <= 160
    && SAFE_DEPENDENCY_PATTERN.test(value)
    && !/\s/.test(value)
    && !/[;&|`$<>\\]/.test(value);
}

function npmExecutable(): string {
  return process.platform === 'win32' ? 'npm.cmd' : 'npm';
}

function applyRuntimeEnvUpdates(updates: Record<string, string>): void {
  for (const [key, value] of Object.entries(updates)) {
    if (typeof value !== 'string' || isMaskedConfigValue(value)) continue;
    process.env[key] = value;
  }
}

function isWithinDirectory(targetPath: string, basePath: string): boolean {
  const resolvedTarget = path.resolve(targetPath);
  const resolvedBase = path.resolve(basePath);
  if (resolvedTarget === resolvedBase) return true;
  const baseWithSep = resolvedBase.endsWith(path.sep) ? resolvedBase : resolvedBase + path.sep;
  return resolvedTarget.startsWith(baseWithSep);
}

function normalizeInstallDirName(value: unknown, fallback: unknown): string {
  const raw = typeof value === 'string' && value.trim()
    ? value.trim()
    : typeof fallback === 'string'
      ? fallback.trim()
      : '';
  if (!SAFE_INSTALL_DIR_PATTERN.test(raw) || raw.includes('..') || raw.includes('/') || raw.includes('\\')) {
    throw new Error('非法 skill 目录名');
  }
  return raw;
}

function resolveSkillInstallDir(skillsPath: string, dirName: string): string {
  const targetDir = path.resolve(skillsPath, dirName);
  if (!isWithinDirectory(targetDir, skillsPath)) {
    throw new Error('非法路径');
  }
  return targetDir;
}

function normalizeGitHubRepoUrl(input: unknown): { owner: string; repo: string; url: string } {
  const raw = typeof input === 'string' ? input.trim() : '';
  const normalizedInput = raw.includes('://') || raw.startsWith('git+')
    ? raw
    : `https://github.com/${raw}`;
  const match = normalizedInput.match(GITHUB_REPO_PATTERN);
  if (!match) {
    throw new Error('仅支持 https://github.com/<owner>/<repo> 格式的 GitHub skill 仓库');
  }
  const owner = match[1];
  const repo = match[2].replace(/\.git$/i, '');
  if (!SAFE_INSTALL_DIR_PATTERN.test(owner) || !SAFE_INSTALL_DIR_PATTERN.test(repo)) {
    throw new Error('GitHub 仓库 owner/repo 包含非法字符');
  }
  return {
    owner,
    repo,
    url: `https://github.com/${owner}/${repo}.git`,
  };
}

function normalizeDashboardPage(value: unknown): string | null {
  const page = typeof value === 'string' ? value.trim() : '';
  return DASHBOARD_PAGES.has(page) ? page : null;
}

function safeBodyString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

function requiredBodyString(value: unknown, field: string): string {
  const normalized = safeBodyString(value);
  if (!normalized) throw new Error(`${field} is required`);
  return normalized;
}

function safeQueryString(value: unknown): string | undefined {
  if (Array.isArray(value)) return safeQueryString(value[0]);
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

function safeQueryNumber(value: unknown): number | undefined {
  const normalized = safeQueryString(value);
  if (!normalized) return undefined;
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function isSkillInstallValidationError(error: any): boolean {
  const message = String(error?.message || error || '');
  return /非法|仅支持|GitHub|目录名|路径/.test(message);
}

export interface DashboardApiOptions {
  onNavigate?: (page: string) => void;
  authToken?: string;
}

interface ToolAuditEvent {
  timestamp: string;
  sessionId: string;
  sessionType: string;
  turnId: string;
  turn: number;
  toolCallId: string;
  toolName: string;
  decision: string;
  policyId: string;
  risk: string;
  tenantId?: string;
  workspaceId?: string;
  userId?: string;
  agentId?: string;
  taskId?: string;
  roleName?: string;
  resourceScope?: string;
  resourceType?: string;
  resourceAction?: string;
  resourceSensitivity?: string;
  reason?: string;
  status?: string;
  errorCode?: string;
  logFile: string;
}

function clampInteger(value: unknown, fallback: number, max: number): number {
  const parsed = Number.parseInt(String(value || ''), 10);
  if (!Number.isFinite(parsed) || parsed <= 0) return fallback;
  return Math.min(parsed, max);
}

function safeRelativePath(filePath: string): string {
  return path.relative(process.cwd(), filePath).replace(/\\/g, '/');
}

function listJsonlFiles(root: string): string[] {
  const results: string[] = [];
  if (!fs.existsSync(root)) return results;
  const visit = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        visit(fullPath);
        continue;
      }
      if (entry.isFile() && entry.name.endsWith('.jsonl')) results.push(fullPath);
    }
  };
  visit(root);
  return results;
}

function matchesAuditFilter(value: unknown, expected: unknown): boolean {
  const needle = typeof expected === 'string' ? expected.trim().toLowerCase() : '';
  if (!needle) return true;
  return String(value || '').toLowerCase().includes(needle);
}

function collectToolAuditEvents(query: any = {}): { events: ToolAuditEvent[]; scannedFiles: number; root: string } {
  const limit = clampInteger(query.limit, DEFAULT_AUDIT_LIMIT, MAX_AUDIT_LIMIT);
  const offset = Math.max(0, Number.parseInt(String(query.offset || '0'), 10) || 0);
  const fileLimit = clampInteger(query.fileLimit, DEFAULT_AUDIT_FILE_LIMIT, MAX_AUDIT_FILE_LIMIT);
  const root = path.resolve(AUDIT_LOG_ROOT);
  const files = listJsonlFiles(root)
    .map(file => ({ file, mtimeMs: fs.statSync(file).mtimeMs }))
    .sort((a, b) => b.mtimeMs - a.mtimeMs)
    .slice(0, fileLimit)
    .map(item => item.file);
  const events: ToolAuditEvent[] = [];

  for (const file of files) {
    const lines = fs.readFileSync(file, 'utf-8').split(/\r?\n/).filter(Boolean);
    for (const line of lines) {
      let entry: any;
      try {
        entry = JSON.parse(line);
      } catch {
        continue;
      }
      if (entry?.entry_type !== 'turn') continue;
      for (const call of entry.assistant?.tool_calls || []) {
        const audit = call.audit_evidence || call.auditEvidence;
        if (!audit || audit.type !== 'tool_authorization') continue;
        const event: ToolAuditEvent = {
          timestamp: audit.timestamp || entry.timestamp,
          sessionId: entry.session_id,
          sessionType: entry.session_type,
          turnId: entry.turn_id,
          turn: entry.turn,
          toolCallId: call.tool_call_id || call.id || '',
          toolName: audit.toolName || call.name,
          decision: audit.decision,
          policyId: audit.policyId,
          risk: audit.risk,
          tenantId: audit.tenantId,
          workspaceId: audit.workspaceId,
          userId: audit.userId,
          agentId: audit.agentId,
          taskId: audit.taskId,
          roleName: audit.roleName,
          resourceScope: audit.resourceScope,
          resourceType: audit.resourceType,
          resourceAction: audit.resourceAction,
          resourceSensitivity: audit.resourceSensitivity,
          reason: audit.reason,
          status: call.status,
          errorCode: call.error_code || call.errorCode,
          logFile: safeRelativePath(file),
        };
        if (!matchesAuditFilter(event.tenantId, query.tenantId)) continue;
        if (!matchesAuditFilter(event.workspaceId, query.workspaceId)) continue;
        if (!matchesAuditFilter(event.userId, query.userId)) continue;
        if (!matchesAuditFilter(event.toolName, query.toolName)) continue;
        if (!matchesAuditFilter(event.decision, query.decision)) continue;
        if (!matchesAuditFilter(event.resourceType, query.resourceType)) continue;
        if (!matchesAuditFilter(event.resourceAction, query.resourceAction)) continue;
        if (!matchesAuditFilter(event.resourceSensitivity, query.resourceSensitivity)) continue;
        events.push(event);
      }
    }
  }

  events.sort((a, b) => String(b.timestamp).localeCompare(String(a.timestamp)));
  const filtered = events.slice(offset, offset + limit);
  return {
    backend: 'jsonl' as any,
    events: filtered,
    total: events.length,
    limit,
    offset,
    scannedFiles: files.length,
    root: safeRelativePath(root),
    aggregates: {
      byDecision: aggregateAuditEvents(events, 'decision'),
      byTool: aggregateAuditEvents(events, 'toolName'),
      byPolicy: aggregateAuditEvents(events, 'policyId'),
    },
  } as any;
}

function aggregateAuditEvents(events: ToolAuditEvent[], key: keyof ToolAuditEvent): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const event of events) {
    const label = String(event[key] || 'unknown');
    counts[label] = (counts[label] || 0) + 1;
  }
  return Object.fromEntries(Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 20));
}

async function queryToolAuditEvents(query: any): Promise<any> {
  const normalizedQuery = applyAuditPreset(query);
  const backend = String(query.backend || process.env.XIAOBA_TOOL_AUDIT_BACKEND || 'mysql').trim().toLowerCase();
  if (backend !== 'jsonl') {
    try {
      return await ToolAuditStore.query({
        tenantId: asQueryString(normalizedQuery.tenantId),
        workspaceId: asQueryString(normalizedQuery.workspaceId),
        userId: asQueryString(normalizedQuery.userId),
        toolName: asQueryString(normalizedQuery.toolName),
        decision: asQueryString(normalizedQuery.decision),
        policyId: asQueryString(normalizedQuery.policyId),
        resourceType: asQueryString(normalizedQuery.resourceType),
        resourceAction: asQueryString(normalizedQuery.resourceAction),
        resourceSensitivity: asQueryString(normalizedQuery.resourceSensitivity),
        from: asQueryString(normalizedQuery.from),
        to: asQueryString(normalizedQuery.to),
        limit: clampInteger(normalizedQuery.limit, DEFAULT_AUDIT_LIMIT, MAX_AUDIT_LIMIT),
        offset: Math.max(0, Number.parseInt(String(normalizedQuery.offset || '0'), 10) || 0),
      });
    } catch (error: any) {
      if (backend === 'mysql') {
        const fallback = collectToolAuditEvents(normalizedQuery) as any;
        fallback.fallbackReason = error.message || String(error);
        return fallback;
      }
      throw error;
    }
  }
  return collectToolAuditEvents(normalizedQuery);
}

function asQueryString(value: unknown): string | undefined {
  const text = typeof value === 'string' ? value.trim() : '';
  return text || undefined;
}

interface AuditReportPreset {
  id: string;
  label: string;
  description?: string;
  query: Record<string, string | number>;
}

function defaultAuditReportPresets(now = new Date()): AuditReportPreset[] {
  const isoDaysAgo = (days: number) => new Date(now.getTime() - days * 24 * 60 * 60 * 1000).toISOString();
  return [
    { id: 'denied-24h', label: 'Denied in 24h', description: 'Denied authorization decisions in the last day.', query: { decision: 'denied', from: isoDaysAgo(1) } },
    { id: 'secret-reads-7d', label: 'Secret reads in 7d', description: 'File read attempts against secret-classified resources.', query: { resourceAction: 'read', resourceSensitivity: 'secret', from: isoDaysAgo(7) } },
    { id: 'command-exec-7d', label: 'Command execution in 7d', description: 'Shell command execution audit events.', query: { resourceType: 'command', from: isoDaysAgo(7) } },
    { id: 'tenant-weekly', label: 'Tenant weekly', description: 'Weekly tenant governance rollup template.', query: { from: isoDaysAgo(7), limit: 500 } },
  ];
}

function loadAuditReportPresets(): { path: string; exists: boolean; presets: AuditReportPreset[] } {
  const presetPath = path.resolve(process.env.XIAOBA_TOOL_AUDIT_PRESET_PATH || DEFAULT_AUDIT_PRESET_PATH);
  const defaults = defaultAuditReportPresets();
  if (!fs.existsSync(presetPath)) {
    return { path: presetPath, exists: false, presets: defaults };
  }
  const custom = validateAuditReportPresets(JSON.parse(fs.readFileSync(presetPath, 'utf-8')));
  const byId = new Map(defaults.map(preset => [preset.id, preset]));
  for (const preset of custom) byId.set(preset.id, preset);
  return { path: presetPath, exists: true, presets: [...byId.values()] };
}

function saveAuditReportPresets(input: unknown): { path: string; presets: AuditReportPreset[] } {
  const presets = validateAuditReportPresets(input);
  const presetPath = path.resolve(process.env.XIAOBA_TOOL_AUDIT_PRESET_PATH || DEFAULT_AUDIT_PRESET_PATH);
  fs.mkdirSync(path.dirname(presetPath), { recursive: true });
  fs.writeFileSync(presetPath, `${JSON.stringify(presets, null, 2)}\n`, 'utf-8');
  return { path: presetPath, presets };
}

function validateAuditReportPresets(input: unknown): AuditReportPreset[] {
  if (!Array.isArray(input)) throw new Error('Audit report presets must be an array.');
  return input.map((item: any) => {
    if (!item || typeof item !== 'object') throw new Error('Audit report preset must be an object.');
    const id = String(item.id || '').trim();
    const label = String(item.label || '').trim();
    if (!/^[A-Za-z0-9_.:@-]{1,120}$/.test(id)) throw new Error(`Invalid audit report preset id: ${id}`);
    if (!label) throw new Error(`Audit report preset ${id} requires label.`);
    return {
      id,
      label: label.slice(0, 160),
      ...(typeof item.description === 'string' && item.description.trim() ? { description: item.description.trim().slice(0, 300) } : {}),
      query: sanitizeAuditPresetQuery(item.query),
    };
  });
}

function sanitizeAuditPresetQuery(input: unknown): Record<string, string | number> {
  const raw = input && typeof input === 'object' ? input as Record<string, unknown> : {};
  const allowed = new Set(['tenantId', 'workspaceId', 'userId', 'toolName', 'decision', 'policyId', 'resourceType', 'resourceAction', 'resourceSensitivity', 'from', 'to', 'limit']);
  const output: Record<string, string | number> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (!allowed.has(key)) continue;
    if (key === 'limit') {
      output.limit = clampInteger(value, DEFAULT_AUDIT_LIMIT, MAX_AUDIT_LIMIT);
      continue;
    }
    const text = String(value || '').trim();
    if (text) output[key] = text.slice(0, 240);
  }
  return output;
}

function applyAuditPreset(query: any): any {
  const presetId = asQueryString(query.preset);
  if (!presetId) return query;
  const preset = loadAuditReportPresets().presets.find(item => item.id === presetId);
  if (!preset) return query;
  return { ...preset.query, ...query };
}

interface CostReportPreset {
  id: string;
  label: string;
  description?: string;
  query: Record<string, string | number>;
}

function defaultCostReportPresets(now = new Date()): CostReportPreset[] {
  const isoDaysAgo = (days: number) => new Date(now.getTime() - days * 24 * 60 * 60 * 1000).toISOString();
  return [
    { id: 'tenant-today', label: 'Tenant today', description: 'Current-day tenant cost and usage.', query: { from: isoDaysAgo(1), limit: 500 } },
    { id: 'budget-alerts-7d', label: 'Budget alerts 7d', description: 'Budget warning and blocking decisions in the last week.', query: { eventType: 'budget_decision', from: isoDaysAgo(7), limit: 500 } },
    { id: 'skill-quality-7d', label: 'Skill quality 7d', description: 'Skill and role cost-quality rollup for the last week.', query: { from: isoDaysAgo(7), limit: 500 } },
    { id: 'model-cost-7d', label: 'Model cost 7d', description: 'Model/provider cost and token usage in the last week.', query: { eventType: 'provider_usage', from: isoDaysAgo(7), limit: 500 } },
  ];
}

function loadCostReportPresets(): { path: string; exists: boolean; presets: CostReportPreset[] } {
  const presetPath = path.resolve(process.env.XIAOBA_COST_PRESET_PATH || DEFAULT_COST_PRESET_PATH);
  const defaults = defaultCostReportPresets();
  if (!fs.existsSync(presetPath)) {
    return { path: presetPath, exists: false, presets: defaults };
  }
  const custom = validateCostReportPresets(JSON.parse(fs.readFileSync(presetPath, 'utf-8')));
  const byId = new Map(defaults.map(preset => [preset.id, preset]));
  for (const preset of custom) byId.set(preset.id, preset);
  return { path: presetPath, exists: true, presets: [...byId.values()] };
}

function saveCostReportPresets(input: unknown): { path: string; presets: CostReportPreset[] } {
  const presets = validateCostReportPresets(input);
  const presetPath = path.resolve(process.env.XIAOBA_COST_PRESET_PATH || DEFAULT_COST_PRESET_PATH);
  fs.mkdirSync(path.dirname(presetPath), { recursive: true });
  fs.writeFileSync(presetPath, `${JSON.stringify(presets, null, 2)}\n`, 'utf-8');
  return { path: presetPath, presets };
}

function validateCostReportPresets(input: unknown): CostReportPreset[] {
  if (!Array.isArray(input)) throw new Error('Cost report presets must be an array.');
  return input.map((item: any) => {
    if (!item || typeof item !== 'object') throw new Error('Cost report preset must be an object.');
    const id = String(item.id || '').trim();
    const label = String(item.label || '').trim();
    if (!/^[A-Za-z0-9_.:@-]{1,120}$/.test(id)) throw new Error(`Invalid cost report preset id: ${id}`);
    if (!label) throw new Error(`Cost report preset ${id} requires label.`);
    return {
      id,
      label: label.slice(0, 160),
      ...(typeof item.description === 'string' && item.description.trim() ? { description: item.description.trim().slice(0, 300) } : {}),
      query: sanitizeCostPresetQuery(item.query),
    };
  });
}

function sanitizeCostPresetQuery(input: unknown): Record<string, string | number> {
  const raw = input && typeof input === 'object' ? input as Record<string, unknown> : {};
  const allowed = new Set(['tenantId', 'workspaceId', 'userId', 'provider', 'model', 'eventType', 'roleName', 'skillName', 'from', 'to', 'limit']);
  const output: Record<string, string | number> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (!allowed.has(key)) continue;
    if (key === 'limit') {
      output.limit = clampInteger(value, DEFAULT_AUDIT_LIMIT, MAX_AUDIT_LIMIT);
      continue;
    }
    const text = String(value || '').trim();
    if (text) output[key] = text.slice(0, 240);
  }
  return output;
}

function applyCostPreset(query: any): any {
  const presetId = asQueryString(query.preset);
  if (!presetId) return query;
  const preset = loadCostReportPresets().presets.find(item => item.id === presetId);
  if (!preset) return query;
  return { ...preset.query, ...query };
}

function normalizeCostQuery(query: any): any {
  const normalized = applyCostPreset(query);
  return {
    tenantId: asQueryString(normalized.tenantId),
    workspaceId: asQueryString(normalized.workspaceId),
    userId: asQueryString(normalized.userId),
    provider: asQueryString(normalized.provider),
    model: asQueryString(normalized.model),
    eventType: asQueryString(normalized.eventType),
    roleName: asQueryString(normalized.roleName),
    skillName: asQueryString(normalized.skillName),
    from: asQueryString(normalized.from),
    to: asQueryString(normalized.to),
    limit: clampInteger(normalized.limit, DEFAULT_AUDIT_LIMIT, MAX_AUDIT_LIMIT),
    offset: Math.max(0, Number.parseInt(String(normalized.offset || '0'), 10) || 0),
  };
}

async function queryCostEvents(query: any): Promise<any> {
  return CostEventStore.query(normalizeCostQuery(query));
}

async function queryCostSkillQuality(query: any): Promise<any> {
  const normalized = normalizeCostQuery({ ...query, limit: query.limit || 500, offset: 0 });
  const result = await CostEventStore.query(normalized);
  const rows = buildCostQualityRows(result.events || []);
  return {
    backend: result.backend,
    totalEvents: result.total,
    limit: normalized.limit,
    filters: normalized,
    rows,
    aggregates: result.aggregates,
  };
}

async function queryCostBusinessKpis(query: any): Promise<any> {
  const normalized = normalizeCostQuery({ ...query, limit: query.limit || 500, offset: 0 });
  const result = await CostEventStore.query(normalized);
  const events = result.events || [];
  const providerCalls = events.filter((event: any) => event.eventType === 'provider_usage').length;
  const budgetEvents = events.filter((event: any) => event.eventType === 'budget_decision');
  const budgetBlocks = budgetEvents.filter((event: any) => String(event.budgetDecision || '').startsWith('block:')).length;
  const budgetWarnings = budgetEvents.length - budgetBlocks;
  const totals = result.aggregates?.totals || {};
  return {
    backend: result.backend,
    totalEvents: result.total,
    filters: normalized,
    kpis: {
      totalTokens: Number(totals.totalTokens || 0),
      estimatedCostUsd: Number(totals.estimatedCostUsd || 0),
      providerCalls,
      avgTokensPerProviderCall: providerCalls ? Math.round(Number(totals.totalTokens || 0) / providerCalls) : 0,
      budgetWarnings,
      budgetBlocks,
      savedToolDefinitionTokens: Number(totals.savedToolDefinitionTokens || 0),
      savedChars: Number(totals.savedChars || 0),
      topTenant: firstAggregateLabel(result.aggregates?.byTenant),
      topRole: firstAggregateLabel(result.aggregates?.byRole),
      topSkill: firstAggregateLabel(result.aggregates?.bySkill),
      topModel: firstAggregateLabel(result.aggregates?.byModel),
      topProvider: firstAggregateLabel(result.aggregates?.byProvider),
    },
    aggregates: result.aggregates,
  };
}

function buildCostQualityRows(events: any[]): any[] {
  const grouped = new Map<string, any>();
  for (const event of events) {
    const key = [
      event.tenantId || 'local',
      event.roleName || 'unknown-role',
      event.skillName || 'unknown-skill',
      event.provider || 'unknown-provider',
      event.model || 'unknown-model',
    ].join('\t');
    const row = grouped.get(key) || {
      tenantId: event.tenantId || 'local',
      roleName: event.roleName || 'unknown-role',
      skillName: event.skillName || 'unknown-skill',
      provider: event.provider || 'unknown-provider',
      model: event.model || 'unknown-model',
      events: 0,
      providerCalls: 0,
      budgetWarnings: 0,
      budgetBlocks: 0,
      totalTokens: 0,
      estimatedCostUsd: 0,
      savedToolDefinitionTokens: 0,
      savedChars: 0,
      turns: new Set<number>(),
    };
    row.events += 1;
    row.totalTokens += Number(event.totalTokens || event.estimatedPromptTokens || 0);
    row.estimatedCostUsd += Number(event.estimatedCostUsd || 0);
    row.savedToolDefinitionTokens += Number(event.savedToolDefinitionTokens || 0);
    row.savedChars += Number(event.savedChars || 0);
    if (event.turn) row.turns.add(Number(event.turn));
    if (event.eventType === 'provider_usage') row.providerCalls += 1;
    if (event.eventType === 'budget_decision') {
      const decision = String(event.budgetDecision || '');
      if (decision.startsWith('block:')) row.budgetBlocks += 1;
      else row.budgetWarnings += 1;
    }
    grouped.set(key, row);
  }
  return [...grouped.values()]
    .map(row => ({
      ...row,
      turnCount: row.turns.size,
      avgTokensPerProviderCall: row.providerCalls ? Math.round(row.totalTokens / row.providerCalls) : 0,
      estimatedCostUsd: Number(row.estimatedCostUsd.toFixed(8)),
      turns: undefined,
    }))
    .sort((a, b) => b.estimatedCostUsd - a.estimatedCostUsd || b.totalTokens - a.totalTokens)
    .slice(0, 50);
}

function firstAggregateLabel(input: Record<string, number> | undefined): { label: string; value: number } | null {
  const first = Object.entries(input || {}).find(([label]) => label && label !== 'unknown');
  return first ? { label: first[0], value: Number(first[1] || 0) } : null;
}

export function createToolPolicyRouter(): Router {
  const router = Router();

  router.get('/policies/tools', (_req, res) => {
    try {
      res.json(loadToolPolicyDocument());
    } catch (e: any) {
      res.status(500).json({ error: e.message });
    }
  });

  router.put('/policies/tools', (req, res) => {
    try {
      const saved = saveToolPolicyDocument(validateToolPolicyDocument(req.body));
      res.json({ ok: true, ...saved });
    } catch (e: any) {
      res.status(400).json({ error: e.message });
    }
  });

  router.post('/policies/tools/validate', (req, res) => {
    try {
      const document = validateToolPolicyDocument(req.body);
      res.json({ ok: true, document });
    } catch (e: any) {
      res.status(400).json({ ok: false, error: e.message });
    }
  });

  router.get('/policies/tools/audit/events', async (req, res) => {
    try {
      const result = await queryToolAuditEvents(req.query);
      if (String(req.query.format || '').toLowerCase() === 'csv') {
        res.setHeader('content-type', 'text/csv; charset=utf-8');
        res.setHeader('content-disposition', 'attachment; filename="xiaoba-tool-audit.csv"');
        res.send(auditRowsToCsv(result.events || []));
        return;
      }
      res.json(result);
    } catch (e: any) {
      res.status(500).json({ error: e.message });
    }
  });

  router.get('/policies/tools/audit/presets', (_req, res) => {
    try {
      res.json(loadAuditReportPresets());
    } catch (e: any) {
      res.status(500).json({ error: e.message });
    }
  });

  router.put('/policies/tools/audit/presets', (req, res) => {
    try {
      const saved = saveAuditReportPresets(req.body);
      res.json({ ok: true, ...saved });
    } catch (e: any) {
      res.status(400).json({ error: e.message });
    }
  });

  router.get('/policies/tools/tenants/:tenantId', (req, res) => {
    try {
      const loaded = loadToolPolicyDocument();
      const tenant = loaded.document.tenants?.[req.params.tenantId];
      if (!tenant) {
        res.status(404).json({ error: 'Tenant policy not found', tenantId: req.params.tenantId, path: loaded.path });
        return;
      }
      res.json({ path: loaded.path, tenantId: req.params.tenantId, policy: tenant });
    } catch (e: any) {
      res.status(500).json({ error: e.message });
    }
  });

  router.put('/policies/tools/tenants/:tenantId', (req, res) => {
    try {
      const saved = upsertTenantToolPolicy(req.params.tenantId, validateTenantPolicy(req.body));
      res.json({ ok: true, path: saved.path, tenantId: req.params.tenantId, policy: saved.tenant });
    } catch (e: any) {
      res.status(400).json({ error: e.message });
    }
  });

  router.put('/policies/tools/tenants/:tenantId/roles/:roleId', (req, res) => {
    try {
      const saved = upsertTenantToolRole(req.params.tenantId, req.params.roleId, req.body);
      res.json({ ok: true, path: saved.path, tenantId: req.params.tenantId, roleId: req.params.roleId, role: saved.role });
    } catch (e: any) {
      res.status(400).json({ error: e.message });
    }
  });

  router.delete('/policies/tools/tenants/:tenantId/roles/:roleId', (req, res) => {
    try {
      const result = deleteTenantToolRole(req.params.tenantId, req.params.roleId);
      res.json({ ok: true, path: result.path, tenantId: req.params.tenantId, roleId: req.params.roleId, deleted: result.deleted });
    } catch (e: any) {
      res.status(400).json({ error: e.message });
    }
  });

  router.put('/policies/tools/tenants/:tenantId/users/:userId', (req, res) => {
    try {
      const saved = upsertTenantToolUser(req.params.tenantId, req.params.userId, req.body);
      res.json({ ok: true, path: saved.path, tenantId: req.params.tenantId, userId: req.params.userId, user: saved.user });
    } catch (e: any) {
      res.status(400).json({ error: e.message });
    }
  });

  router.delete('/policies/tools/tenants/:tenantId/users/:userId', (req, res) => {
    try {
      const result = deleteTenantToolUser(req.params.tenantId, req.params.userId);
      res.json({ ok: true, path: result.path, tenantId: req.params.tenantId, userId: req.params.userId, deleted: result.deleted });
    } catch (e: any) {
      res.status(400).json({ error: e.message });
    }
  });

  router.delete('/policies/tools/tenants/:tenantId', (req, res) => {
    try {
      const result = deleteTenantToolPolicy(req.params.tenantId);
      res.json({ ok: true, path: result.path, tenantId: req.params.tenantId, deleted: result.deleted });
    } catch (e: any) {
      res.status(400).json({ error: e.message });
    }
  });

  return router;
}

export function createCostCenterRouter(): Router {
  const router = Router();

  router.get('/cost/budgets', (_req, res) => {
    try {
      res.json(loadCostBudgetPolicyDocument());
    } catch (e: any) {
      res.status(500).json({ error: e.message });
    }
  });

  router.put('/cost/budgets', (req, res) => {
    try {
      const saved = saveCostBudgetPolicyDocument(validateCostBudgetPolicyDocument(req.body));
      res.json({ ok: true, ...saved });
    } catch (e: any) {
      res.status(400).json({ error: e.message });
    }
  });

  router.post('/cost/budgets/validate', (req, res) => {
    try {
      const document = validateCostBudgetPolicyDocument(req.body);
      res.json({ ok: true, document });
    } catch (e: any) {
      res.status(400).json({ ok: false, error: e.message });
    }
  });

  router.get('/cost/alerts', async (req, res) => {
    try {
      const result = await CostEventStore.query({
        tenantId: asQueryString(req.query.tenantId),
        workspaceId: asQueryString(req.query.workspaceId),
        userId: asQueryString(req.query.userId),
        provider: asQueryString(req.query.provider),
        model: asQueryString(req.query.model),
        eventType: 'budget_decision',
        roleName: asQueryString(req.query.roleName),
        skillName: asQueryString(req.query.skillName),
        from: asQueryString(req.query.from),
        to: asQueryString(req.query.to),
        limit: Number(req.query.limit || 100),
        offset: Number(req.query.offset || 0),
      });
      res.json(result);
    } catch (e: any) {
      res.status(500).json({ error: e.message });
    }
  });

  router.get('/cost/presets', (_req, res) => {
    try {
      res.json(loadCostReportPresets());
    } catch (e: any) {
      res.status(500).json({ error: e.message });
    }
  });

  router.put('/cost/presets', (req, res) => {
    try {
      const saved = saveCostReportPresets(req.body);
      res.json({ ok: true, ...saved });
    } catch (e: any) {
      res.status(400).json({ error: e.message });
    }
  });

  router.get('/cost/reports/skill-quality', async (req, res) => {
    try {
      res.json(await queryCostSkillQuality(req.query));
    } catch (e: any) {
      res.status(500).json({ error: e.message });
    }
  });

  router.get('/cost/reports/kpis', async (req, res) => {
    try {
      res.json(await queryCostBusinessKpis(req.query));
    } catch (e: any) {
      res.status(500).json({ error: e.message });
    }
  });

  router.get('/cost/events', async (req, res) => {
    try {
      const result = await queryCostEvents(req.query);
      if (String(req.query.format || '').toLowerCase() === 'csv') {
        res.setHeader('content-type', 'text/csv; charset=utf-8');
        res.setHeader('content-disposition', 'attachment; filename="xiaoba-cost-events.csv"');
        res.send(costRowsToCsv(result.events || []));
        return;
      }
      res.json(result);
    } catch (e: any) {
      res.status(500).json({ error: e.message });
    }
  });

  return router;
}

function extractDashboardToken(req: any): string {
  const headerToken = typeof req.header === 'function' ? req.header('x-xiaoba-token') : '';
  if (headerToken) return String(headerToken).trim();

  const auth = typeof req.header === 'function' ? String(req.header('authorization') || '') : '';
  const bearer = auth.match(/^Bearer\s+(.+)$/i);
  if (bearer) return bearer[1].trim();

  const queryToken = typeof req.query?.token === 'string' ? req.query.token : '';
  return queryToken.trim();
}

function requireDashboardAuth(authToken: string | undefined) {
  const expected = authToken?.trim();
  return (req: any, res: any, next: any) => {
    if (!expected) {
      next();
      return;
    }

    if (req.method === 'GET' && req.path === '/status') {
      next();
      return;
    }

    if (extractDashboardToken(req) === expected) {
      next();
      return;
    }

    res.status(401).json({ error: 'Dashboard auth token required' });
  };
}

/**
 * 安装 skill 的 npm 依赖（读取 SKILL.md 的 npm-dependencies 字段）
 */
export function createSkillFactoryRouter(): Router {
  const router = Router();

  router.get('/skill-factory/registry', async (req, res) => {
    try {
      const records = await listSkillRegistry({
        includeInternalBenchmarkSkills: String(req.query.includeInternal || '') === 'true',
      });
      res.json({
        total: records.length,
        records: records.map(record => ({
          manifest: record.manifest,
          source: record.source,
          roleName: record.roleName,
          packageDir: path.relative(process.cwd(), record.packageDir),
          skillPath: path.relative(process.cwd(), record.skillPath),
          packageHash: record.packageHash,
          userInvocable: record.userInvocable,
          autoInvocable: record.autoInvocable,
          issues: record.issues,
        })),
      });
    } catch (e: any) {
      res.status(500).json({ error: e.message });
    }
  });

  router.get('/skill-factory/evals', (_req, res) => {
    try {
      const scorecards = listSkillEvalScorecards();
      res.json({ total: scorecards.length, scorecards });
    } catch (e: any) {
      res.status(500).json({ error: e.message });
    }
  });

  router.post('/skill-factory/evals/run', async (req, res) => {
    try {
      const result = await runSkillEval({
        skillId: safeBodyString(req.body?.skillId),
        all: req.body?.all === true,
        casesDir: safeBodyString(req.body?.casesDir),
        outDir: safeBodyString(req.body?.outDir),
        runId: safeBodyString(req.body?.runId),
        required: req.body?.required === true,
      });
      res.json(result);
    } catch (e: any) {
      res.status(400).json({ error: e.message });
    }
  });

  router.get('/skill-factory/releases', (_req, res) => {
    try {
      res.json(loadSkillReleaseState());
    } catch (e: any) {
      res.status(500).json({ error: e.message });
    }
  });

  router.post('/skill-factory/releases/publish', async (req, res) => {
    try {
      const record = await publishSkillRelease({
        skillId: requiredBodyString(req.body?.skillId, 'skillId'),
        version: safeBodyString(req.body?.version),
        channel: safeBodyString(req.body?.channel),
        scorecardPath: safeBodyString(req.body?.scorecardPath),
        force: req.body?.force === true,
      });
      res.json({ status: 'published', record });
    } catch (e: any) {
      res.status(400).json({ error: e.message });
    }
  });

  router.post('/skill-factory/releases/rollback', (req, res) => {
    try {
      const record = rollbackSkillRelease({
        skillId: requiredBodyString(req.body?.skillId, 'skillId'),
        toVersion: requiredBodyString(req.body?.toVersion, 'toVersion'),
      });
      res.json({ status: 'rolled_back', record });
    } catch (e: any) {
      res.status(400).json({ error: e.message });
    }
  });

  router.post('/skill-factory/releases/deprecate', (req, res) => {
    try {
      const record = deprecateSkillRelease({
        skillId: requiredBodyString(req.body?.skillId, 'skillId'),
        version: requiredBodyString(req.body?.version, 'version'),
      });
      res.json({ status: 'deprecated', record });
    } catch (e: any) {
      res.status(400).json({ error: e.message });
    }
  });

  router.get('/skill-factory/metrics', (req, res) => {
    try {
      const events = querySkillMetrics({
        skillId: safeQueryString(req.query.skillId),
        tenantId: safeQueryString(req.query.tenantId),
        eventType: safeQueryString(req.query.eventType) as any,
        limit: safeQueryNumber(req.query.limit),
      });
      res.json({ aggregate: aggregateSkillMetrics(events), events });
    } catch (e: any) {
      res.status(500).json({ error: e.message });
    }
  });

  router.post('/skill-factory/improvements', (req, res) => {
    try {
      const draft = createSkillImprovementDraft({
        scorecardPath: requiredBodyString(req.body?.scorecardPath, 'scorecardPath'),
        outDir: safeBodyString(req.body?.outDir),
        runId: safeBodyString(req.body?.runId),
      });
      res.json(draft);
    } catch (e: any) {
      res.status(400).json({ error: e.message });
    }
  });

  return router;
}

export function createIssueTrackerRouter(): Router {
  const router = Router();
  const store = new IssueTrackerStore();

  router.get('/issues/tracker', (_req, res) => {
    try {
      res.json(store.snapshot());
    } catch (e: any) {
      res.status(500).json({ error: e.message });
    }
  });

  router.put('/issues/stages', (req, res) => {
    try {
      res.json(store.saveStages(req.body?.stages ?? req.body));
    } catch (e: any) {
      res.status(400).json({ error: e.message });
    }
  });

  router.put('/issues/types', (req, res) => {
    try {
      res.json(store.saveTypes(req.body?.types ?? req.body));
    } catch (e: any) {
      res.status(400).json({ error: e.message });
    }
  });

  router.post('/issues', (req, res) => {
    try {
      res.status(201).json(store.createIssue({
        title: req.body?.title,
        description: req.body?.description,
        typeId: req.body?.typeId,
        assigneeKind: req.body?.assigneeKind,
        assigneeId: req.body?.assigneeId,
      }));
    } catch (e: any) {
      res.status(400).json({ error: e.message });
    }
  });

  router.post('/issues/:issueId/transitions', (req, res) => {
    try {
      res.json(store.transition(
        req.params.issueId,
        req.body?.action,
        safeBodyString(req.body?.actorId) || 'dashboard',
        safeBodyString(req.body?.comment) || '',
      ));
    } catch (e: any) {
      res.status(400).json({ error: e.message });
    }
  });

  router.post('/issues/:issueId/comments', (req, res) => {
    try {
      res.status(201).json(store.comment(
        req.params.issueId,
        req.body?.message,
        safeBodyString(req.body?.actorId) || 'dashboard',
      ));
    } catch (e: any) {
      res.status(400).json({ error: e.message });
    }
  });

  return router;
}

function installSkillNpmDeps(skillDir: string, warnings: string[] = []): void {
  if (process.env.XIAOBA_SKILL_INSTALL_DEPS !== 'true') {
    if (['SKILL.md', 'SKILL.MD'].some(f => fs.existsSync(path.join(skillDir, f)))) {
      const skillMdPath = ['SKILL.md', 'SKILL.MD'].map(f => path.join(skillDir, f)).find(f => fs.existsSync(f));
      if (skillMdPath) {
        try {
          const { data } = matter(fs.readFileSync(skillMdPath, 'utf-8'));
          const deps: string[] = data['npm-dependencies'];
          if (Array.isArray(deps) && deps.length > 0) {
            warnings.push('已跳过 npm 依赖自动安装；如需允许，请设置 XIAOBA_SKILL_INSTALL_DEPS=true 后重试或手动安装。');
          }
        } catch {}
      }
    }
    return;
  }

  const skillMdPath = ['SKILL.md', 'SKILL.MD'].map(f => path.join(skillDir, f)).find(f => fs.existsSync(f));
  if (!skillMdPath) return;

  try {
    const { data } = matter(fs.readFileSync(skillMdPath, 'utf-8'));
    const deps: string[] = data['npm-dependencies'];
    if (!deps || !Array.isArray(deps) || deps.length === 0) return;

    const projectRoot = process.cwd();
    const safeDeps = deps.filter(isSafeDependencySpecifier);
    if (safeDeps.length !== deps.length || safeDeps.length === 0) {
      warnings.push('npm 依赖声明包含不安全或无效条目，已跳过自动安装。');
      return;
    }
    execFileSync(npmExecutable(), ['install', '--no-save', ...safeDeps], { cwd: projectRoot, timeout: 120000 });
  } catch (e: any) {
    warnings.push(`npm 依赖安装失败: ${e.message || String(e)}`);
  }
}

export function createApiRouter(serviceManager: ServiceManager, options: DashboardApiOptions = {}): Router {
  const router = Router();
  router.use(requireDashboardAuth(options.authToken));
  router.use(createPetRouter());
  router.use(createRoomRouter());
  router.use(createToolPolicyRouter());
  router.use(createCostCenterRouter());
  router.use(createSkillFactoryRouter());
  router.use(createIssueTrackerRouter());

  // ==================== 总览 ====================

  router.get('/status', (_req, res) => {
    const config = ConfigManager.getConfig();
    const services = serviceManager.getAll();
    const activeRole = getDashboardActiveRole();
    res.json({
      version: APP_VERSION,
      role: activeRole,
      roleDetail: getRoleSummary(activeRole || 'base', activeRole),
      hostname: os.hostname(),
      platform: os.platform(),
      nodeVersion: process.version,
      cwd: process.cwd(),
      model: config.model,
      provider: config.provider,
      skillsPath: PathResolver.getSkillsPath(),
      services,
    });
  });

  router.get('/navigation/pending', (req, res) => {
    const since = Number.parseInt(String(req.query.since || '0'), 10) || 0;
    if (!dashboardNavigationRequest || dashboardNavigationRequest.id <= since) {
      res.json({ id: dashboardNavigationRequestId, page: null });
      return;
    }
    res.json(dashboardNavigationRequest);
  });

  router.get('/navigation/open', (req, res) => {
    const page = normalizeDashboardPage(req.query.page);
    if (!page) {
      res.status(400).json({ error: 'Invalid dashboard page' });
      return;
    }
    dashboardNavigationRequest = {
      id: ++dashboardNavigationRequestId,
      page,
      createdAt: Date.now(),
    };
    let handled = false;
    try {
      if (options.onNavigate) {
        options.onNavigate(page);
        handled = true;
      }
    } catch {}
    res.json({ ok: true, handled, request: dashboardNavigationRequest });
  });

  // ==================== 角色管理 ====================

  router.get('/roles', async (_req, res) => {
    try {
      const activeRole = getDashboardActiveRole();
      const roles = [
        getBaseRoleSummary(activeRole),
        ...RoleResolver.listAvailableRoles().map(roleName => getRoleSummary(roleName, activeRole)),
      ];
      res.json({
        active: activeRole || null,
        roles,
      });
    } catch (e: any) {
      if (isSkillInstallValidationError(e)) {
        res.status(400).json({ error: e.message });
        return;
      }
      res.status(500).json({ error: e.message });
    }
  });

  router.post('/roles/active', (req, res) => {
    try {
      const roleName = typeof req.body?.role === 'string' ? req.body.role.trim() : '';

      if (!roleName || ['base', 'default', 'none'].includes(RoleResolver.normalizeRoleName(roleName))) {
        RoleResolver.clearActiveRole();
      } else {
        RoleResolver.activateRole(roleName);
      }

      const activeRole = getDashboardActiveRole();
      const runningServices = serviceManager.getAll().filter(service => service.status === 'running');
      res.json({
        ok: true,
        active: activeRole || null,
        role: getRoleSummary(activeRole || 'base', activeRole),
        runningServices,
        requiresRestart: runningServices.length > 0,
      });
    } catch (e: any) {
      res.status(400).json({ error: e.message });
    }
  });

  router.get('/roles/:name/skills', async (req, res) => {
    try {
      const roleName = req.params.name;
      const skills = await withTemporaryRole(roleName, async () => {
        const manager = new SkillManager();
        await manager.loadSkills();
        return manager.getAllSkills().map(s => ({
          name: s.metadata.name,
          aliases: s.metadata.aliases || [],
          description: s.metadata.description,
          argumentHint: s.metadata.argumentHint || null,
          userInvocable: s.metadata.userInvocable !== false,
          autoInvocable: s.metadata.autoInvocable !== false,
          maxTurns: s.metadata.maxTurns || null,
          path: s.filePath,
          roleOwned: s.filePath.includes(`${path.sep}roles${path.sep}`),
        }));
      });
      res.json(skills);
    } catch (e: any) {
      res.status(400).json({ error: e.message });
    }
  });

  // ==================== 服务管理 ====================

  router.get('/services', (_req, res) => {
    res.json(serviceManager.getAll());
  });

  router.post('/services/:name/start', (req, res) => {
    try {
      res.json(serviceManager.start(req.params.name));
    } catch (e: any) {
      res.status(400).json({ error: e.message });
    }
  });

  router.post('/services/:name/stop', (req, res) => {
    try {
      res.json(serviceManager.stop(req.params.name));
    } catch (e: any) {
      res.status(400).json({ error: e.message });
    }
  });

  router.post('/services/:name/restart', (req, res) => {
    try {
      res.json(serviceManager.restart(req.params.name));
    } catch (e: any) {
      res.status(400).json({ error: e.message });
    }
  });

  router.get('/services/:name/logs', (req, res) => {
    const lines = parseInt(req.query.lines as string) || 100;
    res.json(serviceManager.getLogs(req.params.name, lines));
  });

  // ==================== 配置管理 ====================

  router.get('/config', (_req, res) => {
    try {
      const envPath = path.join(process.cwd(), '.env');
      if (!fs.existsSync(envPath)) return res.json({});
      const content = fs.readFileSync(envPath, 'utf-8');
      const parsed = dotenv.parse(content);

      const masked = { ...parsed };
      for (const key of Object.keys(masked)) {
        if (masked[key] && masked[key].length > 4) {
          if (isSensitiveConfigKey(key)) {
            masked[key] = '****' + masked[key].slice(-4);
          }
        }
      }
      res.json(masked);
    } catch (e: any) {
      if (isSkillInstallValidationError(e)) {
        res.status(400).json({ error: e.message });
        return;
      }
      res.status(500).json({ error: e.message });
    }
  });

  router.put('/config', (req, res) => {
    try {
      const envPath = path.join(process.cwd(), '.env');
      const updates: Record<string, string> = req.body;

      let content = fs.existsSync(envPath) ? fs.readFileSync(envPath, 'utf-8') : '';
      const updatedKeys: string[] = [];

      for (const [key, value] of Object.entries(updates)) {
        if (typeof value !== 'string' || isMaskedConfigValue(value)) continue;
        const regex = new RegExp(`^${escapeRegExp(key)}=.*$`, 'm');
        if (regex.test(content)) {
          content = content.replace(regex, `${key}=${value}`);
        } else {
          content += `\n${key}=${value}`;
        }
        updatedKeys.push(key);
      }

      fs.writeFileSync(envPath, content);
      applyRuntimeEnvUpdates(updates);
      res.json({ ok: true, updated: updatedKeys });
    } catch (e: any) {
      res.status(500).json({ error: e.message });
    }
  });

  // ==================== Skills 管理 ====================

  router.get('/skills-all', async (_req, res) => {
    try {
      const manager = new SkillManager();
      await manager.loadSkills();
      const active = manager.getAllSkills().map(s => toDashboardSkillSummary(s, true));
      const activePlusRestored = mergeDashboardSkills(active, findEnabledSkillsForDashboard());
      const disabled = findDisabledSkillsForDashboard();
      res.json([...activePlusRestored, ...disabled]);
    } catch (e: any) {
      res.status(500).json({ error: e.message });
    }
  });

  router.get('/skills', async (_req, res) => {
    try {
      const manager = new SkillManager();
      await manager.loadSkills();
      res.json(manager.getAllSkills().map(s => ({
        name: s.metadata.name,
        aliases: s.metadata.aliases || [],
        description: s.metadata.description,
        argumentHint: s.metadata.argumentHint || null,
        userInvocable: s.metadata.userInvocable !== false,
        autoInvocable: s.metadata.autoInvocable !== false,
        maxTurns: s.metadata.maxTurns || null,
        path: s.filePath,
        roleOwned: s.filePath.includes(`${path.sep}roles${path.sep}`),
        files: getSkillFiles(s.filePath),
      })));
    } catch (e: any) {
      if (isSkillInstallValidationError(e)) {
        res.status(400).json({ error: e.message });
        return;
      }
      res.status(500).json({ error: e.message });
    }
  });

  router.get('/skills/:name', async (req, res) => {
    try {
      const manager = new SkillManager();
      await manager.loadSkills();
      const skill = manager.getSkill(req.params.name);
      if (!skill) return res.status(404).json({ error: 'Skill not found' });
      res.json({
        name: skill.metadata.name,
        aliases: skill.metadata.aliases || [],
        description: skill.metadata.description,
        content: skill.content,
        path: skill.filePath,
        roleOwned: skill.filePath.includes(`${path.sep}roles${path.sep}`),
        files: getSkillFiles(skill.filePath),
      });
    } catch (e: any) {
      if (isSkillInstallValidationError(e)) {
        res.status(400).json({ error: e.message });
        return;
      }
      res.status(500).json({ error: e.message });
    }
  });

  router.delete('/skills/:name', async (req, res) => {
    try {
      const manager = new SkillManager();
      await manager.loadSkills();
      const skill = manager.getSkill(req.params.name);
      if (!skill) {
        const disabled = findDisabledSkillForDashboard(req.params.name);
        if (disabled) {
          fs.rmSync(path.dirname(disabled), { recursive: true, force: true });
          return res.json({ ok: true });
        }
        return res.status(404).json({ error: 'Skill not found' });
      }
      fs.rmSync(path.dirname(skill.filePath), { recursive: true, force: true });
      res.json({ ok: true });
    } catch (e: any) {
      res.status(500).json({ error: e.message });
    }
  });

  router.post('/skills/:name/disable', async (req, res) => {
    try {
      const manager = new SkillManager();
      await manager.loadSkills();
      const skill = manager.getSkill(req.params.name);
      if (!skill) return res.status(404).json({ error: 'Skill not found' });
      fs.renameSync(skill.filePath, skill.filePath + '.disabled');
      res.json({ ok: true });
    } catch (e: any) {
      res.status(500).json({ error: e.message });
    }
  });

  router.post('/skills/:name/enable', async (req, res) => {
    try {
      const f = findDisabledSkillForDashboard(req.params.name);
      if (!f) return res.status(404).json({ error: 'Disabled skill not found' });
      fs.renameSync(f, f.slice(0, -DISABLED_SKILL_SUFFIX.length));
      res.json({ ok: true });
    } catch (e: any) {
      res.status(500).json({ error: e.message });
    }
  });

  // ==================== Skill Store ====================

  // GET /api/store - 可安装的skills（本地+远程registry合并）
  // ?refresh=1 强制刷新远程缓存
  router.get('/store', async (req, res) => {
    try {
      if (req.query.refresh === '1') {
        remoteRegistryCache = null;
        remoteRegistryCacheTime = 0;
      }
      const local = loadRegistry();
      const remote = await fetchRemoteRegistry();
      const registry = mergeRegistries(local, remote);
      const manager = new SkillManager();
      await manager.loadSkills();
      const installed = new Set(manager.getAllSkills().map(s => s.metadata.name));
      // 也算上disabled的
      const disabled = findDisabledSkillsForDashboard();
      disabled.forEach(s => installed.add(s.name));

      const available = registry.map(entry => ({
        ...entry,
        installed: installed.has(entry.name),
      }));
      res.json(available);
    } catch (e: any) {
      res.status(500).json({ error: e.message });
    }
  });

  // POST /api/store/install - 安装skill
  router.post('/store/install', async (req, res) => {
    try {
      const { name, repo, dir } = req.body;
      const skillsPath = PathResolver.getSkillsPath();
      const installDirName = normalizeInstallDirName(dir, name);
      const targetDir = resolveSkillInstallDir(skillsPath, installDirName);

      if (fs.existsSync(targetDir)) {
        return res.status(400).json({ error: `Skill "${name}" 已存在` });
      }

      if (repo === 'local') {
        return res.json({ ok: true, message: 'Skill already bundled' });
      }

      PathResolver.ensureDir(skillsPath);
      const warnings: string[] = [];

      // 优先用 ZIP 下载（不需要 git），失败时回退 git clone
      const installed = await installFromGitHub(repo, targetDir, warnings);
      if (!installed) {
        return res.status(500).json({ error: 'Skill 安装失败，请检查 URL 是否正确' });
      }

      // 安装依赖
      installPythonDeps(targetDir, warnings);
      installSkillNpmDeps(targetDir, warnings);

      res.json({ ok: true, warnings: warnings.length > 0 ? warnings : undefined });
    } catch (e: any) {
      if (isSkillInstallValidationError(e)) {
        res.status(400).json({ error: e.message });
        return;
      }
      res.status(500).json({ error: e.message });
    }
  });

  // POST /api/store/install-github - 手动输入GitHub地址安装
  router.post('/store/install-github', async (req, res) => {
    try {
      const { url } = req.body;
      if (!url) return res.status(400).json({ error: 'URL is required' });

      const repoInfo = normalizeGitHubRepoUrl(url);
      const repoName = normalizeInstallDirName(repoInfo.repo, repoInfo.repo);

      const skillsPath = PathResolver.getSkillsPath();
      const targetDir = resolveSkillInstallDir(skillsPath, repoName);

      if (fs.existsSync(targetDir)) {
        return res.status(400).json({ error: `目录 "${repoName}" 已存在` });
      }

      PathResolver.ensureDir(skillsPath);
      const warnings: string[] = [];

      const installed = await installFromGitHub(repoInfo.url, targetDir, warnings);
      if (!installed) {
        return res.status(500).json({ error: 'Skill 安装失败，请检查 URL 是否正确' });
      }

      // 安装依赖
      installPythonDeps(targetDir, warnings);
      installSkillNpmDeps(targetDir, warnings);

      res.json({ ok: true, name: repoName, warnings: warnings.length > 0 ? warnings : undefined });
    } catch (e: any) {
      if (isSkillInstallValidationError(e)) {
        res.status(400).json({ error: e.message });
        return;
      }
      res.status(500).json({ error: e.message });
    }
  });

  // ==================== 微信 Token 获取 ====================

  router.get('/weixin/qrcode', async (_req, res) => {
    try {
      const response = await fetch('https://ilinkai.weixin.qq.com/ilink/bot/get_bot_qrcode?bot_type=3');
      const data = await response.json();
      res.json(data);
    } catch (e: any) {
      res.status(500).json({ error: e.message });
    }
  });

  router.get('/weixin/qrcode-status', async (req, res) => {
    try {
      const qrcode = req.query.qrcode as string;
      if (!qrcode) return res.status(400).json({ error: 'qrcode required' });
      const response = await fetch(`https://ilinkai.weixin.qq.com/ilink/bot/get_qrcode_status?qrcode=${qrcode}`);
      const data = await response.json();
      res.json(data);
    } catch (e: any) {
      res.status(500).json({ error: e.message });
    }
  });

  // ==================== 日志和报告 ====================
  // 注释：以下功能需要 report-generator 和 log-uploader 模块，暂时禁用

  /*
  router.post('/logs/upload', async (req, res) => {
    try {
      const { date } = req.body;
      if (!date) return res.status(400).json({ error: 'date required' });

      const serverUrl = process.env.LOG_SERVER_URL;
      const apiKey = process.env.LOG_API_KEY;
      if (!serverUrl || !apiKey) {
        return res.status(500).json({ error: '未配置日志服务器' });
      }

      const uploader = new LogUploader(serverUrl, apiKey);
      await uploader.uploadLogs(path.resolve('logs/sessions'), date);
      res.json({ ok: true });
    } catch (e: any) {
      res.status(500).json({ error: e.message });
    }
  });

  router.get('/reports/daily', (req, res) => {
    try {
      const date = req.query.date as string;
      if (!date) return res.status(400).json({ error: 'date required' });

      const generator = new ReportGenerator();
      const report = generator.generateDailyReport(date);
      res.json(report);
    } catch (e: any) {
      res.status(500).json({ error: e.message });
    }
  });

  router.post('/reports/generate', (req, res) => {
    try {
      const { date, output } = req.body;
      if (!date) return res.status(400).json({ error: 'date required' });

      const generator = new ReportGenerator();
      const report = generator.generateDailyReport(date);

      const outputPath = output || path.resolve(`logs/reports/${date}.json`);
      generator.saveReport(report, outputPath);

      res.json({ ok: true, path: outputPath, report });
    } catch (e: any) {
      res.status(500).json({ error: e.message });
    }
  });
  */

  registerDashboardApiExtensions(router);

  return router;
}

// ==================== Helpers ====================

const REMOTE_REGISTRY_URL = 'https://raw.githubusercontent.com/fightheyyy/XiaoBa-SkillHub/main/registry.json';
let remoteRegistryCache: any[] | null = null;
let remoteRegistryCacheTime = 0;
const CACHE_TTL = 5 * 60 * 1000; // 5 minutes

function loadRegistry(): any[] {
  const registryPath = path.join(process.cwd(), 'skill-registry.json');
  if (!fs.existsSync(registryPath)) return [];
  return JSON.parse(fs.readFileSync(registryPath, 'utf-8'));
}

function fetchRemoteRegistry(): Promise<any[]> {
  return new Promise((resolve) => {
    // Use cache if fresh
    if (remoteRegistryCache && (Date.now() - remoteRegistryCacheTime < CACHE_TTL)) {
      return resolve(remoteRegistryCache);
    }

    const doFetch = (url: string, redirects: number = 0) => {
      if (redirects > 5) return resolve([]);
      const protocol = url.startsWith('https') ? https : http;
      const req = protocol.get(url, { timeout: 8000 }, (res) => {
        if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          return doFetch(res.headers.location, redirects + 1);
        }
        if (res.statusCode !== 200) { return resolve([]); }
        let data = '';
        res.on('data', (chunk: Buffer) => { data += chunk.toString(); });
        res.on('end', () => {
          try {
            const parsed = JSON.parse(data);
            remoteRegistryCache = Array.isArray(parsed) ? parsed : [];
            remoteRegistryCacheTime = Date.now();
            resolve(remoteRegistryCache);
          } catch { resolve([]); }
        });
      });
      req.on('error', () => resolve([]));
      req.on('timeout', () => { req.destroy(); resolve([]); });
    };
    doFetch(REMOTE_REGISTRY_URL);
  });
}

function mergeRegistries(local: any[], remote: any[]): any[] {
  const map = new Map<string, any>();
  for (const entry of local) map.set(entry.name, entry);
  for (const entry of remote) {
    if (!map.has(entry.name)) map.set(entry.name, entry);
  }
  return Array.from(map.values());
}

/**
 * 从 GitHub 下载 ZIP 并解压到 targetDir，不依赖 git
 * 优先 ZIP 下载，失败则回退 git clone
 */
async function installFromGitHub(repoUrl: string, targetDir: string, warnings: string[]): Promise<boolean> {
  let repoInfo: { owner: string; repo: string; url: string };
  try {
    repoInfo = normalizeGitHubRepoUrl(repoUrl);
  } catch (e: any) {
    warnings.push(e.message || String(e));
    return false;
  }

  // 解析 GitHub URL → ZIP 下载地址
  // 支持格式: https://github.com/user/repo, https://github.com/user/repo.git
  const zipUrl = githubUrlToZip(repoInfo.url);

  if (zipUrl) {
    try {
      await downloadAndExtractZip(zipUrl, targetDir);
      return true;
    } catch (e: any) {
      warnings.push(`ZIP 下载失败 (${e.message})，尝试 git clone...`);
    }
  }

  // 回退：git clone
  try {
    execFileSync('git', ['clone', repoInfo.url, targetDir], { timeout: 60000 });
    return true;
  } catch (e: any) {
    warnings.push(`git clone 也失败: ${e.message}`);
    return false;
  }
}

/**
 * 将 GitHub 仓库 URL 转换为 ZIP 下载地址
 */
function githubUrlToZip(url: string): string | null {
  // https://github.com/user/repo(.git) → https://github.com/user/repo/archive/refs/heads/main.zip
  try {
    const repoInfo = normalizeGitHubRepoUrl(url);
    return `https://github.com/${repoInfo.owner}/${repoInfo.repo}/archive/refs/heads/main.zip`;
  } catch {
    return null;
  }
}

/**
 * 下载 ZIP 并解压到目标目录
 * GitHub ZIP 格式: repo-main/ 下面才是文件，需要提升一层
 */
function downloadAndExtractZip(url: string, targetDir: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const tmpZip = path.join(os.tmpdir(), `xiaoba-skill-${Date.now()}.zip`);
    const file = fs.createWriteStream(tmpZip);

    const doRequest = (reqUrl: string, redirectCount: number = 0) => {
      if (redirectCount > 5) {
        fs.unlinkSync(tmpZip);
        return reject(new Error('Too many redirects'));
      }

      const protocol = reqUrl.startsWith('https') ? https : http;
      protocol.get(reqUrl, (response) => {
        // 跟随重定向
        if (response.statusCode && response.statusCode >= 300 && response.statusCode < 400 && response.headers.location) {
          return doRequest(response.headers.location, redirectCount + 1);
        }
        if (response.statusCode !== 200) {
          file.close();
          if (fs.existsSync(tmpZip)) fs.unlinkSync(tmpZip);
          // 如果 main 分支不存在，尝试 master
          if (redirectCount === 0 && url.includes('/main.zip')) {
            const masterUrl = url.replace('/main.zip', '/master.zip');
            return doRequest(masterUrl, redirectCount + 1);
          }
          return reject(new Error(`HTTP ${response.statusCode}`));
        }
        response.pipe(file);
        file.on('finish', () => {
          file.close(() => {
            try {
              extractZip(tmpZip, targetDir);
              resolve();
            } catch (e) {
              reject(e);
            } finally {
              if (fs.existsSync(tmpZip)) fs.unlinkSync(tmpZip);
            }
          });
        });
      }).on('error', (err) => {
        file.close();
        if (fs.existsSync(tmpZip)) fs.unlinkSync(tmpZip);
        reject(err);
      });
    };

    doRequest(url);
  });
}

/**
 * 使用内置工具解压 ZIP：优先 PowerShell（Windows 自带），回退 unzip
 */
function extractZip(zipPath: string, targetDir: string): void {
  const tmpExtract = path.join(os.tmpdir(), `xiaoba-extract-${Date.now()}`);
  fs.mkdirSync(tmpExtract, { recursive: true });

  try {
    if (process.platform === 'win32') {
      // PowerShell Expand-Archive（Windows 自带，无需额外安装）
      execFileSync('powershell', [
        '-NoProfile',
        '-Command',
        'Expand-Archive -Path $args[0] -DestinationPath $args[1] -Force',
        zipPath,
        tmpExtract,
      ], { timeout: 60000 });
    } else {
      execFileSync('unzip', ['-o', zipPath, '-d', tmpExtract], { timeout: 60000 });
    }

    // GitHub ZIP 里有一层 repo-branch/ 目录，提升到 targetDir
    const entries = fs.readdirSync(tmpExtract);
    const innerDir = entries.length === 1
      ? path.join(tmpExtract, entries[0])
      : tmpExtract;

    // 如果 innerDir 是单个目录，把里面的内容移出来
    if (fs.statSync(innerDir).isDirectory() && innerDir !== tmpExtract) {
      fs.renameSync(innerDir, targetDir);
    } else {
      fs.renameSync(tmpExtract, targetDir);
    }
  } finally {
    // 清理临时目录
    if (fs.existsSync(tmpExtract)) {
      fs.rmSync(tmpExtract, { recursive: true, force: true });
    }
  }
}

/**
 * 安装 Python 依赖：pip3 → pip → python -m pip 逐个尝试
 */
function installPythonDeps(skillDir: string, warnings: string[]): void {
  const reqFile = path.join(skillDir, 'requirements.txt');
  if (!fs.existsSync(reqFile)) return;

  if (process.env.XIAOBA_SKILL_INSTALL_DEPS !== 'true') {
    warnings.push('已跳过 Python 依赖自动安装；如需允许，请设置 XIAOBA_SKILL_INSTALL_DEPS=true 后重试或手动安装。');
    return;
  }

  const pipCommands: Array<{ command: string; args: string[] }> = [
    { command: 'pip3', args: ['install', '-r', reqFile] },
    { command: 'pip', args: ['install', '-r', reqFile] },
    { command: 'python', args: ['-m', 'pip', 'install', '-r', reqFile] },
    { command: 'python3', args: ['-m', 'pip', 'install', '-r', reqFile] },
  ];
  for (const cmd of pipCommands) {
    try {
      execFileSync(cmd.command, cmd.args, { cwd: skillDir, timeout: 120000, stdio: 'pipe' });
      return; // 成功就返回
    } catch {
      // 继续尝试下一个
    }
  }
  warnings.push('Python 依赖安装失败：未找到 pip。请手动运行 pip install -r requirements.txt');
}

function getSkillFiles(skillFilePath: string): string[] {
  try {
    const dir = path.dirname(skillFilePath);
    return fs.readdirSync(dir).filter(e => !e.startsWith('.') && e !== '__pycache__');
  } catch { return []; }
}

function getBaseRoleSummary(activeRole?: string | null): any {
  return {
    name: 'base',
    displayName: 'Base',
    description: '默认 XiaoBa 角色，加载基础 prompt 和通用 skills。',
    aliases: ['default', 'none'],
    promptFile: 'system-prompt.md',
    active: !activeRole,
    path: null,
    roleSkillCount: 0,
    roleSkills: [],
  };
}

function getRoleSummary(roleName: string, activeRole?: string | null): any {
  if (['base', 'default', 'none', ''].includes(RoleResolver.normalizeRoleName(roleName))) {
    return getBaseRoleSummary(activeRole);
  }

  const resolvedRoleName = RoleResolver.resolveRoleDirectoryName(roleName) || roleName;
  const config = RoleResolver.getRoleConfig(resolvedRoleName);
  const rolePath = path.join(RoleResolver.getRolesRoot(), resolvedRoleName);
  const roleSkills = listRoleOwnedSkills(rolePath);

  return {
    name: resolvedRoleName,
    displayName: config?.displayName || resolvedRoleName,
    description: config?.description || '',
    aliases: config?.aliases || [],
    promptFile: config?.promptFile || null,
    inheritBaseSkills: config?.inheritBaseSkills !== false,
    excludeBaseSkills: config?.excludeBaseSkills || [],
    active: !!activeRole && RoleResolver.normalizeRoleName(activeRole) === RoleResolver.normalizeRoleName(resolvedRoleName),
    path: fs.existsSync(rolePath) ? rolePath : null,
    roleSkillCount: roleSkills.length,
    roleSkills,
  };
}

function listRoleOwnedSkills(rolePath: string): any[] {
  const skillsPath = path.join(rolePath, 'skills');
  if (!fs.existsSync(skillsPath)) {
    return [];
  }

  const results: any[] = [];
  for (const filePath of findSkillMdFiles(skillsPath)) {
    try {
      const skill = SkillParser.parse(filePath);
      results.push({
        name: skill.metadata.name,
        aliases: skill.metadata.aliases || [],
        description: skill.metadata.description,
        path: filePath,
      });
    } catch {
      // 单个 skill 解析失败不影响角色列表。
    }
  }
  return results.sort((a, b) => a.name.localeCompare(b.name));
}

function findSkillMdFiles(basePath: string): string[] {
  const results: string[] = [];
  if (!fs.existsSync(basePath)) {
    return results;
  }

  for (const entry of fs.readdirSync(basePath, { withFileTypes: true })) {
    const fullPath = path.join(basePath, entry.name);
    if (entry.isDirectory()) {
      results.push(...findSkillMdFiles(fullPath));
      continue;
    }

    if (entry.isFile() && entry.name.toLowerCase() === 'skill.md') {
      results.push(fullPath);
    }
  }

  return results;
}

async function withTemporaryRole<T>(roleName: string, fn: () => Promise<T>): Promise<T> {
  const previous = {
    XIAOBA_ROLE: process.env.XIAOBA_ROLE,
    CURRENT_ROLE: process.env.CURRENT_ROLE,
    CURRENT_ROLE_DISPLAY_NAME: process.env.CURRENT_ROLE_DISPLAY_NAME,
  };

  try {
    if (!roleName || ['base', 'default', 'none'].includes(RoleResolver.normalizeRoleName(roleName))) {
      RoleResolver.clearActiveRole();
    } else {
      RoleResolver.activateRole(roleName);
    }
    return await fn();
  } finally {
    restoreEnvValue('XIAOBA_ROLE', previous.XIAOBA_ROLE);
    restoreEnvValue('CURRENT_ROLE', previous.CURRENT_ROLE);
    restoreEnvValue('CURRENT_ROLE_DISPLAY_NAME', previous.CURRENT_ROLE_DISPLAY_NAME);
  }
}

function restoreEnvValue(key: string, value: string | undefined): void {
  if (value === undefined) {
    delete process.env[key];
  } else {
    process.env[key] = value;
  }
}

interface DashboardSkillSummary {
  name: string;
  aliases: string[];
  description: string;
  argumentHint: string | null;
  userInvocable: boolean;
  autoInvocable: boolean;
  maxTurns: number | null;
  path: string;
  roleOwned: boolean;
  files: string[];
  enabled: boolean;
}

function toDashboardSkillSummary(skill: Skill, enabled: boolean): DashboardSkillSummary {
  return {
    name: skill.metadata.name,
    aliases: skill.metadata.aliases || [],
    description: skill.metadata.description,
    argumentHint: skill.metadata.argumentHint || null,
    userInvocable: skill.metadata.userInvocable !== false,
    autoInvocable: skill.metadata.autoInvocable !== false,
    maxTurns: skill.metadata.maxTurns || null,
    path: skill.filePath,
    roleOwned: skill.filePath.includes(`${path.sep}roles${path.sep}`),
    files: getSkillFiles(skill.filePath),
    enabled,
  };
}

function findDisabledSkillForDashboard(name: string): string | null {
  for (const basePath of getDashboardSkillSearchPaths()) {
    const found = findDisabledSkillByName(basePath, name);
    if (found) return found;
  }
  return null;
}

function findDisabledSkillsForDashboard(): DashboardSkillSummary[] {
  const seen = new Set<string>();
  const results: DashboardSkillSummary[] = [];
  for (const basePath of getDashboardSkillSearchPaths()) {
    for (const skill of findAllDisabledSkills(basePath)) {
      if (seen.has(skill.path)) continue;
      seen.add(skill.path);
      results.push(skill);
    }
  }
  return results;
}

function findEnabledSkillsForDashboard(): DashboardSkillSummary[] {
  const seen = new Set<string>();
  const results: DashboardSkillSummary[] = [];
  for (const basePath of getDashboardSkillSearchPaths()) {
    for (const filePath of findSkillMdFiles(basePath)) {
      const key = path.resolve(filePath);
      if (seen.has(key)) continue;
      seen.add(key);
      try {
        results.push(toDashboardSkillSummary(SkillParser.parse(filePath), true));
      } catch {
        // Dashboard inventory is best-effort; invalid skills are still surfaced by runtime loading errors.
      }
    }
  }
  return results;
}

function mergeDashboardSkills(primary: DashboardSkillSummary[], secondary: DashboardSkillSummary[]): DashboardSkillSummary[] {
  const result: DashboardSkillSummary[] = [];
  const seenPaths = new Set<string>();
  const seenNames = new Set<string>();
  const add = (skill: DashboardSkillSummary) => {
    const resolvedPath = path.resolve(skill.path);
    const name = normalizeSkillLookupName(skill.name);
    if (seenPaths.has(resolvedPath) || seenNames.has(name)) return;
    seenPaths.add(resolvedPath);
    seenNames.add(name);
    result.push(skill);
  };
  primary.forEach(add);
  secondary.forEach(add);
  return result;
}

function getDashboardSkillSearchPaths(): string[] {
  const paths = [PathResolver.getBaseSkillsPath(), PathResolver.getRoleSubPath('skills')]
    .filter((candidate): candidate is string => Boolean(candidate));
  return Array.from(new Set(paths));
}

function findDisabledSkillByName(basePath: string, name: string): string | null {
  if (!fs.existsSync(basePath)) return null;
  const targetName = normalizeSkillLookupName(name);
  for (const entry of fs.readdirSync(basePath, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const fullPath = path.join(basePath, entry.name);
    const disabledFile = path.join(fullPath, 'SKILL.md.disabled');
    if (fs.existsSync(disabledFile)) {
      const skill = parseDisabledSkill(disabledFile, entry.name);
      const aliases = [skill.name, ...skill.aliases, path.basename(path.dirname(disabledFile))];
      if (aliases.some(alias => normalizeSkillLookupName(alias) === targetName)) {
        return disabledFile;
      }
    }
    const found = findDisabledSkillByName(fullPath, name);
    if (found) return found;
  }
  return null;
}

function findAllDisabledSkills(basePath: string): DashboardSkillSummary[] {
  const results: DashboardSkillSummary[] = [];
  if (!fs.existsSync(basePath)) return results;
  for (const entry of fs.readdirSync(basePath, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const fullPath = path.join(basePath, entry.name);
    const disabledFile = path.join(fullPath, 'SKILL.md.disabled');
    if (fs.existsSync(disabledFile)) {
      results.push(parseDisabledSkill(disabledFile, entry.name));
    }
    results.push(...findAllDisabledSkills(fullPath));
  }
  return results;
}

function parseDisabledSkill(disabledFile: string, fallbackName: string): DashboardSkillSummary {
  try {
    return toDashboardSkillSummary(SkillParser.parse(disabledFile), false);
  } catch {
    const content = fs.readFileSync(disabledFile, 'utf-8');
    const { data } = matter(content);
    const name = asNonEmptyString(data.name) || fallbackName;
    return {
      name,
      aliases: Array.isArray(data.aliases) ? data.aliases.filter((alias): alias is string => typeof alias === 'string') : [],
      description: asNonEmptyString(data.description) || '',
      argumentHint: asNonEmptyString(data['argument-hint'] || data.argumentHint),
      userInvocable: data['user-invocable'] !== false && data.invocable !== 'agent',
      autoInvocable: data['auto-invocable'] !== false && data.autoInvocable !== false && data.invocable !== 'user',
      maxTurns: data['max-turns'] ? Number(data['max-turns']) : null,
      path: disabledFile,
      roleOwned: disabledFile.includes(`${path.sep}roles${path.sep}`),
      files: getSkillFiles(disabledFile),
      enabled: false,
    };
  }
}

function asNonEmptyString(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function normalizeSkillLookupName(value: string): string {
  return value.trim().toLowerCase();
}
