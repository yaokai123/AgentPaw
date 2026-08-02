#!/usr/bin/env node

import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';

const require = createRequire(import.meta.url);
const root = await fs.mkdtemp(path.join(os.tmpdir(), 'xiaoba-execution-run-replay-'));

try {
  const checkpoint = await runWorker('pause-for-approval');
  const resumed = await runWorker('approve-resume-verify', checkpoint.runId);
  const ok = checkpoint.status === 'paused'
    && checkpoint.approval?.status === 'pending'
    && resumed.status === 'succeeded'
    && resumed.verifierPassed === true
    && JSON.stringify(resumed.completedStepIds) === JSON.stringify(['read-proof', 'approval', 'write-contract-simulation']);
  console.log(`${ok ? 'PASS' : 'FAIL'} mysql_execution_run_approval_replay - runId=${checkpoint.runId}`);
  process.exitCode = ok ? 0 : 1;
} finally {
  await fs.rm(root, { recursive: true, force: true });
}

function runWorker(command, runId = '') {
  const tsxCli = require.resolve('tsx/cli');
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [tsxCli, 'scripts/execution-run-replay-worker.ts', command], {
      cwd: process.cwd(),
      env: { ...process.env, XIAOBA_EXECUTION_RUN_REPLAY_ROOT: root, ...(runId ? { XIAOBA_EXECUTION_RUN_REPLAY_ID: runId } : {}) },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error(`execution replay worker timed out: ${command}`));
    }, 15_000);
    child.stdout.on('data', chunk => { stdout += chunk.toString('utf8'); });
    child.stderr.on('data', chunk => { stderr += chunk.toString('utf8'); });
    child.on('error', error => { clearTimeout(timer); reject(error); });
    child.on('exit', code => {
      clearTimeout(timer);
      if (code !== 0) return reject(new Error(`execution replay worker failed: ${command} exit=${code}\n${stderr}`));
      try { resolve(JSON.parse(stdout.trim())); } catch (error) { reject(error); }
    });
  });
}
