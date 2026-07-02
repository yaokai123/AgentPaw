import * as fs from 'fs';
import * as path from 'path';
import { listSkillRegistry } from './skill-registry';
import { recordSkillMetric } from './skill-metrics-store';

export type SkillReleaseStatus = 'published' | 'deprecated' | 'rolled_back';

export interface SkillReleaseVersion {
  version: string;
  status: SkillReleaseStatus;
  channel: string;
  scorecardPath?: string;
  publishedAt?: string;
  deprecatedAt?: string;
  rolledBackAt?: string;
}

export interface SkillReleaseRecord {
  skillId: string;
  activeVersion?: string;
  versions: Record<string, SkillReleaseVersion>;
  events: Array<{
    timestamp: string;
    action: 'publish' | 'rollback' | 'deprecate';
    version: string;
    fromVersion?: string;
    channel?: string;
  }>;
}

export interface SkillReleaseState {
  schema_version: 1;
  updatedAt: string;
  skills: Record<string, SkillReleaseRecord>;
}

export interface SkillReleaseOptions {
  projectRoot?: string;
  statePath?: string;
}

export interface PublishSkillReleaseOptions extends SkillReleaseOptions {
  skillId: string;
  version?: string;
  channel?: string;
  scorecardPath?: string;
  force?: boolean;
}

export interface RollbackSkillReleaseOptions extends SkillReleaseOptions {
  skillId: string;
  toVersion: string;
}

export interface DeprecateSkillReleaseOptions extends SkillReleaseOptions {
  skillId: string;
  version: string;
}

export async function publishSkillRelease(options: PublishSkillReleaseOptions): Promise<SkillReleaseRecord> {
  const projectRoot = path.resolve(options.projectRoot || process.cwd());
  const records = await listSkillRegistry({ projectRoot, includeInternalBenchmarkSkills: true });
  const record = records.find(item => item.manifest.id === options.skillId || item.skill.metadata.name === options.skillId);
  if (!record) throw new Error(`skill not found: ${options.skillId}`);
  const version = options.version || record.manifest.version;
  if (!options.force) validateScorecard(projectRoot, options.skillId, version, options.scorecardPath);

  const state = loadSkillReleaseState({ projectRoot, statePath: options.statePath });
  const skill = ensureReleaseRecord(state, record.manifest.id);
  skill.activeVersion = version;
  skill.versions[version] = {
    version,
    status: 'published',
    channel: options.channel || 'stable',
    scorecardPath: options.scorecardPath,
    publishedAt: new Date().toISOString(),
  };
  skill.events.push({
    timestamp: new Date().toISOString(),
    action: 'publish',
    version,
    channel: options.channel || 'stable',
  });
  saveSkillReleaseState(state, { projectRoot, statePath: options.statePath });
  recordSkillMetric({
    projectRoot,
    eventType: 'release',
    skillId: record.manifest.id,
    version,
    status: 'published',
    metadata: {
      channel: options.channel || 'stable',
      scorecardPath: options.scorecardPath,
    },
  });
  return skill;
}

export function rollbackSkillRelease(options: RollbackSkillReleaseOptions): SkillReleaseRecord {
  const projectRoot = path.resolve(options.projectRoot || process.cwd());
  const state = loadSkillReleaseState({ projectRoot, statePath: options.statePath });
  const skill = state.skills[options.skillId];
  if (!skill) throw new Error(`release record not found: ${options.skillId}`);
  const target = skill.versions[options.toVersion];
  if (!target) throw new Error(`release version not found: ${options.skillId}@${options.toVersion}`);
  const fromVersion = skill.activeVersion;
  skill.activeVersion = options.toVersion;
  target.status = 'published';
  target.rolledBackAt = new Date().toISOString();
  skill.events.push({
    timestamp: new Date().toISOString(),
    action: 'rollback',
    version: options.toVersion,
    fromVersion,
    channel: target.channel,
  });
  saveSkillReleaseState(state, { projectRoot, statePath: options.statePath });
  recordSkillMetric({
    projectRoot,
    eventType: 'release',
    skillId: options.skillId,
    version: options.toVersion,
    status: 'rolled_back',
    metadata: { fromVersion },
  });
  return skill;
}

export function deprecateSkillRelease(options: DeprecateSkillReleaseOptions): SkillReleaseRecord {
  const projectRoot = path.resolve(options.projectRoot || process.cwd());
  const state = loadSkillReleaseState({ projectRoot, statePath: options.statePath });
  const skill = state.skills[options.skillId];
  if (!skill) throw new Error(`release record not found: ${options.skillId}`);
  const version = skill.versions[options.version];
  if (!version) throw new Error(`release version not found: ${options.skillId}@${options.version}`);
  version.status = 'deprecated';
  version.deprecatedAt = new Date().toISOString();
  if (skill.activeVersion === options.version) skill.activeVersion = undefined;
  skill.events.push({
    timestamp: new Date().toISOString(),
    action: 'deprecate',
    version: options.version,
    channel: version.channel,
  });
  saveSkillReleaseState(state, { projectRoot, statePath: options.statePath });
  recordSkillMetric({
    projectRoot,
    eventType: 'release',
    skillId: options.skillId,
    version: options.version,
    status: 'deprecated',
  });
  return skill;
}

export function loadSkillReleaseState(options: SkillReleaseOptions = {}): SkillReleaseState {
  const statePath = resolveStatePath(options);
  if (!fs.existsSync(statePath)) {
    return {
      schema_version: 1,
      updatedAt: new Date().toISOString(),
      skills: {},
    };
  }
  return JSON.parse(fs.readFileSync(statePath, 'utf-8')) as SkillReleaseState;
}

export function saveSkillReleaseState(state: SkillReleaseState, options: SkillReleaseOptions = {}): void {
  state.updatedAt = new Date().toISOString();
  const statePath = resolveStatePath(options);
  fs.mkdirSync(path.dirname(statePath), { recursive: true });
  fs.writeFileSync(statePath, `${JSON.stringify(state, null, 2)}\n`, 'utf-8');
}

function ensureReleaseRecord(state: SkillReleaseState, skillId: string): SkillReleaseRecord {
  if (!state.skills[skillId]) {
    state.skills[skillId] = {
      skillId,
      versions: {},
      events: [],
    };
  }
  return state.skills[skillId];
}

function validateScorecard(projectRoot: string, skillId: string, version: string, scorecardPath?: string): void {
  if (!scorecardPath) throw new Error('scorecardPath is required unless --force is used');
  const resolved = path.resolve(projectRoot, scorecardPath);
  if (!resolved.startsWith(projectRoot) || !fs.existsSync(resolved)) {
    throw new Error(`scorecard not found inside project: ${scorecardPath}`);
  }
  const scorecard = JSON.parse(fs.readFileSync(resolved, 'utf-8')) as Record<string, unknown>;
  if (scorecard.skillId !== skillId) throw new Error(`scorecard skill mismatch: expected ${skillId}`);
  if (scorecard.version !== version) throw new Error(`scorecard version mismatch: expected ${version}`);
  if (scorecard.status !== 'pass') throw new Error('scorecard status must be pass');
}

function resolveStatePath(options: SkillReleaseOptions): string {
  const projectRoot = path.resolve(options.projectRoot || process.cwd());
  return path.resolve(projectRoot, options.statePath || path.join('data', 'skill-factory', 'releases.json'));
}
