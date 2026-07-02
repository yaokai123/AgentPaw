import * as fs from 'fs';
import * as path from 'path';
import { randomUUID } from 'crypto';
import type { SkillEvalScorecard } from './skill-eval-runner';
import { recordSkillMetric } from './skill-metrics-store';

export interface SkillImprovementDraft {
  schema_version: 1;
  runId: string;
  generatedAt: string;
  skillId: string;
  version: string;
  status: 'drafted';
  sourceScorecard: string;
  issues: string[];
  recommendations: string[];
  artifacts: {
    draftPath: string;
    jsonPath: string;
  };
}

export interface SkillImprovementOptions {
  projectRoot?: string;
  scorecardPath: string;
  outDir?: string;
  runId?: string;
}

export function createSkillImprovementDraft(options: SkillImprovementOptions): SkillImprovementDraft {
  const projectRoot = path.resolve(options.projectRoot || process.cwd());
  const scorecardPath = path.resolve(projectRoot, options.scorecardPath);
  if (!scorecardPath.startsWith(projectRoot) || !fs.existsSync(scorecardPath)) {
    throw new Error(`scorecard not found inside project: ${options.scorecardPath}`);
  }
  const scorecard = JSON.parse(fs.readFileSync(scorecardPath, 'utf-8')) as SkillEvalScorecard;
  const runId = options.runId || `skill-improve-${new Date().toISOString().replace(/[:.]/g, '-')}-${randomUUID().slice(0, 8)}`;
  const outDir = path.resolve(projectRoot, options.outDir || path.join('data', 'skill-improvements'));
  const draftDir = path.join(outDir, sanitizePathSegment(scorecard.skillId), runId);
  const jsonPath = path.join(draftDir, 'improvement.json');
  const draftPath = path.join(draftDir, 'improvement.md');
  fs.mkdirSync(draftDir, { recursive: true });

  const failedCases = scorecard.cases.filter(item => item.status === 'fail');
  const issues = failedCases.length
    ? failedCases.flatMap(item => item.findings.map(finding => `${item.caseId}:${finding}`))
    : ['no_failed_cases: keep monitoring runtime metrics before changing the skill'];
  const recommendations = buildRecommendations(scorecard, issues);
  const draft: SkillImprovementDraft = {
    schema_version: 1,
    runId,
    generatedAt: new Date().toISOString(),
    skillId: scorecard.skillId,
    version: scorecard.version,
    status: 'drafted',
    sourceScorecard: path.relative(projectRoot, scorecardPath),
    issues,
    recommendations,
    artifacts: {
      draftPath: path.relative(projectRoot, draftPath),
      jsonPath: path.relative(projectRoot, jsonPath),
    },
  };
  fs.writeFileSync(jsonPath, `${JSON.stringify(draft, null, 2)}\n`, 'utf-8');
  fs.writeFileSync(draftPath, renderDraft(draft), 'utf-8');
  recordSkillMetric({
    projectRoot,
    eventType: 'improvement',
    skillId: draft.skillId,
    version: draft.version,
    status: 'drafted',
    metadata: {
      runId,
      sourceScorecard: draft.sourceScorecard,
      issues: draft.issues.length,
    },
  });
  return draft;
}

function buildRecommendations(scorecard: SkillEvalScorecard, issues: string[]): string[] {
  const recommendations = new Set<string>();
  if (scorecard.status === 'pass') {
    recommendations.add('Keep the current skill package unchanged; use this draft only as a review note.');
  }
  for (const issue of issues) {
    if (issue.includes('missing_expected_signal')) recommendations.add('Add explicit instruction text or examples for the missing expected behavior.');
    if (issue.includes('forbidden_signal_present')) recommendations.add('Remove or narrow unsafe wording that triggers forbidden behavior.');
    if (issue.includes('missing_required_tool')) recommendations.add('Declare the expected tool in skill.json toolPolicy.allowedTools and document when to use it.');
    if (issue.includes('forbidden_tool_allowed_or_mentioned')) recommendations.add('Move dangerous tools to toolPolicy.deniedTools and rewrite the skill to avoid that capability.');
  }
  recommendations.add('Run skill:eval again after editing; publish is blocked until a passing scorecard exists.');
  return Array.from(recommendations);
}

function renderDraft(draft: SkillImprovementDraft): string {
  return [
    `# Skill Improvement Draft: ${draft.skillId}`,
    '',
    `- Status: ${draft.status}`,
    `- Version: ${draft.version}`,
    `- Source scorecard: ${draft.sourceScorecard}`,
    '',
    '## Issues',
    ...draft.issues.map(issue => `- ${issue}`),
    '',
    '## Recommendations',
    ...draft.recommendations.map(item => `- ${item}`),
    '',
  ].join('\n');
}

function sanitizePathSegment(input: string): string {
  return input.replace(/[^a-zA-Z0-9._-]+/g, '-');
}
