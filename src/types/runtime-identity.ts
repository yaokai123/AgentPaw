export interface RuntimeIdentityContext {
  tenantId?: string;
  workspaceId?: string;
  userId?: string;
  agentId?: string;
  sessionId?: string;
  taskId?: string;
  roleName?: string;
}

export function localRuntimeIdentity(overrides: RuntimeIdentityContext = {}): RuntimeIdentityContext {
  return {
    tenantId: 'local',
    ...overrides,
  };
}

export function normalizeRuntimeIdentity(
  input: RuntimeIdentityContext | undefined,
  fallback: RuntimeIdentityContext = {},
): RuntimeIdentityContext {
  const merged = {
    ...fallback,
    ...input,
  };
  return Object.fromEntries(
    Object.entries(merged)
      .filter(([, value]) => typeof value === 'string' && value.trim())
      .map(([key, value]) => [key, String(value).trim()]),
  ) as RuntimeIdentityContext;
}

export function runtimeIdentityFromSessionKey(
  sessionKey: string,
  overrides: RuntimeIdentityContext = {},
): RuntimeIdentityContext {
  const surface = sessionKey.includes(':') ? sessionKey.split(':', 1)[0] : 'local';
  return normalizeRuntimeIdentity(overrides, {
    tenantId: overrides.tenantId || 'local',
    workspaceId: overrides.workspaceId || surface,
    sessionId: sessionKey,
  });
}

export function runtimeIdentityRecord(identity: RuntimeIdentityContext | undefined): Record<string, string> | undefined {
  const normalized = normalizeRuntimeIdentity(identity);
  return Object.keys(normalized).length > 0 ? normalized as Record<string, string> : undefined;
}

export function findRuntimeIdentityScopeMismatch(
  requested: RuntimeIdentityContext | undefined,
  stored: RuntimeIdentityContext | undefined,
): keyof RuntimeIdentityContext | undefined {
  const requestedIdentity = normalizeRuntimeIdentity(requested);
  const storedIdentity = normalizeRuntimeIdentity(stored);
  for (const field of ['tenantId', 'workspaceId'] as Array<keyof RuntimeIdentityContext>) {
    if (requestedIdentity[field] && storedIdentity[field] && requestedIdentity[field] !== storedIdentity[field]) {
      return field;
    }
  }
  return undefined;
}

export function assertRuntimeIdentityScope(
  requested: RuntimeIdentityContext | undefined,
  stored: RuntimeIdentityContext | undefined,
  resource: string,
): void {
  const mismatch = findRuntimeIdentityScopeMismatch(requested, stored);
  if (mismatch) {
    throw new Error(`CROSS_TENANT_STATE_ACCESS ${resource} ${mismatch} mismatch`);
  }
}
