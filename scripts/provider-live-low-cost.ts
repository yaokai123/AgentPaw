#!/usr/bin/env tsx
import 'dotenv/config';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { OpenAIProvider } from '../src/providers/openai-provider';
import { AnthropicProvider } from '../src/providers/anthropic-provider';

const root = process.cwd();
const startedAt = new Date().toISOString();
const runId = valueAfter('--run-id') || `provider-live-low-cost-${startedAt.replace(/[:.]/g, '-')}`;
const outDir = path.resolve(valueAfter('--out') || path.join(root, 'data', 'provider-live-low-cost', runId));
const liveRequested = process.argv.includes('--live');

async function main(): Promise<void> {
  fs.mkdirSync(outDir, { recursive: true });
  const configured = {
    openai: Boolean(process.env.OPENAI_API_KEY),
    anthropic: Boolean(process.env.ANTHROPIC_API_KEY),
  };
  if (!liveRequested || !configured.openai || !configured.anthropic) {
    write({
      schemaVersion: 1,
      suite: 'provider-live-low-cost',
      runId,
      status: 'blocked',
      startedAt,
      completedAt: new Date().toISOString(),
      configured,
      liveRequested,
      costGuard: { calls: 2, maximumOutputTokensPerCall: 32 },
      blockers: [
        ...(!liveRequested ? ['Explicit --live flag is required.'] : []),
        ...(!configured.openai ? ['OPENAI_API_KEY is missing.'] : []),
        ...(!configured.anthropic ? ['ANTHROPIC_API_KEY is missing.'] : []),
      ],
      cases: [],
    });
    return;
  }

  const cases = [];
  cases.push(await runCase('openai_compatible', new OpenAIProvider({
    apiKey: process.env.OPENAI_API_KEY,
    apiUrl: process.env.OPENAI_API_URL || 'https://api.openai.com/v1',
    model: process.env.OPENAI_MODEL || 'gpt-4o-mini',
    maxTokens: 32,
    temperature: 0,
  })));
  cases.push(await runCase('anthropic', new AnthropicProvider({
    apiKey: process.env.ANTHROPIC_API_KEY,
    apiUrl: process.env.ANTHROPIC_API_URL || 'https://api.anthropic.com',
    model: process.env.ANTHROPIC_MODEL || 'claude-3-5-haiku-latest',
    maxTokens: 32,
    temperature: 0,
  })));
  write({
    schemaVersion: 1,
    suite: 'provider-live-low-cost',
    runId,
    status: cases.every(item => item.status === 'pass') ? 'pass' : 'fail',
    startedAt,
    completedAt: new Date().toISOString(),
    configured,
    liveRequested,
    productionTraffic: true,
    costGuard: { calls: 2, maximumOutputTokensPerCall: 32 },
    cases,
  });
}

async function runCase(provider: string, client: { chat: Function }) {
  const started = Date.now();
  try {
    const response = await client.chat([
      { role: 'system', content: 'Return exactly LIVE_PROVIDER_OK.' },
      { role: 'user', content: 'Connectivity check.' },
    ]);
    const text = String(response.content || '').trim();
    return {
      provider,
      status: text.includes('LIVE_PROVIDER_OK') ? 'pass' : 'fail',
      latencyMs: Date.now() - started,
      usage: response.usage || null,
      responseMatched: text.includes('LIVE_PROVIDER_OK'),
    };
  } catch (error: any) {
    return {
      provider,
      status: 'fail',
      latencyMs: Date.now() - started,
      error: String(error?.message || error).slice(0, 500),
    };
  }
}

function write(scorecard: any): void {
  fs.writeFileSync(path.join(outDir, 'scorecard.json'), `${JSON.stringify(scorecard, null, 2)}\n`, 'utf8');
  fs.writeFileSync(path.join(outDir, 'report.md'), [
    '# Provider Live Low-Cost Check',
    '',
    `- Run: ${scorecard.runId}`,
    `- Status: ${scorecard.status}`,
    `- Live requested: ${scorecard.liveRequested}`,
    `- Calls allowed: ${scorecard.costGuard.calls}`,
    `- Maximum output tokens per call: ${scorecard.costGuard.maximumOutputTokensPerCall}`,
    '',
    ...(scorecard.blockers || []).map((item: string) => `- Blocker: ${item}`),
    ...(scorecard.cases || []).map((item: any) => `- ${String(item.status).toUpperCase()} ${item.provider}: latency=${item.latencyMs}ms usage=${JSON.stringify(item.usage || null)}`),
    '',
  ].join('\n'), 'utf8');
  console.log(`provider_live_low_cost: status=${scorecard.status} run_id=${runId} scorecard=${path.relative(root, path.join(outDir, 'scorecard.json'))}`);
  if (scorecard.status === 'fail') process.exitCode = 1;
}

function valueAfter(flag: string): string | undefined {
  const index = process.argv.indexOf(flag);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

main().catch(error => {
  console.error(`provider_live_low_cost: status=fail error=${error?.stack || error}`);
  process.exitCode = 1;
});
