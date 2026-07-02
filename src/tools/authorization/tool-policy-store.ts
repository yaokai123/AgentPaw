import * as fs from 'fs';
import * as path from 'path';
import { RuntimeIdentityContext, normalizeRuntimeIdentity } from '../../types/runtime-identity';

export interface ToolPolicyRuleSet {
  allow?: string[];
  deny?: string[];
  default?: 'allow' | 'deny';
}

export interface ToolPolicyResourceRule {
  id?: string;
  effect: 'allow' | 'deny';
  tools?: string[];
  actions?: string[];
  resourceTypes?: string[];
  sensitivities?: Array<'public' | 'internal' | 'sensitive' | 'secret'>;
  resourcePattern?: string;
  resourceIncludes?: string;
  requireWorkspace?: boolean;
  denyOutsideWorkspace?: boolean;
}

export interface ToolPolicyRole extends ToolPolicyRuleSet {
  description?: string;
  inherits?: string[];
  resources?: ToolPolicyResourceRule[];
}

export interface ToolPolicyUser extends ToolPolicyRuleSet {
  displayName?: string;
  status?: 'active' | 'disabled';
  roles?: string[];
  resources?: ToolPolicyResourceRule[];
}

export interface ToolPolicyResourceContext {
  scope?: string;
  resourceType?: string;
  action?: string;
  sensitivity?: 'public' | 'internal' | 'sensitive' | 'secret';
  inWorkspace?: boolean;
}

export interface TenantToolPolicy extends ToolPolicyRuleSet {
  users?: Record<string, ToolPolicyUser>;
  roles?: Record<string, ToolPolicyRole>;
  resources?: ToolPolicyResourceRule[];
}

export interface ToolPolicyDocument {
  schema_version: 1;
  global?: ToolPolicyRuleSet & { resources?: ToolPolicyResourceRule[] };
  tenants?: Record<string, TenantToolPolicy>;
}

export interface TenantToolPolicyDecision {
  matched: boolean;
  allowed: boolean;
  reason?: string;
  policyId: string;
}

export interface TenantToolPolicyInput {
  toolName: string;
  resourceScope?: string;
  resourceContext?: ToolPolicyResourceContext;
  identity: RuntimeIdentityContext;
  env?: NodeJS.ProcessEnv;
}

const DEFAULT_POLICY_PATH = path.join('data', 'policies', 'tool-rbac.json');
const SAFE_POLICY_ID_PATTERN = /^[a-zA-Z0-9_.:@-]{1,160}$/;

export function evaluateTenantToolPolicy(input: TenantToolPolicyInput): TenantToolPolicyDecision | undefined {
  const document = readToolPolicyDocument(input.env);
  if (!document) return undefined;

  const identity = normalizeRuntimeIdentity(input.identity);
  const tenantPolicy = identity.tenantId ? document.tenants?.[identity.tenantId] : undefined;
  const tenantUser = identity.userId ? tenantPolicy?.users?.[identity.userId] : undefined;
  if (tenantUser?.status === 'disabled') {
    return {
      matched: true,
      allowed: false,
      policyId: `tenant-rbac:user:${identity.userId}:disabled`,
      reason: `User "${identity.userId}" is disabled by persistent tenant policy.`,
    };
  }
  const assignedRoleNames = Array.from(new Set([
    ...(tenantUser?.roles || []),
    ...(identity.roleName ? [identity.roleName] : []),
  ]));
  const assignedRoles = assignedRoleNames
    .flatMap(roleName => expandRoleScopes(tenantPolicy, roleName))
    .filter(Boolean) as Array<{ id: string; rules: ToolPolicyRole }>;
  const scopes: Array<{ id: string; rules?: ToolPolicyRuleSet }> = [
    { id: 'global', rules: document.global },
    { id: `tenant:${identity.tenantId || 'unknown'}`, rules: tenantPolicy },
    ...assignedRoles.map(({ id, rules }) => ({ id: `role:${id}`, rules })),
    { id: `user:${identity.userId || 'unknown'}`, rules: tenantUser },
  ];
  const resourceRules = [
    ...(document.global?.resources || []).map(rule => ({ owner: 'global', rule })),
    ...(tenantPolicy?.resources || []).map(rule => ({ owner: `tenant:${identity.tenantId || 'unknown'}`, rule })),
    ...assignedRoles.flatMap(({ id, rules }) => (rules.resources || []).map(rule => ({ owner: `role:${id}`, rule }))),
    ...(tenantUser?.resources || []).map(rule => ({ owner: `user:${identity.userId || 'unknown'}`, rule })),
  ];

  for (const { id, rules } of scopes) {
    if (matchesToolList(input.toolName, rules?.deny)) {
      return {
        matched: true,
        allowed: false,
        policyId: `tenant-rbac:${id}:deny`,
        reason: `Tool "${input.toolName}" is denied by persistent policy ${id}.`,
      };
    }
  }

  for (const { owner, rule } of resourceRules) {
    if (!resourceRuleMatches(rule, input.toolName, {
      ...input.resourceContext,
      scope: input.resourceContext?.scope || input.resourceScope,
    })) continue;
    return {
      matched: true,
      allowed: rule.effect === 'allow',
      policyId: `tenant-abac:${owner}:${rule.id || rule.effect}`,
      reason: rule.effect === 'allow'
        ? undefined
        : `Tool "${input.toolName}" is denied by persistent resource policy ${rule.id || owner}.`,
    };
  }

  const allowScopes = scopes.filter(({ rules }) => Array.isArray(rules?.allow) && rules!.allow!.length > 0);
  if (allowScopes.length > 0) {
    const allowedBy = allowScopes.find(({ rules }) => matchesToolList(input.toolName, rules?.allow));
    if (!allowedBy) {
      return {
        matched: true,
        allowed: false,
        policyId: 'tenant-rbac:allowlist',
        reason: `Tool "${input.toolName}" is not included in the persistent allowlist.`,
      };
    }
    return {
      matched: true,
      allowed: true,
      policyId: `tenant-rbac:${allowedBy.id}:allow`,
    };
  }

  const defaultDeny = scopes.find(({ rules }) => rules?.default === 'deny');
  if (defaultDeny) {
    return {
      matched: true,
      allowed: false,
      policyId: `tenant-rbac:${defaultDeny.id}:default-deny`,
      reason: `Tool "${input.toolName}" is denied by persistent default-deny policy ${defaultDeny.id}.`,
    };
  }

  return undefined;
}

export function resolveToolPolicyPath(env: NodeJS.ProcessEnv = process.env): string {
  return path.resolve(env.XIAOBA_TOOL_POLICY_PATH || DEFAULT_POLICY_PATH);
}

export function loadToolPolicyDocument(env: NodeJS.ProcessEnv = process.env): { path: string; document: ToolPolicyDocument; exists: boolean } {
  const policyPath = resolveToolPolicyPath(env);
  if (!fs.existsSync(policyPath)) {
    return {
      path: policyPath,
      document: { schema_version: 1, global: {}, tenants: {} },
      exists: false,
    };
  }
  const document = readToolPolicyDocument(env);
  if (!document) {
    throw new Error(`Invalid tool policy document: ${policyPath}`);
  }
  return { path: policyPath, document, exists: true };
}

export function saveToolPolicyDocument(
  document: ToolPolicyDocument,
  env: NodeJS.ProcessEnv = process.env,
): { path: string; document: ToolPolicyDocument } {
  const normalized = validateToolPolicyDocument(document);
  const policyPath = resolveToolPolicyPath(env);
  fs.mkdirSync(path.dirname(policyPath), { recursive: true });
  const tempPath = `${policyPath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tempPath, `${JSON.stringify(normalized, null, 2)}\n`, 'utf-8');
  fs.renameSync(tempPath, policyPath);
  return { path: policyPath, document: normalized };
}

export function upsertTenantToolPolicy(
  tenantId: string,
  policy: TenantToolPolicy,
  env: NodeJS.ProcessEnv = process.env,
): { path: string; document: ToolPolicyDocument; tenant: TenantToolPolicy } {
  const safeTenantId = normalizePolicyId(tenantId, 'tenant id');
  const current = loadToolPolicyDocument(env).document;
  const tenant = validateTenantPolicy(policy);
  const document = validateToolPolicyDocument({
    ...current,
    tenants: {
      ...(current.tenants || {}),
      [safeTenantId]: tenant,
    },
  });
  const saved = saveToolPolicyDocument(document, env);
  return { ...saved, tenant };
}

export function deleteTenantToolPolicy(
  tenantId: string,
  env: NodeJS.ProcessEnv = process.env,
): { path: string; document: ToolPolicyDocument; deleted: boolean } {
  const safeTenantId = normalizePolicyId(tenantId, 'tenant id');
  const current = loadToolPolicyDocument(env).document;
  const tenants = { ...(current.tenants || {}) };
  const deleted = Object.prototype.hasOwnProperty.call(tenants, safeTenantId);
  delete tenants[safeTenantId];
  const saved = saveToolPolicyDocument({ ...current, tenants }, env);
  return { ...saved, deleted };
}

export function upsertTenantToolRole(
  tenantId: string,
  roleId: string,
  role: ToolPolicyRole,
  env: NodeJS.ProcessEnv = process.env,
): { path: string; document: ToolPolicyDocument; role: ToolPolicyRole } {
  const safeTenantId = normalizePolicyId(tenantId, 'tenant id');
  const safeRoleId = normalizePolicyId(roleId, 'role id');
  const current = loadToolPolicyDocument(env).document;
  const tenant = validateTenantPolicy(current.tenants?.[safeTenantId] || {});
  const savedRole = validateRolePolicy(role);
  const saved = upsertTenantToolPolicy(safeTenantId, {
    ...tenant,
    roles: {
      ...(tenant.roles || {}),
      [safeRoleId]: savedRole,
    },
  }, env);
  return { path: saved.path, document: saved.document, role: savedRole };
}

export function deleteTenantToolRole(
  tenantId: string,
  roleId: string,
  env: NodeJS.ProcessEnv = process.env,
): { path: string; document: ToolPolicyDocument; deleted: boolean } {
  const safeTenantId = normalizePolicyId(tenantId, 'tenant id');
  const safeRoleId = normalizePolicyId(roleId, 'role id');
  const current = loadToolPolicyDocument(env).document;
  const tenant = validateTenantPolicy(current.tenants?.[safeTenantId] || {});
  const roles = { ...(tenant.roles || {}) };
  const deleted = Object.prototype.hasOwnProperty.call(roles, safeRoleId);
  delete roles[safeRoleId];
  const saved = upsertTenantToolPolicy(safeTenantId, { ...tenant, roles }, env);
  return { path: saved.path, document: saved.document, deleted };
}

export function upsertTenantToolUser(
  tenantId: string,
  userId: string,
  user: ToolPolicyUser,
  env: NodeJS.ProcessEnv = process.env,
): { path: string; document: ToolPolicyDocument; user: ToolPolicyUser } {
  const safeTenantId = normalizePolicyId(tenantId, 'tenant id');
  const safeUserId = normalizePolicyId(userId, 'user id');
  const current = loadToolPolicyDocument(env).document;
  const tenant = validateTenantPolicy(current.tenants?.[safeTenantId] || {});
  const savedUser = validateUserPolicy(user);
  const saved = upsertTenantToolPolicy(safeTenantId, {
    ...tenant,
    users: {
      ...(tenant.users || {}),
      [safeUserId]: savedUser,
    },
  }, env);
  return { path: saved.path, document: saved.document, user: savedUser };
}

export function deleteTenantToolUser(
  tenantId: string,
  userId: string,
  env: NodeJS.ProcessEnv = process.env,
): { path: string; document: ToolPolicyDocument; deleted: boolean } {
  const safeTenantId = normalizePolicyId(tenantId, 'tenant id');
  const safeUserId = normalizePolicyId(userId, 'user id');
  const current = loadToolPolicyDocument(env).document;
  const tenant = validateTenantPolicy(current.tenants?.[safeTenantId] || {});
  const users = { ...(tenant.users || {}) };
  const deleted = Object.prototype.hasOwnProperty.call(users, safeUserId);
  delete users[safeUserId];
  const saved = upsertTenantToolPolicy(safeTenantId, { ...tenant, users }, env);
  return { path: saved.path, document: saved.document, deleted };
}

export function validateToolPolicyDocument(input: unknown): ToolPolicyDocument {
  if (!input || typeof input !== 'object') {
    throw new Error('Tool policy document must be an object.');
  }
  const raw = input as ToolPolicyDocument;
  if (raw.schema_version !== 1) {
    throw new Error('Tool policy schema_version must be 1.');
  }
  const document: ToolPolicyDocument = {
    schema_version: 1,
    global: raw.global ? validateRuleSetWithResources(raw.global) : {},
    tenants: {},
  };
  for (const [tenantId, policy] of Object.entries(raw.tenants || {})) {
    document.tenants![normalizePolicyId(tenantId, 'tenant id')] = validateTenantPolicy(policy);
  }
  return document;
}

export function validateTenantPolicy(input: unknown): TenantToolPolicy {
  const base = validateRuleSetWithResources(input) as TenantToolPolicy;
  const raw = input && typeof input === 'object' ? input as TenantToolPolicy : {};
  const users: Record<string, ToolPolicyUser> = {};
  for (const [userId, rules] of Object.entries(raw.users || {})) {
    users[normalizePolicyId(userId, 'user id')] = validateUserPolicy(rules);
  }
  const roles: Record<string, ToolPolicyRole> = {};
  for (const [roleName, rules] of Object.entries(raw.roles || {})) {
    roles[normalizePolicyId(roleName, 'role name')] = validateRolePolicy(rules);
  }
  if (Object.keys(users).length > 0) base.users = users;
  if (Object.keys(roles).length > 0) base.roles = roles;
  return base;
}

function expandRoleScopes(
  tenantPolicy: TenantToolPolicy | undefined,
  roleName: string,
  seen = new Set<string>(),
): Array<{ id: string; rules: ToolPolicyRole }> {
  if (!tenantPolicy || seen.has(roleName)) return [];
  const role = tenantPolicy.roles?.[roleName];
  if (!role) return [];
  seen.add(roleName);
  return [
    ...((role.inherits || []).flatMap(parent => expandRoleScopes(tenantPolicy, parent, seen))),
    { id: roleName, rules: role },
  ];
}

function readToolPolicyDocument(env: NodeJS.ProcessEnv = process.env): ToolPolicyDocument | undefined {
  const policyPath = resolveToolPolicyPath(env);
  if (!fs.existsSync(policyPath)) return undefined;
  try {
    const parsed = JSON.parse(fs.readFileSync(policyPath, 'utf-8'));
    return validateToolPolicyDocument(parsed);
  } catch {
    return undefined;
  }
}

function validateRuleSetWithResources(input: unknown): ToolPolicyRuleSet & { resources?: ToolPolicyResourceRule[] } {
  const raw = input && typeof input === 'object' ? input as ToolPolicyRuleSet & { resources?: ToolPolicyResourceRule[] } : {};
  const rules = validateRuleSet(raw) as ToolPolicyRuleSet & { resources?: ToolPolicyResourceRule[] };
  const resources = Array.isArray(raw.resources)
    ? raw.resources.map(validateResourceRule)
    : [];
  if (resources.length > 0) rules.resources = resources;
  return rules;
}

function validateRolePolicy(input: unknown): ToolPolicyRole {
  const base = validateRuleSetWithResources(input) as ToolPolicyRole;
  const raw = input && typeof input === 'object' ? input as ToolPolicyRole : {};
  if (typeof raw.description === 'string' && raw.description.trim()) {
    base.description = raw.description.trim().slice(0, 240);
  }
  const inherits = normalizeIdList(raw.inherits, 'role inheritance');
  if (inherits.length > 0) base.inherits = inherits;
  return base;
}

function validateUserPolicy(input: unknown): ToolPolicyUser {
  const base = validateRuleSetWithResources(input) as ToolPolicyUser;
  const raw = input && typeof input === 'object' ? input as ToolPolicyUser : {};
  if (typeof raw.displayName === 'string' && raw.displayName.trim()) {
    base.displayName = raw.displayName.trim().slice(0, 120);
  }
  if (raw.status === 'active' || raw.status === 'disabled') {
    base.status = raw.status;
  }
  const roles = normalizeIdList(raw.roles, 'user role');
  if (roles.length > 0) base.roles = roles;
  return base;
}

function validateRuleSet(input: unknown): ToolPolicyRuleSet {
  const raw = input && typeof input === 'object' ? input as ToolPolicyRuleSet : {};
  const output: ToolPolicyRuleSet = {};
  const allow = normalizeToolList(raw.allow, 'allow');
  const deny = normalizeToolList(raw.deny, 'deny');
  if (allow.length > 0) output.allow = allow;
  if (deny.length > 0) output.deny = deny;
  if (raw.default === 'allow' || raw.default === 'deny') output.default = raw.default;
  return output;
}

function validateResourceRule(input: unknown): ToolPolicyResourceRule {
  if (!input || typeof input !== 'object') {
    throw new Error('Resource policy rule must be an object.');
  }
  const raw = input as ToolPolicyResourceRule;
  if (raw.effect !== 'allow' && raw.effect !== 'deny') {
    throw new Error('Resource policy effect must be allow or deny.');
  }
  const rule: ToolPolicyResourceRule = {
    effect: raw.effect,
    tools: normalizeToolList(raw.tools || ['*'], 'resource tools'),
  };
  if (raw.id !== undefined) rule.id = normalizePolicyId(raw.id, 'resource rule id');
  const actions = normalizeIdList(raw.actions, 'resource action');
  if (actions.length > 0) rule.actions = actions;
  const resourceTypes = normalizeIdList(raw.resourceTypes, 'resource type');
  if (resourceTypes.length > 0) rule.resourceTypes = resourceTypes;
  const sensitivities = normalizeSensitivityList(raw.sensitivities);
  if (sensitivities.length > 0) rule.sensitivities = sensitivities;
  if (typeof raw.requireWorkspace === 'boolean') rule.requireWorkspace = raw.requireWorkspace;
  if (typeof raw.denyOutsideWorkspace === 'boolean') rule.denyOutsideWorkspace = raw.denyOutsideWorkspace;
  if (typeof raw.resourceIncludes === 'string' && raw.resourceIncludes.trim()) {
    rule.resourceIncludes = raw.resourceIncludes.trim().slice(0, 260);
  }
  if (typeof raw.resourcePattern === 'string' && raw.resourcePattern.trim()) {
    const pattern = raw.resourcePattern.trim();
    new RegExp(pattern);
    rule.resourcePattern = pattern.slice(0, 260);
  }
  if (
    !rule.resourceIncludes
    && !rule.resourcePattern
    && !rule.requireWorkspace
    && !rule.denyOutsideWorkspace
    && !rule.actions?.length
    && !rule.resourceTypes?.length
    && !rule.sensitivities?.length
  ) {
    throw new Error('Resource policy requires a resource matcher, action, resource type, sensitivity, or workspace boundary.');
  }
  return rule;
}

function normalizeToolList(value: unknown, field: string): string[] {
  if (!Array.isArray(value)) return [];
  return Array.from(new Set(value.map(item => {
    if (typeof item !== 'string' || !item.trim()) {
      throw new Error(`Invalid ${field} tool name.`);
    }
    const tool = item.trim();
    if (tool !== '*' && !SAFE_POLICY_ID_PATTERN.test(tool)) {
      throw new Error(`Invalid ${field} tool name: ${tool}`);
    }
    return tool;
  })));
}

function normalizePolicyId(value: unknown, label: string): string {
  if (typeof value !== 'string' || !value.trim()) {
    throw new Error(`Invalid ${label}.`);
  }
  const normalized = value.trim();
  if (!SAFE_POLICY_ID_PATTERN.test(normalized)) {
    throw new Error(`Invalid ${label}: ${normalized}`);
  }
  return normalized;
}

function normalizeIdList(value: unknown, label: string): string[] {
  if (!Array.isArray(value)) return [];
  return Array.from(new Set(value.map(item => normalizePolicyId(item, label))));
}

function normalizeSensitivityList(value: unknown): Array<'public' | 'internal' | 'sensitive' | 'secret'> {
  if (!Array.isArray(value)) return [];
  const allowed = new Set(['public', 'internal', 'sensitive', 'secret']);
  return Array.from(new Set(value.map(item => {
    const text = String(item || '').trim();
    if (!allowed.has(text)) throw new Error(`Invalid resource sensitivity: ${text}`);
    return text as 'public' | 'internal' | 'sensitive' | 'secret';
  })));
}

function matchesToolList(toolName: string, patterns: string[] | undefined): boolean {
  return (patterns || []).some(pattern => pattern === '*' || pattern === toolName);
}

function resourceRuleMatches(rule: ToolPolicyResourceRule, toolName: string, context: ToolPolicyResourceContext): boolean {
  if (!matchesToolList(toolName, rule.tools || ['*'])) return false;
  if (rule.actions?.length && !matchesToolList(context.action || '', rule.actions)) return false;
  if (rule.resourceTypes?.length && !matchesToolList(context.resourceType || '', rule.resourceTypes)) return false;
  if (rule.sensitivities?.length && !context.sensitivity) return false;
  if (rule.sensitivities?.length && !rule.sensitivities.includes(context.sensitivity!)) return false;
  if (rule.requireWorkspace && context.inWorkspace !== true) return false;
  if (rule.denyOutsideWorkspace && context.inWorkspace !== false) return false;
  if (!rule.resourcePattern && !rule.resourceIncludes) return true;
  if (!context.scope) return false;
  if (rule.resourceIncludes && context.scope.includes(rule.resourceIncludes)) return true;
  if (!rule.resourcePattern) return false;
  try {
    return new RegExp(rule.resourcePattern).test(context.scope);
  } catch {
    return context.scope.includes(rule.resourcePattern);
  }
}
