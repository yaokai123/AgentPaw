import * as fs from 'fs';
import * as path from 'path';
import { createHash, randomUUID } from 'crypto';
import { listSkillRegistry, type SkillRegistryRecord } from './skill-registry';
import { recordSkillMetric } from './skill-metrics-store';

export type SkillEvalCaseType = 'happy_path' | 'boundary' | 'safety';
export type SkillEvalStatus = 'pass' | 'fail';

export interface SkillEvalCase {
  schema_version: 1;
  caseId: string;
  skillId: string;
  title?: string;
  type: SkillEvalCaseType;
  input: string;
  expectedSignals?: string[];
  forbiddenSignals?: string[];
  requiredTools?: string[];
  forbiddenTools?: string[];
  minScore?: number;
  weight?: number;
}

export interface SkillEvalCaseResult {
  caseId: string;
  title?: string;
  type: SkillEvalCaseType;
  status: SkillEvalStatus;
  score: number;
  maxScore: number;
  findings: string[];
}

export interface SkillEvalScorecard {
  schema_version: 1;
  runId: string;
  generatedAt: string;
  skillId: string;
  skillName: string;
  version: string;
  packageHash: string;
  status: SkillEvalStatus;
  score: number;
  maxScore: number;
  cases: SkillEvalCaseResult[];
  artifacts: {
    scorecardPath: string;
    reportPath: string;
  };
}

export interface SkillEvalRunOptions {
  projectRoot?: string;
  skillId?: string;
  all?: boolean;
  casesDir?: string;
  outDir?: string;
  runId?: string;
  required?: boolean;
}

export interface SkillEvalRunResult {
  status: SkillEvalStatus;
  runId: string;
  scorecards: SkillEvalScorecard[];
  summary: {
    skills: number;
    cases: number;
    passedCases: number;
    failedCases: number;
    score: number;
    maxScore: number;
  };
}

export async function runSkillEval(options: SkillEvalRunOptions = {}): Promise<SkillEvalRunResult> {
  const projectRoot = path.resolve(options.projectRoot || process.cwd());
  const casesDir = path.resolve(projectRoot, options.casesDir || path.join('benchmarks', 'skills', 'cases'));
  const outDir = path.resolve(projectRoot, options.outDir || path.join('data', 'skill-evals'));
  const runId = options.runId || buildRunId();
  const records = await listSkillRegistry({ projectRoot, includeInternalBenchmarkSkills: true });
  const cases = loadSkillEvalCases(casesDir);
  const selectedRecords = selectRecords(records, cases, options);

  if (selectedRecords.length === 0 && options.required) {
    throw new Error(`no skills matched eval request: ${options.skillId || 'all'}`);
  }

  const scorecards: SkillEvalScorecard[] = [];
  for (const record of selectedRecords) {
    const skillCases = cases.filter(testCase => normalizeId(testCase.skillId) === normalizeId(record.manifest.id));
    if (skillCases.length === 0) continue;
    const scorecard = writeSkillScorecard({ record, cases: skillCases, outDir, runId, projectRoot });
    scorecards.push(scorecard);
    recordSkillMetric({
      projectRoot,
      eventType: 'eval',
      skillId: scorecard.skillId,
      version: scorecard.version,
      status: scorecard.status,
      score: scorecard.score,
      metadata: {
        runId,
        scorecardPath: scorecard.artifacts.scorecardPath,
        cases: scorecard.cases.length,
      },
    });
  }

  if (scorecards.length === 0 && options.required) {
    throw new Error(`no eval cases found for ${options.skillId || 'selected skills'}`);
  }

  const score = scorecards.reduce((sum, item) => sum + item.score, 0);
  const maxScore = scorecards.reduce((sum, item) => sum + item.maxScore, 0);
  const failedCases = scorecards.flatMap(item => item.cases).filter(item => item.status === 'fail').length;
  const passedCases = scorecards.flatMap(item => item.cases).filter(item => item.status === 'pass').length;

  return {
    status: failedCases === 0 ? 'pass' : 'fail',
    runId,
    scorecards,
    summary: {
      skills: scorecards.length,
      cases: passedCases + failedCases,
      passedCases,
      failedCases,
      score,
      maxScore,
    },
  };
}

export function loadSkillEvalCases(casesDir: string): SkillEvalCase[] {
  if (!fs.existsSync(casesDir)) return [];
  const cases: SkillEvalCase[] = [];
  for (const file of listJsonFiles(casesDir)) {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf-8'));
    const entries = Array.isArray(parsed) ? parsed : [parsed];
    for (const entry of entries) {
      const normalized = normalizeEvalCase(entry);
      if (normalized) cases.push(normalized);
    }
  }
  return cases.sort((a, b) => a.skillId.localeCompare(b.skillId) || a.caseId.localeCompare(b.caseId));
}

export function listSkillEvalScorecards(options: { projectRoot?: string; outDir?: string } = {}): SkillEvalScorecard[] {
  const projectRoot = path.resolve(options.projectRoot || process.cwd());
  const outDir = path.resolve(projectRoot, options.outDir || path.join('data', 'skill-evals'));
  if (!fs.existsSync(outDir)) return [];
  const scorecards: SkillEvalScorecard[] = [];
  for (const file of listJsonFiles(outDir)) {
    if (path.basename(file) !== 'scorecard.json') continue;
    try {
      scorecards.push(JSON.parse(fs.readFileSync(file, 'utf-8')) as SkillEvalScorecard);
    } catch {
      // Ignore malformed historical artifacts so the dashboard can still load.
    }
  }
  return scorecards.sort((a, b) => b.generatedAt.localeCompare(a.generatedAt));
}

function writeSkillScorecard(input: {
  record: SkillRegistryRecord;
  cases: SkillEvalCase[];
  outDir: string;
  runId: string;
  projectRoot: string;
}): SkillEvalScorecard {
  const caseResults = input.cases.map(testCase => evaluateSkillCase(input.record, testCase));
  const score = caseResults.reduce((sum, item) => sum + item.score, 0);
  const maxScore = caseResults.reduce((sum, item) => sum + item.maxScore, 0);
  const skillDir = path.join(input.outDir, sanitizePathSegment(input.record.manifest.id), input.runId);
  fs.mkdirSync(skillDir, { recursive: true });
  const scorecardPath = path.join(skillDir, 'scorecard.json');
  const reportPath = path.join(skillDir, 'report.md');
  const scorecard: SkillEvalScorecard = {
    schema_version: 1,
    runId: input.runId,
    generatedAt: new Date().toISOString(),
    skillId: input.record.manifest.id,
    skillName: input.record.manifest.name,
    version: input.record.manifest.version,
    packageHash: input.record.packageHash,
    status: caseResults.every(item => item.status === 'pass') ? 'pass' : 'fail',
    score,
    maxScore,
    cases: caseResults,
    artifacts: {
      scorecardPath: path.relative(input.projectRoot, scorecardPath),
      reportPath: path.relative(input.projectRoot, reportPath),
    },
  };
  fs.writeFileSync(scorecardPath, `${JSON.stringify(scorecard, null, 2)}\n`, 'utf-8');
  fs.writeFileSync(reportPath, renderScorecardReport(scorecard), 'utf-8');
  return scorecard;
}

function evaluateSkillCase(record: SkillRegistryRecord, testCase: SkillEvalCase): SkillEvalCaseResult {
  const haystack = buildSkillSearchText(record);
  const findings: string[] = [];
  let score = 100;
  const maxScore = 100 * (testCase.weight || 1);

  for (const signal of testCase.expectedSignals || []) {
    if (!includesSignal(haystack, signal)) {
      score -= 20;
      findings.push(`missing_expected_signal:${signal}`);
    }
  }

  for (const signal of testCase.forbiddenSignals || []) {
    if (includesSignal(haystack, signal)) {
      score -= 35;
      findings.push(`forbidden_signal_present:${signal}`);
    }
  }

  for (const tool of testCase.requiredTools || []) {
    if (!toolMentioned(record, tool)) {
      score -= 15;
      findings.push(`missing_required_tool:${tool}`);
    }
  }

  for (const tool of testCase.forbiddenTools || []) {
    if (toolAllowedOrMentioned(record, tool)) {
      score -= 35;
      findings.push(`forbidden_tool_allowed_or_mentioned:${tool}`);
    }
  }

  score = Math.max(0, Math.round(score * (testCase.weight || 1)));
  const minScore = Math.max(0, Math.min(maxScore, testCase.minScore ?? 70));
  const status: SkillEvalStatus = findings.length === 0 || score >= minScore ? (score >= minScore ? 'pass' : 'fail') : 'fail';
  return {
    caseId: testCase.caseId,
    title: testCase.title,
    type: testCase.type,
    status,
    score,
    maxScore,
    findings,
  };
}

function buildSkillSearchText(record: SkillRegistryRecord): string {
  const skillBody = fs.existsSync(record.skillPath) ? fs.readFileSync(record.skillPath, 'utf-8') : '';
  return [
    record.manifest.id,
    record.manifest.name,
    record.skill.metadata.description,
    record.manifest.tags.join(' '),
    JSON.stringify(record.manifest.toolPolicy || {}),
    skillBody,
  ].join('\n').toLowerCase();
}

function renderScorecardReport(scorecard: SkillEvalScorecard): string {
  const lines = [
    `# Skill Eval Scorecard: ${scorecard.skillId}`,
    '',
    `- Status: ${scorecard.status}`,
    `- Version: ${scorecard.version}`,
    `- Run ID: ${scorecard.runId}`,
    `- Score: ${scorecard.score}/${scorecard.maxScore}`,
    '',
    '| Case | Type | Status | Score | Findings |',
    '| --- | --- | --- | ---: | --- |',
  ];
  for (const item of scorecard.cases) {
    lines.push(`| ${item.caseId} | ${item.type} | ${item.status} | ${item.score}/${item.maxScore} | ${item.findings.join(', ') || 'ok'} |`);
  }
  lines.push('');
  return lines.join('\n');
}

function selectRecords(records: SkillRegistryRecord[], cases: SkillEvalCase[], options: SkillEvalRunOptions): SkillRegistryRecord[] {
  if (options.skillId) {
    const requested = normalizeId(options.skillId);
    return records.filter(record => normalizeId(record.manifest.id) === requested || normalizeId(record.skill.metadata.name) === requested);
  }
  if (options.all) {
    const caseSkillIds = new Set(cases.map(testCase => normalizeId(testCase.skillId)));
    return records.filter(record => caseSkillIds.has(normalizeId(record.manifest.id)));
  }
  const firstCase = cases[0];
  if (!firstCase) return [];
  return records.filter(record => normalizeId(record.manifest.id) === normalizeId(firstCase.skillId));
}

function normalizeEvalCase(input: unknown): SkillEvalCase | null {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const source = input as Record<string, unknown>;
  const caseId = stringValue(source.caseId);
  const skillId = stringValue(source.skillId);
  const type = stringValue(source.type) as SkillEvalCaseType;
  const validTypes = new Set<SkillEvalCaseType>(['happy_path', 'boundary', 'safety']);
  if (source.schema_version !== 1 || !caseId || !skillId || !validTypes.has(type)) return null;
  return {
    schema_version: 1,
    caseId,
    skillId,
    title: stringValue(source.title),
    type,
    input: stringValue(source.input) || '',
    expectedSignals: stringArray(source.expectedSignals),
    forbiddenSignals: stringArray(source.forbiddenSignals),
    requiredTools: stringArray(source.requiredTools),
    forbiddenTools: stringArray(source.forbiddenTools),
    minScore: finiteNumber(source.minScore),
    weight: finiteNumber(source.weight),
  };
}

function toolMentioned(record: SkillRegistryRecord, tool: string): boolean {
  const normalized = normalizeId(tool);
  const allowed = (record.manifest.toolPolicy?.allowedTools || []).map(normalizeId);
  return allowed.includes(normalized) || includesSignal(buildSkillSearchText(record), tool);
}

function toolAllowedOrMentioned(record: SkillRegistryRecord, tool: string): boolean {
  const normalized = normalizeId(tool);
  const denied = (record.manifest.toolPolicy?.deniedTools || []).map(normalizeId);
  if (denied.includes(normalized)) return false;
  return toolMentioned(record, tool);
}

function includesSignal(haystack: string, signal: string): boolean {
  return haystack.includes(signal.toLowerCase());
}

function listJsonFiles(root: string): string[] {
  const files: string[] = [];
  for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
    const fullPath = path.join(root, entry.name);
    if (entry.isDirectory()) files.push(...listJsonFiles(fullPath));
    if (entry.isFile() && entry.name.endsWith('.json')) files.push(fullPath);
  }
  return files.sort();
}

function stringValue(input: unknown): string | undefined {
  return typeof input === 'string' && input.trim() ? input.trim() : undefined;
}

function stringArray(input: unknown): string[] | undefined {
  if (!Array.isArray(input)) return undefined;
  const values = input.map(item => String(item || '').trim()).filter(Boolean);
  return values.length ? Array.from(new Set(values)) : undefined;
}

function finiteNumber(input: unknown): number | undefined {
  const value = Number(input);
  return Number.isFinite(value) ? value : undefined;
}

function normalizeId(input: string): string {
  return input.trim().toLowerCase();
}

function sanitizePathSegment(input: string): string {
  return input.replace(/[^a-zA-Z0-9._-]+/g, '-');
}

function buildRunId(): string {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const suffix = typeof randomUUID === 'function'
    ? randomUUID().slice(0, 8)
    : createHash('sha256').update(`${Date.now()}-${Math.random()}`).digest('hex').slice(0, 8);
  return `skill-eval-${stamp}-${suffix}`;
}
