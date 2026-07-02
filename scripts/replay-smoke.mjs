#!/usr/bin/env node

import path from 'node:path';
import {
  ensureRunDirs,
  loadCases,
  parseReplayArgs,
  relative,
  runVerifiers,
  writeDeterministicTrace,
  writeRunArtifacts,
} from './replay-core.mjs';

const projectRoot = process.cwd();

function main() {
  const args = parseReplayArgs(process.argv.slice(2), {
    projectRoot,
    defaultCases: path.join(projectRoot, 'benchmarks', 'smoke', 'cases'),
    defaultOutDir: 'replay-smoke',
    usage: 'Usage: node scripts/replay-smoke.mjs [--cases <dir>] [--out <dir>]',
  });
  const { traceDir } = ensureRunDirs(args.out);
  const cases = loadCases(args.cases, { mode: 'deterministic' });

  const caseResults = cases.map(testCase => {
    const tracePath = writeDeterministicTrace(testCase, traceDir);
    const verifiers = runVerifiers(testCase, tracePath);
    const failed = verifiers.filter(verifier => verifier.status !== 'pass');
    return {
      id: testCase.id,
      title: testCase.title,
      mode: testCase.mode,
      status: failed.length === 0 ? 'pass' : 'fail',
      trace: relative(projectRoot, tracePath),
      verifiers,
    };
  });

  const result = writeRunArtifacts({
    projectRoot,
    runId: args.runId,
    casesRoot: args.cases,
    out: args.out,
    caseResults,
    reportTitle: 'Replay Smoke Report',
    consolePrefix: 'replay_smoke',
  });

  if (result.status !== 'pass') process.exit(1);
}

try {
  main();
} catch (error) {
  console.error('replay_smoke: status=fail');
  console.error(`error=${error.message}`);
  process.exit(1);
}
