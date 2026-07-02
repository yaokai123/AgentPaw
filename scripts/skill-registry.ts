#!/usr/bin/env node

import * as path from 'path';
import { listSkillRegistry } from '../src/skills/skill-registry';

interface Options {
  command: 'list' | 'audit';
  json: boolean;
  includeInternal: boolean;
  includeRoleSkills: boolean;
}

const options = parseArgs(process.argv.slice(2));

main().catch(error => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`skill_registry: status=fail error=${JSON.stringify(message)}`);
  process.exitCode = 1;
});

async function main(): Promise<void> {
  const records = await listSkillRegistry({
    includeInternalBenchmarkSkills: options.includeInternal,
    includeRoleSkills: options.includeRoleSkills,
  });
  const summary = {
    total: records.length,
    withManifest: records.filter(record => record.manifestPath).length,
    legacy: records.filter(record => record.manifest.status === 'legacy').length,
    issues: records.reduce((sum, record) => sum + record.issues.length, 0),
    byScope: countBy(records.map(record => record.manifest.scope)),
    byStatus: countBy(records.map(record => record.manifest.status)),
    bySource: countBy(records.map(record => record.source)),
  };

  if (options.json) {
    console.log(JSON.stringify({ summary, records: records.map(toJsonRecord) }, null, 2));
    return;
  }

  if (options.command === 'audit') {
    console.log(`skill_registry_audit: status=${summary.issues === 0 ? 'pass' : 'warn'} total=${summary.total} with_manifest=${summary.withManifest} legacy=${summary.legacy} issues=${summary.issues}`);
    for (const record of records.filter(item => item.issues.length > 0)) {
      console.log(`- ${record.manifest.id} ${path.relative(process.cwd(), record.packageDir)} issues=${record.issues.join(',')}`);
    }
    return;
  }

  console.log(`skill_registry: status=ok total=${summary.total} with_manifest=${summary.withManifest} legacy=${summary.legacy} issues=${summary.issues}`);
  for (const record of records) {
    const role = record.roleName ? ` role=${record.roleName}` : '';
    const issues = record.issues.length ? ` issues=${record.issues.join(',')}` : '';
    console.log(`- ${record.manifest.id}@${record.manifest.version} scope=${record.manifest.scope} status=${record.manifest.status} source=${record.source}${role} path=${path.relative(process.cwd(), record.packageDir)}${issues}`);
  }
}

function parseArgs(args: string[]): Options {
  const command = args[0] === 'audit' ? 'audit' : 'list';
  return {
    command,
    json: args.includes('--json'),
    includeInternal: args.includes('--include-internal'),
    includeRoleSkills: !args.includes('--base-only'),
  };
}

function countBy(values: string[]): Record<string, number> {
  return values.reduce((acc, value) => {
    acc[value] = (acc[value] || 0) + 1;
    return acc;
  }, {} as Record<string, number>);
}

function toJsonRecord(record: Awaited<ReturnType<typeof listSkillRegistry>>[number]): Record<string, unknown> {
  return {
    manifest: record.manifest,
    source: record.source,
    roleName: record.roleName,
    packageDir: path.relative(process.cwd(), record.packageDir),
    manifestPath: record.manifestPath ? path.relative(process.cwd(), record.manifestPath) : undefined,
    skillPath: path.relative(process.cwd(), record.skillPath),
    packageHash: record.packageHash,
    userInvocable: record.userInvocable,
    autoInvocable: record.autoInvocable,
    issues: record.issues,
  };
}
