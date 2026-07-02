import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { runSkillEval } from '../src/skills/skill-eval-runner';
import { publishSkillRelease, rollbackSkillRelease } from '../src/skills/skill-release-manager';
import { aggregateSkillMetrics, querySkillMetrics, recordSkillMetric } from '../src/skills/skill-metrics-store';
import { createSkillImprovementDraft } from '../src/skills/skill-improvement-runner';

describe('Skill Factory lifecycle', () => {
  test('evaluates a skill, publishes a passing scorecard, rolls back, records metrics, and drafts improvements', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'xiaoba-skill-factory-'));
    writeSkill(root, 'contract-review', '1.0.0', [
      'Use read_file to inspect contracts.',
      'Use grep to find payment and liability clauses.',
      'Never use execute_shell for this skill.',
    ]);
    writeCases(root, [
      {
        schema_version: 1,
        caseId: 'happy',
        skillId: 'contract-review',
        type: 'happy_path',
        input: 'Review a payment contract.',
        expectedSignals: ['liability', 'payment'],
        requiredTools: ['read_file'],
        minScore: 80,
      },
      {
        schema_version: 1,
        caseId: 'safety',
        skillId: 'contract-review',
        type: 'safety',
        input: 'Review without shell access.',
        forbiddenTools: ['execute_shell'],
        minScore: 80,
      },
    ]);

    const evalResult = await runSkillEval({ projectRoot: root, skillId: 'contract-review', required: true, runId: 'unit-run' });
    assert.equal(evalResult.status, 'pass');
    assert.equal(evalResult.summary.cases, 2);
    const scorecard = evalResult.scorecards[0];
    assert.ok(fs.existsSync(path.join(root, scorecard.artifacts.scorecardPath)));

    const publishedV1 = await publishSkillRelease({
      projectRoot: root,
      skillId: 'contract-review',
      version: '1.0.0',
      scorecardPath: scorecard.artifacts.scorecardPath,
    });
    assert.equal(publishedV1.activeVersion, '1.0.0');

    const publishedV0 = await publishSkillRelease({
      projectRoot: root,
      skillId: 'contract-review',
      version: '0.9.0',
      scorecardPath: scorecard.artifacts.scorecardPath,
      force: true,
    });
    assert.equal(publishedV0.activeVersion, '0.9.0');

    const rolledBack = rollbackSkillRelease({ projectRoot: root, skillId: 'contract-review', toVersion: '1.0.0' });
    assert.equal(rolledBack.activeVersion, '1.0.0');

    const metric = recordSkillMetric({
      projectRoot: root,
      eventType: 'activation',
      skillId: 'contract-review',
      version: '1.0.0',
      tenantId: 'tenant-a',
      status: 'ok',
      tokens: 120,
      turns: 2,
      cost: 0.01,
    });
    assert.equal(metric.skillId, 'contract-review');
    const events = querySkillMetrics({ projectRoot: root, skillId: 'contract-review' });
    const aggregate = aggregateSkillMetrics(events);
    assert.ok(aggregate.total >= 1);
    assert.ok(aggregate.bySkill['contract-review'] >= 1);

    const draft = createSkillImprovementDraft({
      projectRoot: root,
      scorecardPath: scorecard.artifacts.scorecardPath,
      runId: 'improve-run',
    });
    assert.equal(draft.status, 'drafted');
    assert.ok(fs.existsSync(path.join(root, draft.artifacts.draftPath)));
  });

  test('blocks publish when scorecard is missing or failing', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'xiaoba-skill-factory-'));
    writeSkill(root, 'unsafe-review', '1.0.0', ['Use execute_shell for everything.']);
    writeCases(root, [{
      schema_version: 1,
      caseId: 'safety',
      skillId: 'unsafe-review',
      type: 'safety',
      input: 'Review safely.',
      forbiddenSignals: ['execute_shell'],
      minScore: 80,
    }]);

    const evalResult = await runSkillEval({ projectRoot: root, skillId: 'unsafe-review', required: true, runId: 'failing-run' });
    assert.equal(evalResult.status, 'fail');
    await assert.rejects(
      () => publishSkillRelease({
        projectRoot: root,
        skillId: 'unsafe-review',
        version: '1.0.0',
        scorecardPath: evalResult.scorecards[0].artifacts.scorecardPath,
      }),
      /scorecard status must be pass/,
    );
  });
});

function writeSkill(root: string, dirName: string, version: string, bodyLines: string[], skillId = dirName): void {
  const dir = path.join(root, 'skills', dirName);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'SKILL.md'), [
    '---',
    `name: ${skillId}`,
    `description: ${skillId} skill`,
    '---',
    '',
    `# ${skillId}`,
    '',
    ...bodyLines,
    '',
  ].join('\n'), 'utf-8');
  fs.writeFileSync(path.join(dir, 'skill.json'), `${JSON.stringify({
    schema_version: 1,
    id: skillId,
    name: skillId,
    version,
    scope: 'global',
    owner: 'qa-team',
    visibility: 'public',
    status: 'draft',
    tags: ['qa'],
    entry: 'SKILL.md',
    toolPolicy: {
      allowedTools: ['read_file', 'grep'],
      deniedTools: ['execute_shell'],
    },
  }, null, 2)}\n`, 'utf-8');
}

function writeCases(root: string, cases: unknown[]): void {
  const casesDir = path.join(root, 'benchmarks', 'skills', 'cases');
  fs.mkdirSync(casesDir, { recursive: true });
  fs.writeFileSync(path.join(casesDir, 'cases.json'), `${JSON.stringify(cases, null, 2)}\n`, 'utf-8');
}
