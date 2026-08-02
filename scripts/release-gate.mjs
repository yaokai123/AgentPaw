#!/usr/bin/env node

import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const projectRoot = process.cwd();
const startedAt = new Date();
const runId = startedAt.toISOString().replace(/[:.]/g, '-');
const defaultOutputDir = path.join(projectRoot, 'data', 'release-gates');
const outputTailLines = 80;
const maxOutputBuffer = 50 * 1024 * 1024;

function parseArgs(argv) {
  const parsed = {
    quick: false,
    out: undefined,
  };

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--quick') {
      parsed.quick = true;
      continue;
    }
    if (arg === '--out') {
      parsed.out = argv[index + 1];
      index += 1;
      continue;
    }
    if (arg.startsWith('--out=')) {
      parsed.out = arg.slice('--out='.length);
    }
  }

  return parsed;
}

const options = parseArgs(process.argv.slice(2));
const quick = options.quick;

function resolveReportPath(outArg) {
  if (!outArg) return path.join(defaultOutputDir, `${runId}.json`);
  const resolved = path.resolve(projectRoot, outArg);
  if (path.extname(resolved).toLowerCase() === '.json') return resolved;
  return path.join(resolved, `${runId}.json`);
}

const reportPath = resolveReportPath(options.out);
const outputDir = path.dirname(reportPath);
const isolatedGateRoot = mkdtempSync(path.join(os.tmpdir(), 'xiaoba-release-gate-'));

const defaultCommands = [
  { id: 'docs_gate', command: ['node', 'scripts/docs-gate.mjs'] },
  { id: 'ops_health', command: ['npm', 'run', 'ops:health'] },
  { id: 'contract_smoke', command: ['npm', 'run', 'contract:smoke'], env: localStateEnv() },
  { id: 'replay_smoke', command: ['npm', 'run', 'replay:smoke'], env: localStateEnv() },
  { id: 'replay_agent_session', command: ['npm', 'run', 'replay:agent-session'], env: localStateEnv() },
  { id: quick ? 'replay_product_quick' : 'replay_product_full', command: ['npm', 'run', quick ? 'replay:product:quick:baseline' : 'replay:product:full:baseline'], env: localStateEnv() },
  { id: 'p4_stability_quick', command: ['npm', 'run', 'p4:stability:quick'], env: localStateEnv() },
  { id: 'memory_audit', command: ['npm', 'run', 'memory:audit'] },
  { id: 'build', command: ['npm', 'run', 'build'] },
  ...(quick ? [] : [{ id: 'test', command: ['npm', 'test'], env: localStateEnv() }]),
];

function localStateEnv() {
  return {
    XIAOBA_STATE_BACKEND: 'local',
    XIAOBA_TASK_BACKEND: 'filesystem',
    XIAOBA_REQUIRE_DISTRIBUTED_STATE: 'false',
    XIAOBA_STATE_INTEGRATION_ENABLED: 'false',
    XIAOBA_STATE_INTEGRATION_REQUIRED: 'false',
    XIAOBA_MEMORY_MYSQL_ENABLED: 'false',
    XIAOBA_EVIDENCE_MYSQL_ENABLED: 'false',
    XIAOBA_SESSION_LOG_STDOUT: 'false',
    // The release contract scans only this gate's isolated evidence roots.
    // Historical local logs remain available to Inspector workflows, but cannot
    // turn a candidate release red because of unrelated legacy records.
    XIAOBA_CONTRACT_LOG_ROOT: path.join(isolatedGateRoot, 'logs', 'sessions'),
    XIAOBA_CONTRACT_EVIDENCE_ROOT: path.join(isolatedGateRoot, 'data', 'evidence'),
  };
}

function loadCommands() {
  if (!process.env.XIAOBA_RELEASE_GATE_STEPS_JSON) {
    return { source: 'default', commands: defaultCommands };
  }

  const parsed = JSON.parse(process.env.XIAOBA_RELEASE_GATE_STEPS_JSON);
  if (!Array.isArray(parsed)) {
    throw new Error('XIAOBA_RELEASE_GATE_STEPS_JSON must be an array');
  }
  for (const step of parsed) {
    if (!step || typeof step.id !== 'string' || !Array.isArray(step.command)) {
      throw new Error('Each release gate step must have { id, command[], env? }');
    }
    if (step.env !== undefined && (!step.env || typeof step.env !== 'object' || Array.isArray(step.env))) {
      throw new Error('Release gate step env must be an object when provided.');
    }
  }
  return { source: 'env_override', commands: parsed };
}

const commandConfig = loadCommands();

function normalizeCommand(command) {
  if (process.platform !== 'win32') return command;
  if (command[0] === 'npm') {
    return ['cmd.exe', '/d', '/s', '/c', ['npm.cmd', ...command.slice(1)].join(' ')];
  }
  return command;
}

function tailText(text, maxLines = outputTailLines) {
  if (!text) return '';
  return text.split(/\r?\n/).slice(-maxLines).join('\n').trimEnd();
}

function parseNumber(pattern, text) {
  const match = text.match(pattern);
  return match ? Number(match[1]) : undefined;
}

function parseString(pattern, text) {
  const match = text.match(pattern);
  return match ? match[1] : undefined;
}

function summarizeRiskLevels(cases = []) {
  const summary = {};
  for (const item of cases) {
    if (!item?.riskLevel) continue;
    summary[item.riskLevel] = (summary[item.riskLevel] || 0) + 1;
  }
  return summary;
}

function readScorecardSummary(scorecardPathText) {
  if (!scorecardPathText) return {};
  const scorecardPath = path.isAbsolute(scorecardPathText)
    ? scorecardPathText
    : path.resolve(projectRoot, scorecardPathText);
  if (!existsSync(scorecardPath)) return {};

  const scorecard = JSON.parse(readFileSync(scorecardPath, 'utf-8'));
  return {
    scorecard: path.relative(projectRoot, scorecardPath).replace(/\\/g, '/'),
    qualityAreas: scorecard.summary?.qualityAreas,
    riskLevels: summarizeRiskLevels(scorecard.cases),
    baselineDiff: scorecard.summary?.baselineDiff,
  };
}

function parseOutputSummary(id, output) {
  const summary = {};
  if (id === 'docs_gate') {
    summary.checks = parseNumber(/docs gate passed:\s*(\d+)\s*checks/i, output);
  }
  if (id === 'ops_health') {
    summary.checks = parseNumber(/ops health passed:\s*(\d+)\s*checks/i, output);
  }
  if (id === 'contract_smoke') {
    summary.files = parseNumber(/contract-smoke passed:\s*files=(\d+)/i, output);
    summary.entries = parseNumber(/contract-smoke passed:[^\n]*entries=(\d+)/i, output);
  }
  if (id === 'replay_smoke') {
    summary.cases = parseNumber(/cases=(\d+)/i, output);
    summary.passed = parseNumber(/passed=(\d+)/i, output);
    summary.failed = parseNumber(/failed=(\d+)/i, output);
  }
  if (id === 'replay_agent_session') {
    summary.cases = parseNumber(/cases=(\d+)/i, output);
    summary.passed = parseNumber(/passed=(\d+)/i, output);
    summary.failed = parseNumber(/failed=(\d+)/i, output);
  }
  if (id === 'replay_product' || id === 'replay_product_quick' || id === 'replay_product_full' || id === 'replay_product_nightly') {
    summary.lane = parseString(/^lane=([^\r\n]+)/m, output);
    summary.cases = parseNumber(/cases=(\d+)/i, output);
    summary.passed = parseNumber(/passed=(\d+)/i, output);
    summary.failed = parseNumber(/failed=(\d+)/i, output);
    summary.baselineStatus = parseString(/^baseline_status=([^\r\n]+)/m, output);
    summary.baselineRun = parseString(/^baseline_run=([^\r\n]+)/m, output);
    summary.baselineMissingCases = parseNumber(/baseline_missing_cases=(\d+)/i, output);
    summary.baselineVerifierRegressions = parseNumber(/baseline_verifier_regressions=(\d+)/i, output);
    summary.baselineDurationRegressions = parseNumber(/baseline_duration_regressions=(\d+)/i, output);
    Object.assign(summary, readScorecardSummary(parseString(/^scorecard=([^\r\n]+)/m, output)));
  }
  if (id === 'memory_audit') {
    summary.files = parseNumber(/memory-audit passed:\s*files=(\d+)/i, output);
    summary.records = parseNumber(/memory-audit passed:[^\n]*records=(\d+)/i, output);
  }
  if (id === 'p4_stability_quick') {
    summary.turns = parseNumber(/turns=(\d+)/i, output);
    summary.events = parseNumber(/events=(\d+)/i, output);
    summary.durationMs = parseNumber(/duration_ms=(\d+)/i, output);
    summary.report = parseString(/report=([^\s]+)/i, output);
    summary.status = parseString(/p4_stability_soak:\s*status=([^\s]+)/i, output);
  }
  if (id === 'test') {
    summary.tests = parseNumber(/tests\s+(\d+)/i, output);
    summary.suites = parseNumber(/suites\s+(\d+)/i, output);
    summary.pass = parseNumber(/pass\s+(\d+)/i, output);
    summary.fail = parseNumber(/fail\s+(\d+)/i, output);
  }
  return Object.fromEntries(Object.entries(summary).filter(([, value]) => value !== undefined));
}

function runGateCommand(step) {
  const command = normalizeCommand(step.command);
  const started = Date.now();
  console.log(`\n[release-gate] ${step.id}: ${command.join(' ')}`);
  const result = spawnSync(command[0], command.slice(1), {
    cwd: projectRoot,
    encoding: 'utf-8',
    maxBuffer: maxOutputBuffer,
    shell: false,
    env: {
      ...process.env,
      ...(step.env || {}),
    },
  });
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);

  const stdout = result.stdout || '';
  const stderr = result.stderr || '';
  const output = `${stdout}\n${stderr}`;
  return {
    id: step.id,
    command,
    status: result.status === 0 ? 'passed' : 'failed',
    exitCode: result.status,
    signal: result.signal,
    error: result.error ? result.error.message : undefined,
    outputSummary: parseOutputSummary(step.id, output),
    stdoutTail: tailText(stdout),
    stderrTail: tailText(stderr),
    durationMs: Date.now() - started,
  };
}

const results = [];
for (const step of commandConfig.commands) {
  const result = runGateCommand(step);
  results.push(result);
  if (result.status !== 'passed') {
    break;
  }
}

const completedAt = new Date();
const failed = results.find(result => result.status !== 'passed');
const passedSteps = results.filter(result => result.status === 'passed').length;
const npmVersionCommand = normalizeCommand(['npm', '--version']);
const npmVersionResult = spawnSync(npmVersionCommand[0], npmVersionCommand.slice(1), {
  cwd: projectRoot,
  encoding: 'utf-8',
  shell: false,
  env: process.env,
});
const report = {
  version: 2,
  runId,
  quick,
  status: failed ? 'failed' : 'passed',
  startedAt: startedAt.toISOString(),
  completedAt: completedAt.toISOString(),
  durationMs: completedAt.getTime() - startedAt.getTime(),
  commandSource: commandConfig.source,
  environment: {
    node: process.version,
    npm: npmVersionResult.status === 0 ? npmVersionResult.stdout.trim() : undefined,
    platform: process.platform,
    arch: process.arch,
    osRelease: os.release(),
    cwd: projectRoot,
    ci: Boolean(process.env.CI),
    github: process.env.GITHUB_ACTIONS === 'true'
      ? {
          runId: process.env.GITHUB_RUN_ID,
          ref: process.env.GITHUB_REF,
          sha: process.env.GITHUB_SHA,
          workflow: process.env.GITHUB_WORKFLOW,
        }
      : undefined,
  },
  isolation: {
    contractLogRoot: path.relative(projectRoot, isolatedGateRoot).startsWith('..')
      ? 'temporary isolated workspace'
      : path.relative(projectRoot, isolatedGateRoot),
  },
  summary: {
    totalSteps: commandConfig.commands.length,
    executedSteps: results.length,
    passedSteps,
    failedSteps: results.length - passedSteps,
    failedStepId: failed?.id,
  },
  results,
};

mkdirSync(outputDir, { recursive: true });
writeFileSync(reportPath, JSON.stringify(report, null, 2), 'utf-8');

console.log(`\n[release-gate] report=${path.relative(projectRoot, reportPath).replace(/\\/g, '/')}`);
if (failed) {
  console.error(`[release-gate] failed at ${failed.id}`);
  process.exit(1);
}

console.log('[release-gate] passed');
