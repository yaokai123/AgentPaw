import * as path from 'path';
import { ToolAuditEvidence, ToolExecutionContext } from '../../types/tool';
import { normalizeRuntimeIdentity } from '../../types/runtime-identity';
import { evaluateTenantToolPolicy, ToolPolicyResourceContext } from './tool-policy-store';

const TOOL_DENY_ENV = 'XIAOBA_TOOL_DENY';
const TOOL_ALLOWLIST_ENV = 'XIAOBA_TOOL_ALLOWLIST';

const HIGH_RISK_TOOLS = new Set([
  'execute_shell',
  'write_file',
  'edit_file',
  'send_file',
  'skill',
]);

const MEDIUM_RISK_TOOLS = new Set([
  'read_file',
  'inspect_evidence',
  'grep',
  'glob',
  'spawn_subagent',
]);

export interface ToolAuthorizationDecision {
  allowed: boolean;
  reason?: string;
  errorCode?: string;
  auditEvidence: ToolAuditEvidence;
}

export function authorizeToolExecution(options: {
  toolName: string;
  requestedName?: string;
  args: unknown;
  context: ToolExecutionContext;
  now?: Date;
  env?: NodeJS.ProcessEnv;
}): ToolAuthorizationDecision {
  const env = options.env || process.env;
  const denied = parseToolSet(env[TOOL_DENY_ENV]);
  const allowlist = parseToolSet(env[TOOL_ALLOWLIST_ENV]);
  const normalizedToolName = options.toolName;
  const risk = classifyToolRisk(normalizedToolName);
  const argsPreview = summarizeArgs(options.args);
  const resourceContext = inferResourceContext(normalizedToolName, options.args, options.context);
  const resourceScope = resourceContext.scope;
  const identity = normalizeRuntimeIdentity(options.context);

  let allowed = true;
  let reason: string | undefined;
  let policyId = 'default-allow';

  const persistentPolicy = evaluateTenantToolPolicy({
    toolName: normalizedToolName,
    resourceScope,
    resourceContext,
    identity,
    env,
  });

  if (persistentPolicy?.matched) {
    allowed = persistentPolicy.allowed;
    reason = persistentPolicy.reason;
    policyId = persistentPolicy.policyId;
  } else if (denied.has('*') || denied.has(normalizedToolName)) {
    allowed = false;
    reason = `Tool "${normalizedToolName}" is denied by ${TOOL_DENY_ENV}.`;
    policyId = 'env-denylist';
  } else if (allowlist.size > 0 && !allowlist.has(normalizedToolName)) {
    allowed = false;
    reason = `Tool "${normalizedToolName}" is not included in ${TOOL_ALLOWLIST_ENV}.`;
    policyId = 'env-allowlist';
  }

  return {
    allowed,
    reason,
    errorCode: allowed ? undefined : 'POLICY_DENIED',
    auditEvidence: {
      type: 'tool_authorization',
      decision: allowed ? 'allowed' : 'denied',
      toolName: normalizedToolName,
      requestedName: options.requestedName,
      reason,
      policyId,
      risk,
      resourceScope,
      resourceType: resourceContext.resourceType,
      resourceAction: resourceContext.action,
      resourceSensitivity: resourceContext.sensitivity,
      argsPreview,
      ...identity,
      timestamp: (options.now || new Date()).toISOString(),
    },
  };
}

function parseToolSet(value: string | undefined): Set<string> {
  return new Set(
    String(value || '')
      .split(',')
      .map(part => part.trim())
      .filter(Boolean),
  );
}

function classifyToolRisk(toolName: string): ToolAuditEvidence['risk'] {
  if (HIGH_RISK_TOOLS.has(toolName)) return 'high';
  if (MEDIUM_RISK_TOOLS.has(toolName)) return 'medium';
  return 'low';
}

function summarizeArgs(args: unknown): string | undefined {
  if (!args || typeof args !== 'object') {
    return typeof args === 'undefined' ? undefined : String(args).slice(0, 240);
  }
  const input = args as Record<string, unknown>;
  const summary: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(input)) {
    if (/token|secret|password|key/i.test(key)) {
      summary[key] = '[redacted]';
    } else if (typeof value === 'string') {
      summary[key] = value.length > 160 ? `${value.slice(0, 157)}...` : value;
    } else if (typeof value === 'number' || typeof value === 'boolean') {
      summary[key] = value;
    } else if (value == null) {
      summary[key] = value;
    } else {
      summary[key] = '[object]';
    }
  }
  return JSON.stringify(summary).slice(0, 500);
}

function inferResourceContext(toolName: string, args: unknown, context: ToolExecutionContext): ToolPolicyResourceContext {
  if (!args || typeof args !== 'object') {
    return { action: inferAction(toolName), resourceType: inferResourceType(toolName) };
  }
  const input = args as Record<string, unknown>;
  const rawPath = firstString(input.file_path, input.path, input.log_source, input.ref);
  if (!rawPath) {
    const command = firstString(input.command);
    return {
      scope: command ? `command:${command.slice(0, 160)}` : undefined,
      resourceType: command ? 'command' : inferResourceType(toolName),
      action: inferAction(toolName),
      sensitivity: command && /token|secret|password|credential|prod/i.test(command) ? 'sensitive' : undefined,
    };
  }
  const scope = /^[a-z]+:\/\//i.test(rawPath)
    ? rawPath.slice(0, 240)
    : path.isAbsolute(rawPath)
      ? path.normalize(rawPath)
      : path.normalize(path.join(context.workingDirectory, rawPath));
  const inWorkspace = isPathInWorkspace(scope, context.workingDirectory);
  return {
    scope,
    resourceType: inferResourceType(toolName, rawPath),
    action: inferAction(toolName),
    sensitivity: inferSensitivity(rawPath),
    inWorkspace,
  };
}

function inferAction(toolName: string): string {
  if (/^(read_file|grep|glob|inspect_evidence)$/.test(toolName)) return 'read';
  if (/^(write_file|edit_file)$/.test(toolName)) return 'write';
  if (toolName === 'send_file' || toolName === 'send_text') return 'send';
  if (toolName === 'execute_shell') return 'execute';
  return 'invoke';
}

function inferResourceType(toolName: string, rawPath?: string): string {
  if (toolName === 'execute_shell') return 'command';
  if (toolName === 'inspect_evidence') return 'evidence';
  if (rawPath && /^[a-z]+:\/\//i.test(rawPath)) return 'url';
  if (/^(read_file|write_file|edit_file|send_file|grep|glob)$/.test(toolName)) return 'file';
  return 'tool';
}

function inferSensitivity(rawPath: string): ToolPolicyResourceContext['sensitivity'] {
  if (/(^|[\\/])\.env(?:$|[\\/._-])|secret|credential|private[-_]?key|prod/i.test(rawPath)) return 'secret';
  if (/token|password|apikey|api_key|key/i.test(rawPath)) return 'sensitive';
  return undefined;
}

function isPathInWorkspace(scope: string, workingDirectory: string): boolean | undefined {
  if (/^[a-z]+:\/\//i.test(scope)) {
    return undefined;
  }
  const relative = path.relative(path.resolve(workingDirectory), path.resolve(scope));
  return relative === '' || (!!relative && !relative.startsWith('..') && !path.isAbsolute(relative));
}

function firstString(...values: unknown[]): string | undefined {
  for (const value of values) {
    if (typeof value === 'string' && value.trim()) {
      return value.trim();
    }
  }
  return undefined;
}
