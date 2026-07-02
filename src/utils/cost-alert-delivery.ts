import * as http from 'http';
import * as https from 'https';
import type { RuntimeIdentityContext } from '../types/runtime-identity';

export interface CostAlertDeliveryInput {
  decision: {
    level: string;
    code: string;
    message: string;
    threshold?: number;
    current?: number;
    projected?: number;
  };
  tenantId?: string;
  provider?: string;
  model?: string;
  turn?: number;
  identity?: RuntimeIdentityContext;
  metadata?: Record<string, unknown>;
}

export interface CostAlertDeliveryResult {
  attempted: boolean;
  ok: boolean;
  statusCode?: number;
  error?: string;
}

export function deliverCostAlertAsync(input: CostAlertDeliveryInput): void {
  const url = resolveWebhookUrl();
  if (!url) return;
  void deliverCostAlert(input, url).catch(() => {
    // Delivery failure must never block the runtime turn.
  });
}

export async function deliverCostAlert(
  input: CostAlertDeliveryInput,
  webhookUrl = resolveWebhookUrl(),
): Promise<CostAlertDeliveryResult> {
  if (!webhookUrl) return { attempted: false, ok: false };
  const timeoutMs = clampNumber(process.env.XIAOBA_COST_ALERT_WEBHOOK_TIMEOUT_MS, 3000, 30000);
  const url = new URL(webhookUrl);
  if (!['http:', 'https:'].includes(url.protocol)) {
    return { attempted: true, ok: false, error: 'unsupported_webhook_protocol' };
  }

  const payload = JSON.stringify({
    type: 'xiaoba.cost_alert',
    timestamp: new Date().toISOString(),
    tenantId: input.tenantId || input.identity?.tenantId || 'local',
    provider: input.provider,
    model: input.model,
    turn: input.turn,
    decision: input.decision,
    identity: redactIdentity(input.identity),
    metadata: input.metadata || {},
  });

  return new Promise(resolve => {
    const client = url.protocol === 'https:' ? https : http;
    const req = client.request(url, {
      method: 'POST',
      timeout: timeoutMs,
      headers: {
        'content-type': 'application/json',
        'content-length': Buffer.byteLength(payload),
        ...authHeaders(),
      },
    }, res => {
      res.resume();
      res.on('end', () => {
        const statusCode = res.statusCode || 0;
        resolve({ attempted: true, ok: statusCode >= 200 && statusCode < 300, statusCode });
      });
    });
    req.on('timeout', () => {
      req.destroy(new Error('webhook_timeout'));
    });
    req.on('error', error => {
      resolve({ attempted: true, ok: false, error: error.message });
    });
    req.write(payload);
    req.end();
  });
}

function resolveWebhookUrl(): string | undefined {
  const raw = String(process.env.XIAOBA_COST_ALERT_WEBHOOK_URL || '').trim();
  return raw || undefined;
}

function authHeaders(): Record<string, string> {
  const token = String(process.env.XIAOBA_COST_ALERT_WEBHOOK_TOKEN || '').trim();
  return token ? { authorization: `Bearer ${token}` } : {};
}

function redactIdentity(identity: RuntimeIdentityContext | undefined): Record<string, string> | undefined {
  if (!identity) return undefined;
  const output: Record<string, string> = {};
  for (const key of ['tenantId', 'workspaceId', 'userId', 'agentId', 'taskId', 'roleName'] as const) {
    const value = identity[key];
    if (typeof value === 'string' && value.trim()) output[key] = value.trim();
  }
  if (identity.sessionId) output.sessionIdHash = hashish(identity.sessionId);
  return output;
}

function hashish(value: string): string {
  let hash = 0;
  for (let i = 0; i < value.length; i++) {
    hash = ((hash << 5) - hash + value.charCodeAt(i)) | 0;
  }
  return Math.abs(hash).toString(16);
}

function clampNumber(value: unknown, fallback: number, max: number): number {
  const parsed = Number(value || 0);
  if (!Number.isFinite(parsed) || parsed <= 0) return fallback;
  return Math.min(parsed, max);
}
