import * as fs from 'fs';
import * as path from 'path';
import { randomUUID } from 'crypto';

export type SkillMetricEventType = 'activation' | 'eval' | 'release' | 'improvement';
export type SkillMetricStatus = 'pass' | 'fail' | 'ok' | 'error' | 'blocked' | 'published' | 'rolled_back' | 'deprecated' | 'drafted';

export interface SkillMetricEvent {
  schema_version: 1;
  eventId: string;
  timestamp: string;
  eventType: SkillMetricEventType;
  skillId: string;
  version?: string;
  tenantId?: string;
  workspaceId?: string;
  userId?: string;
  status: SkillMetricStatus;
  tokens?: number;
  turns?: number;
  cost?: number;
  score?: number;
  metadata?: Record<string, unknown>;
}

export interface SkillMetricQuery {
  projectRoot?: string;
  metricsRoot?: string;
  skillId?: string;
  tenantId?: string;
  eventType?: SkillMetricEventType;
  limit?: number;
}

export interface SkillMetricAggregate {
  total: number;
  bySkill: Record<string, number>;
  byStatus: Record<string, number>;
  byEventType: Record<string, number>;
  tokens: number;
  turns: number;
  cost: number;
  averageScore?: number;
}

export function recordSkillMetric(input: Omit<SkillMetricEvent, 'schema_version' | 'eventId' | 'timestamp'> & {
  projectRoot?: string;
  metricsRoot?: string;
  timestamp?: string;
}): SkillMetricEvent {
  const projectRoot = path.resolve(input.projectRoot || process.cwd());
  const metricsRoot = path.resolve(projectRoot, input.metricsRoot || path.join('data', 'skill-metrics'));
  const timestamp = input.timestamp || new Date().toISOString();
  const event: SkillMetricEvent = {
    schema_version: 1,
    eventId: randomUUID(),
    timestamp,
    eventType: input.eventType,
    skillId: input.skillId,
    version: input.version,
    tenantId: input.tenantId,
    workspaceId: input.workspaceId,
    userId: input.userId,
    status: input.status,
    tokens: input.tokens,
    turns: input.turns,
    cost: input.cost,
    score: input.score,
    metadata: input.metadata,
  };
  const day = timestamp.slice(0, 10);
  const file = path.join(metricsRoot, 'events', `${day}.jsonl`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.appendFileSync(file, `${JSON.stringify(event)}\n`, 'utf-8');
  return event;
}

export function querySkillMetrics(query: SkillMetricQuery = {}): SkillMetricEvent[] {
  const projectRoot = path.resolve(query.projectRoot || process.cwd());
  const metricsRoot = path.resolve(projectRoot, query.metricsRoot || path.join('data', 'skill-metrics'));
  const eventsRoot = path.join(metricsRoot, 'events');
  if (!fs.existsSync(eventsRoot)) return [];
  const events: SkillMetricEvent[] = [];
  for (const file of listJsonlFiles(eventsRoot)) {
    for (const line of fs.readFileSync(file, 'utf-8').split(/\r?\n/)) {
      if (!line.trim()) continue;
      try {
        const event = JSON.parse(line) as SkillMetricEvent;
        if (query.skillId && event.skillId !== query.skillId) continue;
        if (query.tenantId && event.tenantId !== query.tenantId) continue;
        if (query.eventType && event.eventType !== query.eventType) continue;
        events.push(event);
      } catch {
        // Ignore malformed historical lines.
      }
    }
  }
  events.sort((a, b) => b.timestamp.localeCompare(a.timestamp));
  return typeof query.limit === 'number' && query.limit > 0 ? events.slice(0, query.limit) : events;
}

export function aggregateSkillMetrics(events: SkillMetricEvent[]): SkillMetricAggregate {
  const scores = events.map(event => event.score).filter((value): value is number => typeof value === 'number');
  const aggregate: SkillMetricAggregate = {
    total: events.length,
    bySkill: countBy(events.map(event => event.skillId)),
    byStatus: countBy(events.map(event => event.status)),
    byEventType: countBy(events.map(event => event.eventType)),
    tokens: sum(events.map(event => event.tokens)),
    turns: sum(events.map(event => event.turns)),
    cost: sum(events.map(event => event.cost)),
  };
  if (scores.length) aggregate.averageScore = Math.round(sum(scores) / scores.length);
  return aggregate;
}

function listJsonlFiles(root: string): string[] {
  const files: string[] = [];
  for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
    const fullPath = path.join(root, entry.name);
    if (entry.isDirectory()) files.push(...listJsonlFiles(fullPath));
    if (entry.isFile() && entry.name.endsWith('.jsonl')) files.push(fullPath);
  }
  return files.sort();
}

function countBy(values: string[]): Record<string, number> {
  return values.reduce((acc, value) => {
    acc[value] = (acc[value] || 0) + 1;
    return acc;
  }, {} as Record<string, number>);
}

function sum(values: Array<number | undefined>): number {
  return values.reduce<number>((total, value) => total + (typeof value === 'number' && Number.isFinite(value) ? value : 0), 0);
}
