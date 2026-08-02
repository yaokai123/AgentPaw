#!/usr/bin/env tsx
import * as fs from 'fs';
import * as path from 'path';
import { createHash } from 'crypto';
import { queryTaskDecisionCandidates } from '../src/utils/task-decision-retrieval';

type EvalCase = {
  id: string;
  title: string;
  query: string;
  snapshot: { issues: any[]; activity: any[] };
  expected: { reference?: string; confirmed?: boolean; candidateCount?: number; forbiddenOutput?: string[] };
};

const root = process.cwd();
const casesPath = valueAfter('--cases') || path.join(root, 'benchmarks', 'task-decision-retrieval', 'cases', 'observation-only.json');
const outRoot = valueAfter('--out') || path.join(root, 'data', 'replay-task-decision-retrieval');
const runId = valueAfter('--run-id') || `task-decision-retrieval-${new Date().toISOString().replace(/[:.]/g, '-')}`;

function main(): void {
  const cases = JSON.parse(fs.readFileSync(path.resolve(casesPath), 'utf8')) as EvalCase[];
  if (!Array.isArray(cases) || cases.length === 0) throw new Error('evaluation requires at least one case');

  const results = cases.map(runCase);
  const passed = results.filter(result => result.status === 'pass').length;
  const scorecard = {
    schemaVersion: 1,
    suite: 'task-decision-retrieval',
    runId,
    mode: 'observation_only',
    status: passed === results.length ? 'pass' : 'fail',
    summary: { cases: results.length, passed, failed: results.length - passed },
    cases: results,
    guarantees: [
      'candidate lookup does not inject AgentSession context',
      'candidate output excludes arbitrary activity metadata',
      'evaluation has no model or external-service dependency',
    ],
  };
  const outDir = path.join(path.resolve(outRoot), runId);
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, 'scorecard.json'), `${JSON.stringify(scorecard, null, 2)}\n`);
  fs.writeFileSync(path.join(outDir, 'report.md'), report(scorecard));
  console.log(`task_decision_retrieval_eval: status=${scorecard.status} run_id=${runId} cases=${results.length} passed=${passed} scorecard=${path.relative(root, path.join(outDir, 'scorecard.json'))}`);
  if (scorecard.status !== 'pass') process.exitCode = 1;
}

function runCase(testCase: EvalCase) {
  const result = queryTaskDecisionCandidates(testCase.snapshot, testCase.query);
  const output = JSON.stringify(result);
  const failures: string[] = [];
  if (result.mode !== 'observation_only') failures.push('mode must remain observation_only');
  if (testCase.expected.reference) {
    const candidate = result.candidates.find(item => item.reference === testCase.expected.reference);
    if (!candidate) failures.push(`missing expected reference ${testCase.expected.reference}`);
    else if (testCase.expected.confirmed !== undefined && candidate.confirmed !== testCase.expected.confirmed) failures.push('candidate confirmation mismatch');
  }
  if (testCase.expected.candidateCount !== undefined && result.candidates.length !== testCase.expected.candidateCount) failures.push(`candidate count ${result.candidates.length} does not equal ${testCase.expected.candidateCount}`);
  for (const forbidden of testCase.expected.forbiddenOutput || []) {
    if (output.includes(forbidden)) failures.push(`forbidden output leaked: ${forbidden}`);
  }
  return {
    id: testCase.id,
    title: testCase.title,
    status: failures.length ? 'fail' : 'pass',
    outputHash: createHash('sha256').update(output).digest('hex').slice(0, 16),
    candidateCount: result.candidates.length,
    failures,
  };
}

function report(scorecard: any): string {
  return [
    '# Task Decision Retrieval Evaluation',
    '',
    `- Run: ${scorecard.runId}`,
    `- Mode: ${scorecard.mode}`,
    `- Status: ${scorecard.status}`,
    `- Cases: ${scorecard.summary.passed}/${scorecard.summary.cases} passed`,
    '',
    '## Cases',
    '',
    ...scorecard.cases.map((item: any) => `- ${item.status.toUpperCase()} ${item.id}: ${item.failures.join('; ') || 'verified'}`),
    '',
  ].join('\n');
}

function valueAfter(flag: string): string | undefined {
  const index = process.argv.indexOf(flag);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

try {
  main();
} catch (error: any) {
  console.error(`task_decision_retrieval_eval: status=fail error=${error?.message || error}`);
  process.exitCode = 1;
}
