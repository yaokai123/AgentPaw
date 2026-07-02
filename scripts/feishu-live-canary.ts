import 'dotenv/config';
import { createHash, randomUUID } from 'crypto';
import * as fs from 'fs/promises';
import * as path from 'path';
import { FeishuBot } from '../src/feishu';
import { FeishuChannelCanaryEvidence } from '../src/feishu/types';
import {
  FeishuGatewayError,
  preflightFeishuGateway,
} from '../src/feishu/ws-readiness';

const required = process.argv.includes('--required') || enabled(process.env.XIAOBA_FEISHU_CANARY_REQUIRED);
const appId = String(process.env.FEISHU_APP_ID || '').trim();
const appSecret = String(process.env.FEISHU_APP_SECRET || '').trim();
const timeoutMs = boundedInteger(process.env.XIAOBA_FEISHU_CANARY_TIMEOUT_MS, 180_000, 10_000, 600_000);
const readyTimeoutMs = boundedInteger(process.env.XIAOBA_FEISHU_CANARY_READY_TIMEOUT_MS, 20_000, 5_000, 120_000);
const preflightAttempts = boundedInteger(process.env.XIAOBA_FEISHU_CANARY_PREFLIGHT_ATTEMPTS, 3, 1, 10);
const runId = `feishu-${new Date().toISOString().replace(/[:.]/g, '-')}-${randomUUID().slice(0, 8)}`;
const challenge = String(process.env.XIAOBA_FEISHU_CANARY_CHALLENGE || `xiaoba-channel-canary-${randomUUID()}`).trim();
const acknowledgement = `XIAOBA_FEISHU_CANARY_OK ${runId}`;
const reportDir = path.resolve('data', 'canary', 'channels', runId);

async function main(): Promise<void> {
  if (!required) {
    console.log('feishu_live_canary: status=skipped reason=explicit_opt_in_required');
    return;
  }
  if (!appId || !appSecret) {
    await writeBlockedReport('missing FEISHU_APP_ID or FEISHU_APP_SECRET');
    throw new Error('missing FEISHU_APP_ID or FEISHU_APP_SECRET');
  }

  let resolveEvidence!: (value: FeishuChannelCanaryEvidence) => void;
  const evidencePromise = new Promise<FeishuChannelCanaryEvidence>(resolve => {
    resolveEvidence = resolve;
  });
  const createBot = (domain: 'feishu' | 'lark') => new FeishuBot({
    appId,
    appSecret,
    domain,
    botOpenId: process.env.FEISHU_BOT_OPEN_ID,
    botAliases: String(process.env.FEISHU_BOT_ALIASES || '小八,xiaoba')
      .split(',')
      .map(item => item.trim())
      .filter(Boolean),
  }, {
    agentServices: createCanaryAgentServices(),
    channelCanary: {
      challenge,
      acknowledgement,
      onVerified: resolveEvidence,
    },
  });
  const startedAt = new Date().toISOString();
  const checks: Array<{ id: string; ok: boolean; detail?: string }> = [
    { id: 'credentials_configured', ok: true },
  ];
  let bot: FeishuBot | undefined;

  try {
    const preflight = await preflightWithDomainFallback();
    checks.push({
      id: 'gateway_preflight',
      ok: true,
      detail: `gateway_code=${preflight.gatewayCode} attempts=${preflight.attempts} domain=${preflight.domain}`,
    });
    bot = createBot(preflight.domain);
    await bot.start();
    await bot.waitUntilReady(readyTimeoutMs);
    checks.push({ id: 'websocket_ready', ok: true });
    console.log('feishu_live_canary: status=waiting');
    console.log(`send_exact_message=${challenge}`);
    console.log(`timeout_ms=${timeoutMs}`);

    const evidence = await Promise.race([
      evidencePromise,
      sleep(timeoutMs).then(() => {
        throw new Error(`timed out waiting for Feishu challenge after ${timeoutMs}ms`);
      }),
    ]);
    const report = {
      schemaVersion: 1,
      runId,
      status: 'pass',
      startedAt,
      completedAt: new Date().toISOString(),
      config: {
        surface: 'feishu',
        transport: 'websocket',
        providerInference: false,
        timeoutMs,
        challengeSha256: sha256(challenge),
      },
      checks: [
        ...checks,
        { id: 'external_message_received', ok: true },
        { id: 'challenge_matched', ok: true },
        { id: 'acknowledgement_sent', ok: true },
      ],
      evidence,
    };
    const reportPath = await writeReport(report);
    console.log(`feishu_live_canary: status=pass report=${path.relative(process.cwd(), reportPath)}`);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const stage = error instanceof FeishuGatewayError ? 'gateway_preflight' : 'channel_roundtrip';
    checks.push({ id: stage, ok: false, detail: message });
    await writeFailureReport(startedAt, checks);
    throw error;
  } finally {
    await bot?.destroy();
  }
}

async function preflightWithDomainFallback() {
  const configuredDomain = String(process.env.FEISHU_DOMAIN || '').trim();
  try {
    return await preflightFeishuGateway({
      appId,
      appSecret,
      domain: configuredDomain || 'feishu',
      attempts: preflightAttempts,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (configuredDomain || !/Incorrect domain name/i.test(message)) {
      throw error;
    }
    console.warn('feishu_live_canary: Feishu domain rejected credentials; retrying official Lark domain');
    return preflightFeishuGateway({
      appId,
      appSecret,
      domain: 'lark',
      attempts: preflightAttempts,
    });
  }
}

function createCanaryAgentServices(): any {
  return {
    aiService: {
      chat: async () => {
        throw new Error('provider inference is disabled in Feishu channel canary');
      },
      chatStream: async () => {
        throw new Error('provider inference is disabled in Feishu channel canary');
      },
    },
    toolManager: {
      getToolCount: () => 0,
      getTools: () => [],
    },
    skillManager: {
      loadSkills: async () => undefined,
      getAllSkills: () => [],
      getUserInvocableSkills: () => [],
      getSkill: () => undefined,
      findAutoInvocableSkillByText: () => undefined,
    },
  };
}

async function writeBlockedReport(reason: string): Promise<void> {
  await writeReport({
    schemaVersion: 1,
    runId,
    status: 'blocked',
    completedAt: new Date().toISOString(),
    config: {
      surface: 'feishu',
      transport: 'websocket',
      providerInference: false,
      timeoutMs,
      challengeSha256: sha256(challenge),
    },
    checks: [
      { id: 'credentials_configured', ok: false, detail: reason },
    ],
  });
}

async function writeFailureReport(
  startedAt: string,
  checks: Array<{ id: string; ok: boolean; detail?: string }>,
): Promise<void> {
  await writeReport({
    schemaVersion: 1,
    runId,
    status: 'fail',
    startedAt,
    completedAt: new Date().toISOString(),
    config: {
      surface: 'feishu',
      transport: 'websocket',
      providerInference: false,
      timeoutMs,
      challengeSha256: sha256(challenge),
    },
    checks,
  });
}

async function writeReport(report: Record<string, unknown>): Promise<string> {
  await fs.mkdir(reportDir, { recursive: true });
  const reportPath = path.join(reportDir, 'report.json');
  await fs.writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`, 'utf-8');
  return reportPath;
}

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

function enabled(value: string | undefined): boolean {
  return ['1', 'true', 'yes', 'on'].includes(String(value || '').trim().toLowerCase());
}

function boundedInteger(
  value: string | undefined,
  fallback: number,
  minimum: number,
  maximum: number,
): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(maximum, Math.max(minimum, Math.floor(parsed)));
}

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

main().catch(error => {
  console.error(`feishu_live_canary: status=fail error=${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
