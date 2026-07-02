#!/usr/bin/env node

import { createSkillImprovementDraft } from '../src/skills/skill-improvement-runner';

const args = process.argv.slice(2);

main().catch(error => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`skill_improve: status=fail error=${JSON.stringify(message)}`);
  process.exitCode = 1;
});

async function main(): Promise<void> {
  const draft = createSkillImprovementDraft({
    scorecardPath: required('--scorecard'),
    outDir: valueAfter('--out-dir'),
    runId: valueAfter('--run-id'),
  });
  if (args.includes('--json')) {
    console.log(JSON.stringify(draft, null, 2));
    return;
  }
  console.log(`skill_improve: status=${draft.status} skill=${draft.skillId} issues=${draft.issues.length} draft=${draft.artifacts.draftPath}`);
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
