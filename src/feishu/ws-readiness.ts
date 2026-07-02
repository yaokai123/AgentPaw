import axios from 'axios';

export interface FeishuGatewayPreflightOptions {
  appId: string;
  appSecret: string;
  domain?: string;
  attempts?: number;
  retryDelayMs?: number;
  request?: typeof axios.post;
  sleep?: (ms: number) => Promise<void>;
}

export interface FeishuGatewayPreflightResult {
  attempts: number;
  gatewayCode: number;
  clientConfigPresent: boolean;
  domain: 'feishu' | 'lark';
}

export class FeishuGatewayError extends Error {
  constructor(
    message: string,
    public readonly code?: number,
    public readonly retryable = false,
  ) {
    super(message);
    this.name = 'FeishuGatewayError';
  }
}

export async function preflightFeishuGateway(
  options: FeishuGatewayPreflightOptions,
): Promise<FeishuGatewayPreflightResult> {
  const attempts = Math.max(1, options.attempts ?? 3);
  const retryDelayMs = Math.max(0, options.retryDelayMs ?? 1_500);
  const request = options.request ?? axios.post;
  const wait = options.sleep ?? sleep;
  const domain = normalizeDomain(options.domain);

  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      const response = await request(
        `${domain}/callback/ws/endpoint`,
        { AppID: options.appId, AppSecret: options.appSecret },
        { headers: { locale: 'zh' }, timeout: 15_000 },
      );
      const payload = response?.data || {};
      const code = Number(payload.code);
      const message = String(payload.msg || payload.message || 'unknown gateway response');
      const clientConfig = payload.data?.ClientConfig;
      const connectUrl = payload.data?.URL;

      if (code !== 0) {
        throw new FeishuGatewayError(
          `Feishu gateway rejected WebSocket configuration: code=${code} message=${message}`,
          code,
          isTransientGatewayFailure(code, message),
        );
      }
      if (!connectUrl || !clientConfig || !Number.isFinite(Number(clientConfig.PingInterval))) {
        throw new FeishuGatewayError(
          'Feishu gateway returned an incomplete WebSocket configuration (missing URL or ClientConfig.PingInterval)',
          code,
          true,
        );
      }

      return {
        attempts: attempt,
        gatewayCode: code,
        clientConfigPresent: true,
        domain: domain.includes('larksuite.com') ? 'lark' : 'feishu',
      };
    } catch (error) {
      const normalized = normalizeGatewayError(error);
      if (!normalized.retryable || attempt === attempts) {
        throw normalized;
      }
      await wait(retryDelayMs * attempt);
    }
  }

  throw new FeishuGatewayError('Feishu gateway preflight exhausted without a result');
}

export function normalizeDomain(domain?: string): string {
  const value = String(domain || '').trim().toLowerCase();
  if (value === 'lark' || value === 'https://open.larksuite.com') {
    return 'https://open.larksuite.com';
  }
  if (!value || value === 'feishu' || value === 'https://open.feishu.cn') {
    return 'https://open.feishu.cn';
  }
  return String(domain).replace(/\/+$/, '');
}

export async function waitForFeishuWebSocketReady(
  wsClient: unknown,
  timeoutMs = 20_000,
  pollIntervalMs = 100,
): Promise<void> {
  const client = wsClient as {
    wsConfig?: {
      getWSInstance?: () => { readyState?: number } | null;
    };
  };
  const getWSInstance = client.wsConfig?.getWSInstance;
  if (typeof getWSInstance !== 'function') {
    throw new Error('Feishu SDK WebSocket readiness is not observable');
  }

  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (getWSInstance.call(client.wsConfig)?.readyState === 1) {
      return;
    }
    await sleep(pollIntervalMs);
  }

  throw new Error(`Feishu WebSocket did not reach OPEN within ${timeoutMs}ms`);
}

function normalizeGatewayError(error: unknown): FeishuGatewayError {
  if (error instanceof FeishuGatewayError) {
    return error;
  }
  if (axios.isAxiosError(error)) {
    const code = Number(error.response?.data?.code);
    const message = String(
      error.response?.data?.msg
      || error.response?.data?.message
      || error.message,
    );
    return new FeishuGatewayError(
      `Feishu gateway request failed${Number.isFinite(code) ? `: code=${code}` : ''} message=${message}`,
      Number.isFinite(code) ? code : undefined,
      !error.response || error.response.status >= 500 || isTransientGatewayFailure(code, message),
    );
  }
  return new FeishuGatewayError(
    `Feishu gateway request failed: ${error instanceof Error ? error.message : String(error)}`,
  );
}

function isTransientGatewayFailure(code: number, message: string): boolean {
  return code === 1000040351 || /system busy|internal error|temporar/i.test(message);
}

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}
