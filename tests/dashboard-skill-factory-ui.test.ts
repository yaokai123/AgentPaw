import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';

describe('Dashboard Skill Factory UI contract', () => {
  test('exposes a complete Skill Factory operator page wired to API surfaces', () => {
    const html = fs.readFileSync(path.join(process.cwd(), 'dashboard', 'index.html'), 'utf-8');

    assert.match(html, /data-page="skill-factory"/);
    assert.match(html, /id="page-skill-factory"/);
    assert.match(html, /id="factory-registry"/);
    assert.match(html, /id="factory-scorecards"/);
    assert.match(html, /id="factory-releases"/);
    assert.match(html, /id="factory-metrics"/);

    assert.match(html, /function fetchSkillFactory\(\)/);
    assert.match(html, /function runSelectedSkillEval\(\)/);
    assert.match(html, /function publishSelectedSkill\(\)/);
    assert.match(html, /function createSelectedImprovement/);

    assert.match(html, /\/api\/skill-factory\/registry/);
    assert.match(html, /\/api\/skill-factory\/evals\/run/);
    assert.match(html, /\/api\/skill-factory\/releases\/publish/);
    assert.match(html, /\/api\/skill-factory\/metrics/);
    assert.match(html, /\/api\/skill-factory\/improvements/);

    assert.match(html, /navSkillFactory/);
    assert.match(html, /pageSkillFactory/);
  });
});
