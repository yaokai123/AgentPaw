#!/usr/bin/env node

import { spawn } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const require = createRequire(import.meta.url);
const testRoot = path.resolve('tests');
const DEFAULT_TIMEOUT_MS = 120000;
const MAX_CAPTURED_OUTPUT_CHARS = 2 * 1024 * 1024;

const LANE_PATTERNS = {
  dashboard: [
    /^dashboard-/,
    /^cost-/,
    /^skill-factory/,
    /^skill-registry/,
    /^tool-authorization/,
    /^runtime-identity/,
  ],
  state: [
    /^state-backend/,
    /^session-store/,
    /^task-store/,
    /^task-queue-worker/,
    /^redis-resp-client/,
    /^mysql-state-persistence/,
    /^cost-event-store/,
    /^cost-budget-policy/,
    /^cost-alert-delivery/,
    /^tool-evidence/,
    /^clean-logs/,
  ],
  swebench: [/^swebench-/],
  e2e: [
    /canary/,
    /staging/,
    /reviewer-xiaoba-cli-e2e/,
    /^ops-health-services/,
    /^p4-stability-soak/,
    /^docker-tool-sandbox/,
    /^feishu-live-canary/,
  ],
};

function collectTestFiles(dir) {
  if (!existsSync(dir)) return [];

  const entries = readdirSync(dir, { withFileTypes: true })
    .sort((a, b) => a.name.localeCompare(b.name));

  return entries.flatMap((entry) => {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) return collectTestFiles(fullPath);
    if (entry.isFile() && entry.name.endsWith('.test.ts')) return [fullPath];
    return [];
  });
}

function parseArgs(argv) {
  const nodeTestArgs = [];
  const lanes = [];
  const explicitFiles = [];
  let timeoutMs = Number(process.env.XIAOBA_TEST_FILE_TIMEOUT_MS || DEFAULT_TIMEOUT_MS);
  let listLanes = false;
  let runTogether = false;

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--list-lanes') {
      listLanes = true;
      continue;
    }
    if (arg === '--run-together') {
      runTogether = true;
      continue;
    }
    if (arg === '--lane') {
      lanes.push(...String(argv[++index] || '').split(',').filter(Boolean));
      continue;
    }
    if (arg.startsWith('--lane=')) {
      lanes.push(...arg.slice('--lane='.length).split(',').filter(Boolean));
      continue;
    }
    if (arg === '--timeout-ms') {
      timeoutMs = Number(argv[++index] || timeoutMs);
      continue;
    }
    if (arg.startsWith('--timeout-ms=')) {
      timeoutMs = Number(arg.slice('--timeout-ms='.length));
      continue;
    }
    if (arg.endsWith('.test.ts') || arg.includes(`${path.sep}tests${path.sep}`) || arg.startsWith('tests/')) {
      explicitFiles.push(path.resolve(arg));
      continue;
    }
    nodeTestArgs.push(arg);
  }

  if (!Number.isFinite(timeoutMs) || timeoutMs < 1000) timeoutMs = DEFAULT_TIMEOUT_MS;
  return {
    lanes: lanes.length ? lanes.map(lane => lane.trim().toLowerCase()).filter(Boolean) : ['all'],
    nodeTestArgs,
    timeoutMs: Math.floor(timeoutMs),
    listLanes,
    runTogether,
    explicitFiles,
  };
}

function testName(filePath) {
  return path.basename(filePath, '.test.ts');
}

function matchesLane(filePath, lane) {
  if (lane === 'all') return true;
  const name = testName(filePath);
  if (lane === 'fast') return !matchesAny(filePath, [...LANE_PATTERNS.e2e, ...LANE_PATTERNS.swebench]);
  const patterns = LANE_PATTERNS[lane];
  if (!patterns) throw new Error(`unknown test lane "${lane}"`);
  return matchesAny(filePath, patterns);
}

function matchesAny(filePath, patterns) {
  const name = testName(filePath);
  return patterns.some(pattern => pattern.test(name));
}

function selectTestFiles(allFiles, lanes) {
  const selected = [];
  const seen = new Set();
  for (const lane of lanes) {
    for (const file of allFiles) {
      if (!matchesLane(file, lane)) continue;
      if (seen.has(file)) continue;
      seen.add(file);
      selected.push(file);
    }
  }
  return selected;
}

function printLaneSummary(allFiles) {
  const laneNames = ['fast', 'dashboard', 'state', 'swebench', 'e2e', 'all'];
  for (const lane of laneNames) {
    const files = selectTestFiles(allFiles, [lane]);
    console.log(`${lane}: ${files.length}`);
    for (const file of files) console.log(`  - ${path.relative(process.cwd(), file)}`);
  }
}

function defaultEnv() {
  return {
    ...process.env,
    XIAOBA_STATE_BACKEND: 'local',
    XIAOBA_TASK_BACKEND: 'filesystem',
    XIAOBA_ENGINEER_TASK_QUEUE_ENABLED: 'false',
    XIAOBA_REQUIRE_DISTRIBUTED_STATE: 'false',
    XIAOBA_MEMORY_MYSQL_ENABLED: 'false',
    XIAOBA_EVIDENCE_MYSQL_ENABLED: 'false',
    XIAOBA_COST_BACKEND: 'jsonl',
    XIAOBA_SESSION_LOG_STDOUT: 'false',
  };
}

function normalizeNodeTestArgs(args) {
  const next = [...args];
  if (!next.some(arg => arg === '--test-concurrency' || arg.startsWith('--test-concurrency='))) {
    next.unshift('--test-concurrency=1');
  }
  const nodeMajor = Number.parseInt(process.versions.node.split('.')[0], 10);
  if (
    nodeMajor >= 22
    && !next.some(arg => arg === '--test-isolation' || arg.startsWith('--test-isolation='))
  ) {
    // This runner already gives every file its own process and timeout. Avoid a
    // redundant inner test-runner process, which can fail before emitting TAP
    // when CI IPC serialization is interrupted.
    next.unshift('--test-isolation=none');
  }
  return next;
}

async function runTestFile(file, nodeTestArgs, timeoutMs) {
  const tsxCli = require.resolve('tsx/cli');
  const relative = path.relative(process.cwd(), file);
  const startedAt = Date.now();
  console.log(`▶ test:file ${relative}`);

  const child = spawn(process.execPath, [tsxCli, '--test', ...nodeTestArgs, file], {
    stdio: ['ignore', 'pipe', 'pipe'],
    env: defaultEnv(),
  });

  let stdout = '';
  let stderr = '';
  let stdoutTruncated = false;
  let stderrTruncated = false;
  child.stdout.setEncoding('utf8');
  child.stderr.setEncoding('utf8');
  child.stdout.on('data', chunk => {
    const captured = appendBounded(stdout, chunk);
    stdout = captured.value;
    stdoutTruncated ||= captured.truncated;
  });
  child.stderr.on('data', chunk => {
    const captured = appendBounded(stderr, chunk);
    stderr = captured.value;
    stderrTruncated ||= captured.truncated;
  });

  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    console.error(`✖ test:timeout file=${relative} timeout_ms=${timeoutMs}`);
    child.kill('SIGTERM');
    setTimeout(() => {
      if (!child.killed) child.kill('SIGKILL');
    }, 1500).unref();
  }, timeoutMs);
  timer.unref();

  const result = await new Promise((resolve) => {
    child.on('error', error => resolve({ code: 1, signal: null, error }));
    // Wait for close rather than exit so captured stdout/stderr pipes are fully drained.
    child.on('close', (code, signal) => resolve({ code, signal, error: null }));
  });
  clearTimeout(timer);

  flushCapturedOutput(stdout, stderr, stdoutTruncated, stderrTruncated);

  const durationMs = Date.now() - startedAt;
  if (result.error) {
    console.error(`✖ test:error file=${relative} duration_ms=${durationMs} error=${result.error.message}`);
    return { ok: false, file, durationMs, timedOut, error: result.error.message };
  }
  if (timedOut) {
    console.error(`✖ test:failed file=${relative} duration_ms=${durationMs} reason=timeout`);
    return { ok: false, file, durationMs, timedOut: true };
  }
  if (result.signal) {
    console.error(`✖ test:failed file=${relative} duration_ms=${durationMs} signal=${result.signal}`);
    return { ok: false, file, durationMs, signal: result.signal };
  }
  if (result.code !== 0) {
    console.error(`✖ test:failed file=${relative} duration_ms=${durationMs} exit_code=${result.code}`);
    return { ok: false, file, durationMs, code: result.code };
  }

  console.log(`✔ test:file ${relative} duration_ms=${durationMs}`);
  return { ok: true, file, durationMs };
}

function appendBounded(current, chunk) {
  const next = current + String(chunk);
  if (next.length <= MAX_CAPTURED_OUTPUT_CHARS) {
    return { value: next, truncated: false };
  }
  return {
    value: next.slice(0, MAX_CAPTURED_OUTPUT_CHARS),
    truncated: true,
  };
}

function flushCapturedOutput(stdout, stderr, stdoutTruncated, stderrTruncated) {
  if (stdout) process.stdout.write(stdout);
  if (stdoutTruncated) {
    process.stdout.write(`\n[test-runner] stdout truncated at ${MAX_CAPTURED_OUTPUT_CHARS} characters\n`);
  }
  if (stderr) process.stderr.write(stderr);
  if (stderrTruncated) {
    process.stderr.write(`\n[test-runner] stderr truncated at ${MAX_CAPTURED_OUTPUT_CHARS} characters\n`);
  }
}

async function runTogether(files, nodeTestArgs) {
  const tsxCli = require.resolve('tsx/cli');
  const child = spawn(process.execPath, [tsxCli, '--test', ...nodeTestArgs, ...files], {
    stdio: 'inherit',
    env: defaultEnv(),
  });
  return new Promise((resolve) => {
    child.on('error', error => {
      console.error(error);
      resolve(1);
    });
    child.on('exit', (code, signal) => {
      if (signal) {
        console.error(`Test process exited with signal ${signal}`);
        resolve(1);
        return;
      }
      resolve(code ?? 1);
    });
  });
}

const allTestFiles = collectTestFiles(testRoot);
const options = parseArgs(process.argv.slice(2));

if (options.listLanes) {
  printLaneSummary(allTestFiles);
  process.exit(0);
}

if (allTestFiles.length === 0) {
  console.error('No test files found under tests/**/*.test.ts');
  process.exit(1);
}

let testFiles;
try {
  testFiles = options.explicitFiles.length ? options.explicitFiles : selectTestFiles(allTestFiles, options.lanes);
} catch (error) {
  console.error(error.message);
  console.error('Available lanes: fast, dashboard, state, swebench, e2e, all');
  process.exit(1);
}

if (testFiles.length === 0) {
  console.error(`No test files selected for lane(s): ${options.lanes.join(',')}`);
  process.exit(1);
}

const nodeTestArgs = normalizeNodeTestArgs(options.nodeTestArgs);
console.log(`test_runner: lanes=${options.lanes.join(',')} files=${testFiles.length} timeout_ms=${options.timeoutMs} mode=${options.runTogether ? 'together' : 'per-file'}`);

if (options.runTogether) {
  process.exit(await runTogether(testFiles, nodeTestArgs));
}

const results = [];
for (const file of testFiles) {
  results.push(await runTestFile(file, nodeTestArgs, options.timeoutMs));
}

const failed = results.filter(result => !result.ok);
const totalMs = results.reduce((sum, result) => sum + result.durationMs, 0);
console.log(`test_runner: status=${failed.length ? 'fail' : 'pass'} files=${results.length} failed=${failed.length} total_file_ms=${totalMs}`);
if (failed.length) {
  console.error('failing_or_timed_out_files:');
  for (const result of failed) {
    console.error(`- ${path.relative(process.cwd(), result.file)} duration_ms=${result.durationMs}${result.timedOut ? ' timeout=true' : ''}`);
  }
  process.exit(1);
}
