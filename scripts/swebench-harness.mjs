import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const harnessDir = path.join(root, 'data', 'swebench', 'harness');
const runsDir = path.join(root, 'data', 'swebench', 'runs');
const dockerfile = path.join(root, 'benchmarks', 'swebench', 'controller.Dockerfile');
const image = 'xiaoba-swebench-harness:4.1.0-f7bbbb2';
const command = process.argv[2] || 'gold-smoke';

if (!fs.existsSync(path.join(harnessDir, 'pyproject.toml'))) {
  fail('official harness is missing; install it under data/swebench/harness first');
}
fs.mkdirSync(runsDir, { recursive: true });

if (command === 'build') {
  run('docker', [
    'build',
    '-f', dockerfile,
    '-t', image,
    harnessDir,
  ]);
  console.log(`swebench_harness_build: status=pass image=${image}`);
  process.exit(0);
}

if (command === 'gold-smoke') {
  ensureImage();
  run('docker', [
    'run', '--rm',
    '-v', '/var/run/docker.sock:/var/run/docker.sock',
    '-v', `${toDockerPath(runsDir)}:/work`,
    image,
    '--predictions_path', 'gold',
    '--max_workers', '1',
    '--instance_ids', 'sympy__sympy-20590',
    '--run_id', 'xiaoba-gold-smoke',
  ]);
  console.log(`swebench_gold_smoke: status=pass output=${path.relative(root, runsDir)}`);
  process.exit(0);
}

if (command === 'empty-pilot') {
  ensureImage();
  const runId = 'xiaoba-empty-pilot';
  const instanceIds = [
    'pallets__flask-4045',
    'psf__requests-863',
    'mwaskom__seaborn-2848',
  ];
  const predictionsPath = path.join(runsDir, 'empty-pilot-predictions.jsonl');
  fs.writeFileSync(
    predictionsPath,
    `${instanceIds.map(instanceId => JSON.stringify({
      instance_id: instanceId,
      model_name_or_path: 'xiaoba/empty-baseline',
      model_patch: '',
    })).join('\n')}\n`,
  );
  run('docker', [
    'run', '--rm',
    '-v', '/var/run/docker.sock:/var/run/docker.sock',
    '-v', `${toDockerPath(runsDir)}:/work`,
    image,
    '--dataset_name', 'SWE-bench/SWE-bench_Lite',
    '--predictions_path', path.basename(predictionsPath),
    '--max_workers', '1',
    '--instance_ids', ...instanceIds,
    '--run_id', runId,
  ]);
  console.log(`swebench_empty_pilot: status=pass output=${path.relative(root, runsDir)}`);
  process.exit(0);
}

fail(`unknown command: ${command}`);

function ensureImage() {
  const inspect = spawnSync('docker', ['image', 'inspect', image], {
    cwd: root,
    stdio: 'ignore',
    shell: false,
  });
  if (inspect.status !== 0) {
    run('docker', [
      'build',
      '-f', dockerfile,
      '-t', image,
      harnessDir,
    ]);
  }
}

function run(file, args) {
  const result = spawnSync(file, args, {
    cwd: root,
    stdio: 'inherit',
    shell: false,
  });
  if (result.error) {
    throw result.error;
  }
  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}

function toDockerPath(value) {
  return value.replace(/\\/g, '/');
}

function fail(message) {
  console.error(`swebench_harness: status=fail error=${message}`);
  process.exit(1);
}
