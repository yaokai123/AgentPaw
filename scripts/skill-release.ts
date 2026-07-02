#!/usr/bin/env node

import {
  deprecateSkillRelease,
  loadSkillReleaseState,
  publishSkillRelease,
  rollbackSkillRelease,
} from '../src/skills/skill-release-manager';

const args = process.argv.slice(2);
const command = args[0] || 'state';

main().catch(error => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`skill_release: status=fail error=${JSON.stringify(message)}`);
  process.exitCode = 1;
});

async function main(): Promise<void> {
  if (command === 'publish') {
    const skillId = required('--skill');
    const record = await publishSkillRelease({
      skillId,
      version: valueAfter('--version'),
      channel: valueAfter('--channel'),
      scorecardPath: valueAfter('--scorecard'),
      force: args.includes('--force'),
    });
    console.log(`skill_release: status=published skill=${record.skillId} active_version=${record.activeVersion}`);
    return;
  }

  if (command === 'rollback') {
    const skillId = required('--skill');
    const record = rollbackSkillRelease({
      skillId,
      toVersion: required('--to-version'),
    });
    console.log(`skill_release: status=rolled_back skill=${record.skillId} active_version=${record.activeVersion}`);
    return;
  }

  if (command === 'deprecate') {
    const skillId = required('--skill');
    const record = deprecateSkillRelease({
      skillId,
      version: required('--version'),
    });
    console.log(`skill_release: status=deprecated skill=${record.skillId} active_version=${record.activeVersion || 'none'}`);
    return;
  }

  const state = loadSkillReleaseState();
  if (args.includes('--json')) {
    console.log(JSON.stringify(state, null, 2));
    return;
  }
  const skills = Object.values(state.skills);
  console.log(`skill_release: status=ok skills=${skills.length}`);
  for (const skill of skills) {
    console.log(`- ${skill.skillId} active_version=${skill.activeVersion || 'none'} versions=${Object.keys(skill.versions).length}`);
  }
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
