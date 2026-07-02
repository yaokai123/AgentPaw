import * as os from 'os';
import { RuntimeIdentityContext, normalizeRuntimeIdentity, runtimeIdentityFromSessionKey } from '../types/runtime-identity';

export interface SurfaceRuntimeIdentityOptions {
  surface: string;
  sessionKey: string;
  userId?: string;
  workspaceId?: string;
  agentId?: string;
  taskId?: string;
  roleName?: string;
  source?: string;
}

export function createSurfaceRuntimeIdentity(options: SurfaceRuntimeIdentityOptions): RuntimeIdentityContext {
  const tenantId = firstNonEmpty(
    process.env.XIAOBA_TENANT_ID,
    process.env.XIAOBA_ENTERPRISE_TENANT_ID,
    'local',
  );
  const workspaceId = firstNonEmpty(
    options.workspaceId,
    process.env.XIAOBA_WORKSPACE_ID,
    options.surface,
  );
  const userId = firstNonEmpty(
    options.userId,
    process.env.XIAOBA_USER_ID,
    options.surface === 'cli' ? safeOsUser() : undefined,
  );
  const agentId = firstNonEmpty(
    options.agentId,
    process.env.XIAOBA_AGENT_ID,
    options.roleName,
    `xiaoba-${options.surface}`,
  );

  return runtimeIdentityFromSessionKey(options.sessionKey, normalizeRuntimeIdentity({
    tenantId,
    workspaceId,
    userId,
    agentId,
    sessionId: options.sessionKey,
    taskId: options.taskId,
    roleName: options.roleName,
  }));
}

function firstNonEmpty(...values: Array<string | undefined>): string | undefined {
  for (const value of values) {
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return undefined;
}

function safeOsUser(): string | undefined {
  try {
    return os.userInfo().username;
  } catch {
    return undefined;
  }
}
