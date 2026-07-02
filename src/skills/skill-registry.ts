import * as fs from 'fs';
import * as path from 'path';
import { createHash } from 'crypto';
import matter from 'gray-matter';
import { ActiveRoleContext } from '../utils/active-role-context';
import { PathResolver } from '../utils/path-resolver';
import { SkillParser } from './skill-parser';
import type { Skill } from '../types/skill';

export type SkillRegistryScope = 'global' | 'tenant' | 'role' | 'local' | 'internal';
export type SkillRegistryVisibility = 'public' | 'tenant' | 'private' | 'internal';
export type SkillRegistryStatus =
  | 'draft'
  | 'evaluating'
  | 'approved'
  | 'published'
  | 'deprecated'
  | 'rejected'
  | 'legacy';

export interface SkillToolPolicy {
  allowedTools?: string[];
  deniedTools?: string[];
}

export interface SkillPackageManifest {
  schema_version: 1;
  id: string;
  name: string;
  version: string;
  scope: SkillRegistryScope;
  tenantId?: string;
  owner: string;
  visibility: SkillRegistryVisibility;
  status: SkillRegistryStatus;
  tags: string[];
  entry: string;
  releaseChannel?: string;
  toolPolicy?: SkillToolPolicy;
  eval?: {
    minimumScore?: number;
    requiredCases?: string[];
    lastScorecard?: string;
  };
}

export interface SkillRegistryRecord {
  manifest: SkillPackageManifest;
  skill: Skill;
  source: 'base' | 'role';
  roleName?: string;
  packageDir: string;
  manifestPath?: string;
  skillPath: string;
  packageHash: string;
  userInvocable: boolean;
  autoInvocable: boolean;
  issues: string[];
}

export interface SkillRegistryListOptions {
  projectRoot?: string;
  includeBaseSkills?: boolean;
  includeRoleSkills?: boolean;
  includeInternalBenchmarkSkills?: boolean;
}

const VALID_SCOPES = new Set<SkillRegistryScope>(['global', 'tenant', 'role', 'local', 'internal']);
const VALID_VISIBILITIES = new Set<SkillRegistryVisibility>(['public', 'tenant', 'private', 'internal']);
const VALID_STATUSES = new Set<SkillRegistryStatus>([
  'draft',
  'evaluating',
  'approved',
  'published',
  'deprecated',
  'rejected',
  'legacy',
]);

const DEFAULT_EXCLUDED_BASE_SKILLS = new Set([
  'OfficeCLI',
  'officecli-docx',
  'officecli-pptx',
  'officecli-xlsx',
  'sub-agent',
  'swebench-corrector',
  'swebench-recovery',
  'swebench-reviewer',
  'swebench-solver',
]);

export async function listSkillRegistry(options: SkillRegistryListOptions = {}): Promise<SkillRegistryRecord[]> {
  const projectRoot = path.resolve(options.projectRoot || ActiveRoleContext.getProjectRoot());
  const records: SkillRegistryRecord[] = [];

  if (options.includeBaseSkills !== false) {
    const baseSkillsRoot = path.join(projectRoot, 'skills');
    records.push(...scanSkillRoot({
      root: baseSkillsRoot,
      projectRoot,
      source: 'base',
      excludedNames: options.includeInternalBenchmarkSkills ? new Set() : DEFAULT_EXCLUDED_BASE_SKILLS,
    }));
  }

  if (options.includeRoleSkills !== false) {
    const rolesRoot = path.join(projectRoot, 'roles');
    if (fs.existsSync(rolesRoot)) {
      for (const entry of fs.readdirSync(rolesRoot, { withFileTypes: true })) {
        if (!entry.isDirectory() || entry.name === 'templates') continue;
        const roleSkillsRoot = path.join(rolesRoot, entry.name, 'skills');
        records.push(...scanSkillRoot({
          root: roleSkillsRoot,
          projectRoot,
          source: 'role',
          roleName: entry.name,
        }));
      }
    }
  }

  return records.sort((a, b) => {
    const sourceOrder = a.source.localeCompare(b.source);
    if (sourceOrder !== 0) return sourceOrder;
    const roleOrder = String(a.roleName || '').localeCompare(String(b.roleName || ''));
    if (roleOrder !== 0) return roleOrder;
    return a.manifest.id.localeCompare(b.manifest.id);
  });
}

export function validateSkillPackageManifest(input: unknown): { ok: boolean; errors: string[]; manifest?: SkillPackageManifest } {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { ok: false, errors: ['manifest must be an object'] };
  }

  const source = input as Record<string, unknown>;
  const errors: string[] = [];
  const id = requiredString(source.id, 'id', errors);
  const name = requiredString(source.name, 'name', errors);
  const version = requiredString(source.version, 'version', errors);
  const scope = enumValue(source.scope, 'scope', VALID_SCOPES, errors);
  const owner = requiredString(source.owner, 'owner', errors);
  const visibility = enumValue(source.visibility, 'visibility', VALID_VISIBILITIES, errors);
  const status = enumValue(source.status, 'status', VALID_STATUSES, errors);
  const entry = requiredString(source.entry, 'entry', errors);
  const tags = normalizeStringArray(source.tags);
  const tenantId = optionalString(source.tenantId);
  const releaseChannel = optionalString(source.releaseChannel);
  const toolPolicy = normalizeToolPolicy(source.toolPolicy);
  const evalConfig = normalizeEvalConfig(source.eval);

  if (source.schema_version !== 1) errors.push('schema_version must be 1');
  if (scope === 'tenant' && !tenantId) errors.push('tenant scope requires tenantId');

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  return {
    ok: true,
    errors: [],
    manifest: {
      schema_version: 1,
      id,
      name,
      version,
      scope,
      tenantId,
      owner,
      visibility,
      status,
      tags,
      entry,
      releaseChannel,
      toolPolicy,
      eval: evalConfig,
    },
  };
}

function scanSkillRoot(input: {
  root: string;
  projectRoot: string;
  source: 'base' | 'role';
  roleName?: string;
  excludedNames?: Set<string>;
}): SkillRegistryRecord[] {
  if (!fs.existsSync(input.root)) return [];
  const records: SkillRegistryRecord[] = [];
  for (const skillPath of findSkillFiles(input.root)) {
    try {
      const skill = SkillParser.parse(skillPath);
      if (isExcluded(skill, skillPath, input.excludedNames || new Set())) continue;
      records.push(buildRegistryRecord({
        skill,
        skillPath,
        projectRoot: input.projectRoot,
        source: input.source,
        roleName: input.roleName,
      }));
    } catch {
      // Keep runtime compatibility: malformed skills are ignored by the registry scan just like SkillManager.
    }
  }
  return records;
}

function buildRegistryRecord(input: {
  skill: Skill;
  skillPath: string;
  projectRoot: string;
  source: 'base' | 'role';
  roleName?: string;
}): SkillRegistryRecord {
  const packageDir = path.dirname(input.skillPath);
  const manifestPath = path.join(packageDir, 'skill.json');
  const issues: string[] = [];
  const fallback = buildFallbackManifest(input.skill, input.skillPath, input.source, input.roleName);
  let manifest = fallback;
  let resolvedManifestPath: string | undefined;

  if (fs.existsSync(manifestPath)) {
    const parsed = validateSkillPackageManifest(JSON.parse(fs.readFileSync(manifestPath, 'utf-8')));
    if (parsed.ok && parsed.manifest) {
      manifest = parsed.manifest;
      resolvedManifestPath = manifestPath;
    } else {
      issues.push(...parsed.errors.map(error => `invalid_skill_json:${error}`));
    }
  } else {
    issues.push('missing_skill_json');
  }

  const entryPath = path.resolve(packageDir, manifest.entry);
  if (!entryPath.startsWith(packageDir) || !fs.existsSync(entryPath)) {
    issues.push('entry_missing_or_outside_package');
  }

  return {
    manifest,
    skill: input.skill,
    source: input.source,
    roleName: input.roleName,
    packageDir,
    manifestPath: resolvedManifestPath,
    skillPath: input.skillPath,
    packageHash: hashPackage(input.skillPath, resolvedManifestPath),
    userInvocable: input.skill.metadata.userInvocable !== false,
    autoInvocable: input.skill.metadata.autoInvocable !== false,
    issues,
  };
}

function buildFallbackManifest(
  skill: Skill,
  skillPath: string,
  source: 'base' | 'role',
  roleName?: string,
): SkillPackageManifest {
  const frontmatter = readSkillFrontmatter(skillPath);
  const scope: SkillRegistryScope = source === 'role' ? 'role' : inferBaseScope(skill.metadata.name);
  return {
    schema_version: 1,
    id: skill.metadata.name,
    name: skill.metadata.name,
    version: optionalString(frontmatter.version) || '0.0.0-legacy',
    scope,
    owner: optionalString(frontmatter.owner) || optionalString(frontmatter.author) || (roleName ? `${roleName}-owners` : 'xiaoba-core'),
    visibility: scope === 'internal' ? 'internal' : source === 'role' ? 'private' : 'public',
    status: 'legacy',
    tags: normalizeStringArray(frontmatter.tags),
    entry: 'SKILL.md',
    releaseChannel: roleName,
  };
}

function readSkillFrontmatter(skillPath: string): Record<string, unknown> {
  try {
    return matter(fs.readFileSync(skillPath, 'utf-8')).data as Record<string, unknown>;
  } catch {
    return {};
  }
}

function inferBaseScope(skillName: string): SkillRegistryScope {
  return DEFAULT_EXCLUDED_BASE_SKILLS.has(skillName) ? 'internal' : 'global';
}

function findSkillFiles(baseDir: string): string[] {
  return PathResolver.findSkillFiles(baseDir);
}

function hashPackage(skillPath: string, manifestPath?: string): string {
  const hash = createHash('sha256');
  hash.update(fs.readFileSync(skillPath));
  if (manifestPath && fs.existsSync(manifestPath)) hash.update(fs.readFileSync(manifestPath));
  return hash.digest('hex');
}

function isExcluded(skill: Skill, skillPath: string, excludedNames: Set<string>): boolean {
  const normalized = normalizeName(skill.metadata.name);
  if (excludedNames.has(skill.metadata.name) || excludedNames.has(normalized)) return true;
  return skillPath
    .split(/[\\/]+/)
    .some(segment => excludedNames.has(segment) || excludedNames.has(normalizeName(segment)));
}

function normalizeName(value: string): string {
  return value.trim().toLowerCase();
}

function requiredString(input: unknown, field: string, errors: string[]): string {
  const value = optionalString(input);
  if (!value) errors.push(`${field} is required`);
  return value || '';
}

function optionalString(input: unknown): string | undefined {
  const value = typeof input === 'string' ? input.trim() : '';
  return value || undefined;
}

function enumValue<T extends string>(
  input: unknown,
  field: string,
  allowed: Set<T>,
  errors: string[],
): T {
  const value = optionalString(input) as T | undefined;
  if (!value || !allowed.has(value)) {
    errors.push(`${field} must be one of ${Array.from(allowed).join(', ')}`);
    return Array.from(allowed)[0];
  }
  return value;
}

function normalizeStringArray(input: unknown): string[] {
  if (!Array.isArray(input)) return [];
  return Array.from(new Set(input.map(item => String(item || '').trim()).filter(Boolean))).sort();
}

function normalizeToolPolicy(input: unknown): SkillToolPolicy | undefined {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return undefined;
  const source = input as Record<string, unknown>;
  const policy: SkillToolPolicy = {
    allowedTools: normalizeStringArray(source.allowedTools),
    deniedTools: normalizeStringArray(source.deniedTools),
  };
  if (!policy.allowedTools?.length) delete policy.allowedTools;
  if (!policy.deniedTools?.length) delete policy.deniedTools;
  return policy.allowedTools || policy.deniedTools ? policy : undefined;
}

function normalizeEvalConfig(input: unknown): SkillPackageManifest['eval'] | undefined {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return undefined;
  const source = input as Record<string, unknown>;
  const minimumScore = Number(source.minimumScore);
  const evalConfig: SkillPackageManifest['eval'] = {
    requiredCases: normalizeStringArray(source.requiredCases),
    lastScorecard: optionalString(source.lastScorecard),
  };
  if (Number.isFinite(minimumScore) && minimumScore >= 0) evalConfig.minimumScore = minimumScore;
  if (!evalConfig.requiredCases?.length) delete evalConfig.requiredCases;
  if (!evalConfig.lastScorecard) delete evalConfig.lastScorecard;
  return Object.keys(evalConfig).length ? evalConfig : undefined;
}
