import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { test } from 'node:test';

const dashboardPath = path.resolve(process.cwd(), 'dashboard/index.html');
const html = fs.readFileSync(dashboardPath, 'utf8');

function dictionaryKeys(section: 'en' | 'zh'): Set<string> {
  const start = html.indexOf(`      ${section}: {`);
  const end = section === 'en' ? html.indexOf('      zh: {', start) : html.indexOf('    };', start);
  assert.ok(start >= 0 && end > start, `missing ${section} dictionary section`);
  return new Set([...html.slice(start, end).matchAll(/^[ \t]*([A-Za-z][A-Za-z0-9]*):\s*'/gm)].map(match => match[1]));
}

function dictionaryValue(section: 'en' | 'zh', key: string): string {
  const start = html.indexOf(`      ${section}: {`);
  const end = section === 'en' ? html.indexOf('      zh: {', start) : html.indexOf('    };', start);
  const match = html.slice(start, end).match(new RegExp(`^[ \\t]*${key}:\\s*'([^']*)'`, 'm'));
  assert.ok(match, `missing ${section}.${key}`);
  return match[1];
}

test('Dashboard marked interface text has both Chinese and English translations', () => {
  const en = dictionaryKeys('en');
  const zh = dictionaryKeys('zh');
  const markedKeys = new Set([
    ...[...html.matchAll(/data-i18n="([A-Za-z][A-Za-z0-9]*)"/g)].map(match => match[1]),
    ...[...html.matchAll(/data-i18n-placeholder="([A-Za-z][A-Za-z0-9]*)"/g)].map(match => match[1]),
  ]);

  const missing = [...markedKeys].filter(key => !en.has(key) || !zh.has(key));
  assert.deepEqual(missing, [], `missing translation keys: ${missing.join(', ')}`);
});

test('Governance controls use Chinese wording in Chinese mode', () => {
  for (const key of [
    'pageGovernance', 'governanceIntro', 'policyTenantsTitle', 'policyEditorTitle',
    'policyInherit', 'policyAllowDecision', 'policyDenyDecision', 'policyAdvancedRules',
    'auditTitle', 'auditPresetAny', 'auditAnyDecision', 'decisionAllowed', 'decisionDenied',
  ]) {
    assert.match(dictionaryValue('zh', key), /[\u4e00-\u9fff]/, `zh.${key} must contain Chinese text`);
  }
});

test('Issue workflow and quality-control operator chrome has a bilingual dynamic rendering contract', () => {
  const requiredKeys = [
    'executionRunDetail', 'inspectRun', 'approveGate', 'rejectGate', 'dagTitle',
    'dagValidate', 'dagSaveTemplate', 'dagRunTemplate', 'p3ObservationTitle',
    'toolQualityFindings', 'advisoryScorecards', 'p3DecisionProgress',
    'qualityNoFindings', 'qualityNoScorecards', 'qualityOpenIssue',
    'qualityCreateIssue', 'qualityCopyEvidence', 'runTimeline', 'runArtifacts',
    'runAudit', 'issueTitleRequired', 'issueObservationRecorded',
  ];
  for (const key of requiredKeys) {
    assert.ok(dictionaryKeys('en').has(key), `missing en.${key}`);
    assert.ok(dictionaryKeys('zh').has(key), `missing zh.${key}`);
    assert.match(dictionaryValue('zh', key), /[\u4e00-\u9fff]/, `zh.${key} must contain Chinese text`);
    assert.match(html, new RegExp(`t\\('${key}'\\)|data-i18n="${key}"`), `${key} is not used by the interface`);
  }
  for (const renderer of ['renderToolQuality();', 'renderToolQualityScorecards();', 'renderP3Gate();']) {
    assert.ok(html.includes(renderer), `language changes must re-render ${renderer}`);
  }
});

test('Every built-in role has a distinct animated micro-task assignment', () => {
  const assignments = [
    ['base', 'roleTaskBase', 'pulse'],
    ['bench-cat', 'roleTaskBench', 'scan'],
    ['engineer-cat', 'roleTaskEngineer', 'assemble'],
    ['inspector-cat', 'roleTaskInspector', 'inspect'],
    ['memory-cat', 'roleTaskMemory', 'stack'],
    ['ops-cat', 'roleTaskOps', 'orbit'],
    ['researcher-cat', 'roleTaskResearcher', 'path'],
    ['reviewer-cat', 'roleTaskReviewer', 'check'],
    ['security-cat', 'roleTaskSecurity', 'shield'],
  ];
  const motions = new Set<string>();
  for (const [role, key, motion] of assignments) {
    const property = role === 'base' ? role : `'${role}'`;
    assert.ok(html.includes(`${property}: { key: '${key}', motion: '${motion}'`), `missing ${role} micro-task assignment`);
    assert.ok(dictionaryKeys('en').has(key), `missing en.${key}`);
    assert.ok(dictionaryKeys('zh').has(key), `missing zh.${key}`);
    motions.add(motion);
  }
  assert.equal(motions.size, assignments.length, 'built-in roles must not share a micro-task animation');
  assert.match(html, /prefers-reduced-motion/, 'micro-task animations must respect reduced-motion preferences');
});

test('Built-in roles retain the bear mascot while no role card repeats its visual treatment', () => {
  for (const role of ['bench-cat', 'memory-cat', 'ops-cat', 'security-cat']) {
    assert.ok(html.includes(`'${role}': 'role-icons/${role}-alpha.png'`), `${role} must use its edited bear avatar`);
  }
  for (const role of ['engineer-cat', 'inspector-cat', 'researcher-cat', 'reviewer-cat']) {
    assert.ok(html.includes(`'${role}': 'role-icons/${role}.png'`), `${role} must retain its distinct bear artwork`);
  }
  assert.ok(html.includes("base: 'cat-icon.png'"), 'base must retain the original XiaoBa bear');
  assert.doesNotMatch(html, /role-avatar-mark/, 'avatar distinction must come from edited bear artwork, not a CSS overlay');
});
