#!/usr/bin/env node

import { aggregateSkillMetrics, querySkillMetrics, recordSkillMetric } from '../src/skills/skill-metrics-store';

const args = process.argv.slice(2);
const command = args[0] || 'report';

main().catch(error => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`skill_metrics: status=fail error=${JSON.stringify(message)}`);
  process.exitCode = 1;
});

async function main(): Promise<void> {
  if (command === 'record') {
    const event = recordSkillMetric({
      eventType: (valueAfter('--event-type') as any) || 'activation',
      skillId: required('--skill'),
      version: valueAfter('--version'),
      tenantId: valueAfter('--tenant'),
      status: (valueAfter('--status') as any) || 'ok',
      tokens: numberAfter('--tokens'),
      turns: numberAfter('--turns'),
      cost: numberAfter('--cost'),
      score: numberAfter('--score'),
    });
    console.log(`skill_metrics: status=recorded event_id=${event.eventId} skill=${event.skillId}`);
    return;
  }

  const events = querySkillMetrics({
    skillId: valueAfter('--skill'),
    tenantId: valueAfter('--tenant'),
    eventType: valueAfter('--event-type') as any,
    limit: numberAfter('--limit'),
  });
  const aggregate = aggregateSkillMetrics(events);
  if (args.includes('--json')) {
    console.log(JSON.stringify({ aggregate, events }, null, 2));
    return;
  }
  console.log(`skill_metrics: status=ok total=${aggregate.total} tokens=${aggregate.tokens} turns=${aggregate.turns} cost=${aggregate.cost} average_score=${aggregate.averageScore ?? 'n/a'}`);
}

function required(flag: string): string {
  const value = valueAfter(flag);
  if (!value) throw new Error(`${flag} is required`);
  return value;
}

function valueAfter(flag: string): string | undefined {
  const index = args.indexOf(flag);
  if (index < 0) return undefined;
  return args[index + 1];
}

function numberAfter(flag: string): number | undefined {
  const value = valueAfter(flag);
  if (!value) return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}
