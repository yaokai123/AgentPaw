import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { listSkillRegistry, validateSkillPackageManifest } from '../src/skills/skill-registry';

describe('SkillRegistry', () => {
  test('normalizes valid skill.json manifests and reports legacy fallback records', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'xiaoba-skill-registry-'));
    writeSkill(root, 'skills/contract-review', {
      frontmatter: [
        'name: contract-review',
        'description: Review contracts for payment and liability risks',
        'user-invocable: true',
      ],
      manifest: {
        schema_version: 1,
        id: 'contract-review',
        name: 'Contract Review',
        version: '1.0.0',
        scope: 'tenant',
        tenantId: 'tenant-a',
        owner: 'legal-team',
        visibility: 'tenant',
        status: 'draft',
        tags: ['legal', 'review'],
        entry: 'SKILL.md',
        toolPolicy: {
          allowedTools: ['read_file', 'grep'],
          deniedTools: ['execute_shell'],
        },
      },
    });
    writeSkill(root, 'skills/legacy-helper', {
      frontmatter: [
        'name: legacy-helper',
        'description: Legacy helper skill',
        'version: 0.1.0',
      ],
    });

    const records = await listSkillRegistry({
      projectRoot: root,
      includeRoleSkills: false,
    });

    assert.equal(records.length, 2);
    const contract = records.find(record => record.manifest.id === 'contract-review');
    assert.ok(contract);
    assert.equal(contract.manifest.status, 'draft');
    assert.equal(contract.manifest.scope, 'tenant');
    assert.equal(contract.manifest.tenantId, 'tenant-a');
    assert.equal(contract.manifest.toolPolicy?.deniedTools?.[0], 'execute_shell');
    assert.deepEqual(contract.issues, []);

    const legacy = records.find(record => record.manifest.id === 'legacy-helper');
    assert.ok(legacy);
    assert.equal(legacy.manifest.status, 'legacy');
    assert.equal(legacy.manifest.version, '0.1.0');
    assert.deepEqual(legacy.issues, ['missing_skill_json']);
  });

  test('falls back safely when skill.json is invalid and discovers role skills', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'xiaoba-skill-registry-'));
    writeSkill(root, 'skills/broken-manifest', {
      frontmatter: [
        'name: broken-manifest',
        'description: Broken manifest skill',
      ],
      rawManifest: JSON.stringify({ schema_version: 1, id: 'broken-manifest' }),
    });
    fs.mkdirSync(path.join(root, 'roles', 'engineer-cat'), { recursive: true });
    fs.writeFileSync(path.join(root, 'roles', 'engineer-cat', 'role.json'), JSON.stringify({
      name: 'engineer-cat',
      displayName: 'EngineerCat',
    }), 'utf-8');
    writeSkill(root, 'roles/engineer-cat/skills/role-only', {
      frontmatter: [
        'name: role-only',
        'description: Role only skill',
      ],
    });

    const records = await listSkillRegistry({ projectRoot: root });
    const broken = records.find(record => record.manifest.id === 'broken-manifest');
    assert.ok(broken);
    assert.equal(broken.manifest.status, 'legacy');
    assert.ok(broken.issues.some(issue => issue.startsWith('invalid_skill_json:')));

    const roleOnly = records.find(record => record.manifest.id === 'role-only');
    assert.ok(roleOnly);
    assert.equal(roleOnly.source, 'role');
    assert.equal(roleOnly.roleName, 'engineer-cat');
    assert.equal(roleOnly.manifest.scope, 'role');
  });

  test('validates tenant scoped manifest requirements', () => {
    const result = validateSkillPackageManifest({
      schema_version: 1,
      id: 'tenant-skill',
      name: 'Tenant Skill',
      version: '1.0.0',
      scope: 'tenant',
      owner: 'team-a',
      visibility: 'tenant',
      status: 'draft',
      tags: [],
      entry: 'SKILL.md',
    });

    assert.equal(result.ok, false);
    assert.ok(result.errors.includes('tenant scope requires tenantId'));
  });
});

function writeSkill(
  root: string,
  relativeDir: string,
  input: { frontmatter: string[]; manifest?: unknown; rawManifest?: string },
): void {
  const dir = path.join(root, relativeDir);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    path.join(dir, 'SKILL.md'),
    `---\n${input.frontmatter.join('\n')}\n---\n\n# ${path.basename(relativeDir)}\n\nUse this skill carefully.\n`,
    'utf-8',
  );
  if (input.manifest) {
    fs.writeFileSync(path.join(dir, 'skill.json'), `${JSON.stringify(input.manifest, null, 2)}\n`, 'utf-8');
  }
  if (input.rawManifest) {
    fs.writeFileSync(path.join(dir, 'skill.json'), input.rawManifest, 'utf-8');
  }
}
