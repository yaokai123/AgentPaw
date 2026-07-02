#!/usr/bin/env node

import { runSkillEval } from '../src/skills/skill-eval-runner';

const args = process.argv.slice(2);

main().catch(error => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`skill_eval: status=fail error=${JSON.stringify(message)}`);
  process.exitCode = 1;
});

async function main(): Promise<void> {
  const result = await runSkillEval({
    skillId: valueAfter('--skill'),
    all: args.includes('--all'),
    casesDir: valueAfter('--cases-dir'),
    outDir: valueAfter('--out-dir'),
    runId: valueAfter('--run-id'),
    required: args.includes('--required'),
  });

  if (args.includes('--json')) {
    console.log(JSON.stringify(result, null, 2));
    return;
  }

  const firstScorecard = result.scorecards[0];
  const scorecardPath = firstScorecard?.artifacts.scorecardPath || 'none';
  console.log(
    `skill_eval: status=${result.status} run_id=${result.runId} skills=${result.summary.skills} cases=${result.summary.cases} passed=${result.summary.passedCases} failed=${result.summary.failedCases} score=${result.summary.score}/${result.summary.maxScore} scorecard=${scorecardPath}`,
  );
  for (const scorecard of result.scorecards) {
    console.log(`- ${scorecard.skillId}@${scorecard.version} status=${scorecard.status} score=${scorecard.score}/${scorecard.maxScore} scorecard=${scorecard.artifacts.scorecardPath}`);
  }
}

function valueAfter(flag: string): string | undefined {
  const index = args.indexOf(flag);
  if (index < 0) return undefined;
  return args[index + 1];
}
