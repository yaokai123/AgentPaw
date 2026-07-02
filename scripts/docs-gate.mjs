#!/usr/bin/env node

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

const projectRoot = process.cwd();
const failures = [];
const checks = [];

function add(id, ok, detail = '') {
  checks.push({ id, ok, detail });
  if (!ok) failures.push({ id, detail });
}

function readText(relativePath) {
  return readFileSync(path.join(projectRoot, relativePath), 'utf-8');
}

function hasMermaidSection(text, title) {
  const sectionIndex = text.toLowerCase().indexOf(title.toLowerCase());
  if (sectionIndex < 0) return false;
  const rest = text.slice(sectionIndex, sectionIndex + 2500);
  return /```mermaid/.test(rest);
}

function listDirectories(relativePath) {
  const root = path.join(projectRoot, relativePath);
  if (!existsSync(root)) return [];
  return readdirSync(root, { withFileTypes: true })
    .filter(entry => entry.isDirectory())
    .map(entry => path.join(relativePath, entry.name).replace(/\\/g, '/'))
    .sort((a, b) => a.localeCompare(b));
}

function checkSpecPlan(relativePath, options = {}) {
  const specPath = `${relativePath}/SPEC.md`;
  const planPath = `${relativePath}/PLAN.md`;
  add(`${relativePath}:spec_exists`, existsSync(path.join(projectRoot, specPath)), specPath);
  add(`${relativePath}:plan_exists`, existsSync(path.join(projectRoot, planPath)), planPath);

  if (!existsSync(path.join(projectRoot, specPath))) return;
  const spec = readText(specPath);
  if (options.requireArchitecture !== false) {
    add(`${relativePath}:current_architecture`, hasMermaidSection(spec, 'Current Architecture'), specPath);
    add(`${relativePath}:target_architecture`, hasMermaidSection(spec, 'Target Architecture'), specPath);
  }
}

const wrapperSpecs = new Set(['docs/benchmarks', 'docs/roles']);

for (const relativePath of [
  'docs',
  'docs/surfaces',
  'docs/harness',
  'docs/roles',
  'docs/skills',
  'docs/state-evidence',
  'docs/benchmarks',
  'benchmarks',
  'benchmarks/smoke',
  'benchmarks/product',
  'benchmarks/skills',
  'roles',
]) {
  checkSpecPlan(relativePath, {
    requireArchitecture: !wrapperSpecs.has(relativePath),
  });
}

for (const rolePath of listDirectories('roles')) {
  if (rolePath === 'roles/templates') continue;
  checkSpecPlan(rolePath);
  add(`${rolePath}:role_json_exists`, existsSync(path.join(projectRoot, rolePath, 'role.json')), `${rolePath}/role.json`);
}

const packageJson = JSON.parse(readText('package.json'));
for (const scriptName of ['docs:gate', 'release:gate', 'ops:health', 'state-backends:up', 'state-backends:down', 'state-backends:test', 'state-backends:staging', 'state-backends:codex-canary', 'integration:state-backend', 'staging:engineer-task', 'canary:engineer-codex', 'canary:feishu-live', 'contract:smoke', 'replay:smoke', 'replay:agent-session', 'replay:product', 'replay:product:quick', 'replay:product:full', 'replay:product:nightly', 'replay:product:quick:baseline', 'replay:product:full:baseline', 'replay:product:refresh-baseline', 'memory:audit', 'skill:list', 'skill:audit', 'skill:eval', 'skill:eval:all', 'skill:release', 'skill:metrics', 'skill:improve']) {
  add(`package_script:${scriptName}`, Boolean(packageJson.scripts?.[scriptName]), packageJson.scripts?.[scriptName] || 'missing');
}

for (const baselinePath of [
  'benchmarks/product/baselines/quick-scorecard.json',
  'benchmarks/product/baselines/full-scorecard.json',
]) {
  add(`product_baseline:${baselinePath}`, existsSync(path.join(projectRoot, baselinePath)), baselinePath);
}

const ciWorkflowPath = '.github/workflows/ci.yml';
const releaseWorkflowPath = '.github/workflows/release.yml';
const nightlyWorkflowPath = '.github/workflows/nightly.yml';
const productBaselineRefreshWorkflowPath = '.github/workflows/product-baseline-refresh.yml';
const stateBackendIntegrationWorkflowPath = '.github/workflows/state-backend-integration.yml';
add('ci_workflow:exists', existsSync(path.join(projectRoot, ciWorkflowPath)), ciWorkflowPath);
add('release_workflow:exists', existsSync(path.join(projectRoot, releaseWorkflowPath)), releaseWorkflowPath);
add('nightly_workflow:exists', existsSync(path.join(projectRoot, nightlyWorkflowPath)), nightlyWorkflowPath);
add('product_baseline_refresh_workflow:exists', existsSync(path.join(projectRoot, productBaselineRefreshWorkflowPath)), productBaselineRefreshWorkflowPath);
add('state_backend_integration_workflow:exists', existsSync(path.join(projectRoot, stateBackendIntegrationWorkflowPath)), stateBackendIntegrationWorkflowPath);

if (existsSync(path.join(projectRoot, ciWorkflowPath))) {
  const ciWorkflow = readText(ciWorkflowPath);
  add('ci_workflow:pull_request_quick_gate', /pull_request:[\s\S]*release:gate -- --quick/.test(ciWorkflow), ciWorkflowPath);
  add('ci_workflow:push_full_gate', /push:[\s\S]*release:gate(?! -- --quick)/.test(ciWorkflow), ciWorkflowPath);
  add('ci_workflow:uploads_release_report', /actions\/upload-artifact@v4[\s\S]*data\/release-gates\/\*\.json/.test(ciWorkflow), ciWorkflowPath);
}

if (existsSync(path.join(projectRoot, releaseWorkflowPath))) {
  const releaseWorkflow = readText(releaseWorkflowPath);
  add('release_workflow:preflight_gate', /preflight:[\s\S]*npm run release:gate/.test(releaseWorkflow), releaseWorkflowPath);
  add('release_workflow:builds_need_preflight', /needs:\s*preflight/.test(releaseWorkflow), releaseWorkflowPath);
  add('release_workflow:uploads_release_report', /actions\/upload-artifact@v4[\s\S]*data\/release-gates\/\*\.json/.test(releaseWorkflow), releaseWorkflowPath);
}

if (existsSync(path.join(projectRoot, nightlyWorkflowPath))) {
  const nightlyWorkflow = readText(nightlyWorkflowPath);
  add('nightly_workflow:schedule', /schedule:[\s\S]*cron:/.test(nightlyWorkflow), nightlyWorkflowPath);
  add('nightly_workflow:manual_dispatch', /workflow_dispatch:/.test(nightlyWorkflow), nightlyWorkflowPath);
  add('nightly_workflow:runs_product_nightly', /npm run replay:product:nightly/.test(nightlyWorkflow), nightlyWorkflowPath);
  add('nightly_workflow:uploads_product_artifacts', /actions\/upload-artifact@v4[\s\S]*data\/replay-product\/\*\*\/\*\.json/.test(nightlyWorkflow), nightlyWorkflowPath);
}

if (existsSync(path.join(projectRoot, productBaselineRefreshWorkflowPath))) {
  const baselineWorkflow = readText(productBaselineRefreshWorkflowPath);
  add('product_baseline_refresh_workflow:manual_dispatch', /workflow_dispatch:[\s\S]*lane:/.test(baselineWorkflow), productBaselineRefreshWorkflowPath);
  add('product_baseline_refresh_workflow:lane_choices', /options:[\s\S]*quick[\s\S]*full/.test(baselineWorkflow), productBaselineRefreshWorkflowPath);
  add('product_baseline_refresh_workflow:runs_refresh_script', /npm run replay:product:refresh-baseline/.test(baselineWorkflow), productBaselineRefreshWorkflowPath);
  add('product_baseline_refresh_workflow:uses_baseline_out', /--baseline-out data\/replay-product-baseline-refresh\/review\/\$\{\{ inputs\.lane \}\}-scorecard\.json/.test(baselineWorkflow), productBaselineRefreshWorkflowPath);
  add('product_baseline_refresh_workflow:uploads_refresh_artifacts', /actions\/upload-artifact@v4[\s\S]*data\/replay-product-baseline-refresh\/\*\*\/\*\.json/.test(baselineWorkflow), productBaselineRefreshWorkflowPath);
}

if (existsSync(path.join(projectRoot, stateBackendIntegrationWorkflowPath))) {
  const stateWorkflow = readText(stateBackendIntegrationWorkflowPath);
  add('state_backend_integration_workflow:manual_dispatch', /workflow_dispatch:/.test(stateWorkflow), stateBackendIntegrationWorkflowPath);
  add('state_backend_integration_workflow:redis_service', /redis:\s*[\s\S]*image:\s*redis:/.test(stateWorkflow), stateBackendIntegrationWorkflowPath);
  add('state_backend_integration_workflow:mysql_service', /mysql:\s*[\s\S]*image:\s*mysql:/.test(stateWorkflow), stateBackendIntegrationWorkflowPath);
  add('state_backend_integration_workflow:runs_script', /npm run integration:state-backend/.test(stateWorkflow), stateBackendIntegrationWorkflowPath);
  add('state_backend_integration_workflow:runs_staging', /npm run staging:engineer-task/.test(stateWorkflow), stateBackendIntegrationWorkflowPath);
}

for (const check of checks) {
  console.log(`${check.ok ? 'PASS' : 'FAIL'} ${check.id}${check.detail ? ` - ${check.detail}` : ''}`);
}

if (failures.length > 0) {
  console.error(`docs gate failed: ${failures.length} issue(s)`);
  process.exit(1);
}

console.log(`docs gate passed: ${checks.length} checks`);
