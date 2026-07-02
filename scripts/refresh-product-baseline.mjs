#!/usr/bin/env node

import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const projectRoot = process.cwd();
const supportedLanes = new Set(['quick', 'full']);

function usage() {
  return [
    'Usage: node scripts/refresh-product-baseline.mjs --lane <quick|full> [--baseline-out <path>] [--dry-run]',
    '',
    'Refreshes a committed product replay baseline only after the selected lane passes.',
  ].join('\n');
}

function parseArgs(argv) {
  const options = {
    lane: '',
    baselineOut: '',
    dryRun: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--lane') {
      options.lane = argv[++i] || '';
    } else if (arg === '--baseline-out') {
      options.baselineOut = argv[++i] || '';
    } else if (arg === '--dry-run') {
      options.dryRun = true;
    } else if (arg === '--help' || arg === '-h') {
      console.log(usage());
      process.exit(0);
    } else {
      throw new Error(`unknown argument: ${arg}`);
    }
  }

  if (!supportedLanes.has(options.lane)) {
    throw new Error(`--lane must be one of: ${Array.from(supportedLanes).join(', ')}`);
  }

  if (!options.baselineOut) {
    options.baselineOut = path.join(
      projectRoot,
      'benchmarks',
      'product',
      'baselines',
      `${options.lane}-scorecard.json`,
    );
  } else if (!path.isAbsolute(options.baselineOut)) {
    options.baselineOut = path.join(projectRoot, options.baselineOut);
  }

  return options;
}

function timestamp() {
  return new Date().toISOString().replace(/[:.]/g, '-');
}

function runReplay(lane) {
  const runId = `${timestamp()}-${lane}-baseline-refresh`;
  const outDir = path.join(projectRoot, 'data', 'replay-product-baseline-refresh', runId);
  mkdirSync(outDir, { recursive: true });

  const tsxCli = path.join(projectRoot, 'node_modules', 'tsx', 'dist', 'cli.mjs');
  if (!existsSync(tsxCli)) {
    throw new Error(`tsx CLI not found: ${tsxCli}`);
  }

  const result = spawnSync(
    process.execPath,
    [tsxCli, 'scripts/replay-product.ts', '--lane', lane, '--out', outDir],
    {
      cwd: projectRoot,
      encoding: 'utf-8',
      env: { ...process.env, FORCE_COLOR: '0' },
    },
  );

  if (result.status !== 0) {
    const detail = [result.stdout, result.stderr].filter(Boolean).join('\n').trim();
    throw new Error(`product replay failed for lane=${lane}${detail ? `\n${detail}` : ''}`);
  }

  const scorecardPath = path.join(outDir, 'scorecard.json');
  const scorecard = JSON.parse(readFileSync(scorecardPath, 'utf-8'));
  if (scorecard.status !== 'pass' || scorecard.decision !== 'pass') {
    throw new Error(`product replay did not pass: status=${scorecard.status} decision=${scorecard.decision}`);
  }

  return { outDir, scorecardPath, scorecard };
}

function normalizeVerifier(verifier) {
  return {
    id: verifier.id,
    status: verifier.status,
  };
}

function normalizeCase(entry) {
  return {
    id: entry.id,
    status: entry.status,
    verifiers: [...(entry.verifiers || [])]
      .map(normalizeVerifier)
      .sort((a, b) => a.id.localeCompare(b.id)),
  };
}

function normalizeBaseline(scorecard, lane) {
  const cases = [...(scorecard.cases || [])]
    .map(normalizeCase)
    .sort((a, b) => a.id.localeCompare(b.id));

  return {
    version: 1,
    runId: `product-baseline-${lane}-${new Date().toISOString().slice(0, 10)}`,
    lane,
    status: scorecard.status,
    decision: scorecard.decision,
    cases,
    summary: {
      total: cases.length,
      passed: cases.filter(entry => entry.status === 'pass').length,
      failed: cases.filter(entry => entry.status !== 'pass').length,
    },
  };
}

function main() {
  try {
    const options = parseArgs(process.argv.slice(2));
    const { outDir, scorecardPath, scorecard } = runReplay(options.lane);
    const baseline = normalizeBaseline(scorecard, options.lane);

    if (!options.dryRun) {
      mkdirSync(path.dirname(options.baselineOut), { recursive: true });
      writeFileSync(options.baselineOut, `${JSON.stringify(baseline, null, 2)}\n`);
    }

    console.log('refresh_product_baseline: status=pass');
    console.log(`lane=${options.lane}`);
    console.log(`cases=${baseline.summary.total}`);
    console.log(`baseline=${path.relative(projectRoot, options.baselineOut).replace(/\\/g, '/')}`);
    console.log(`source_scorecard=${path.relative(projectRoot, scorecardPath).replace(/\\/g, '/')}`);
    console.log(`run_dir=${path.relative(projectRoot, outDir).replace(/\\/g, '/')}`);
    if (options.dryRun) {
      console.log('dry_run=yes');
    }
  } catch (error) {
    console.error('refresh_product_baseline: status=fail');
    console.error(error instanceof Error ? error.message : String(error));
    console.error(usage());
    process.exit(1);
  }
}

main();
