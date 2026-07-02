#!/usr/bin/env node

import 'dotenv/config';
import { mkdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';

const projectRoot = process.cwd();
const dataRoot = process.env.XIAOBA_DOCKER_DATA_ROOT || 'D:\\XiaoBaData';

mkdirSync(path.join(dataRoot, 'redis'), { recursive: true });
mkdirSync(path.join(dataRoot, 'mysql'), { recursive: true });

const result = spawnSync(
  'docker',
  ['compose', '-f', 'compose.state-backends.yml', 'up', '-d', '--wait'],
  {
    cwd: projectRoot,
    env: {
      ...process.env,
      XIAOBA_DOCKER_DATA_ROOT: dataRoot.replace(/\\/g, '/'),
    },
    encoding: 'utf-8',
    stdio: 'inherit',
  },
);

if (result.error) {
  console.error(`state_backends_up: status=fail error=${result.error.message}`);
  process.exit(1);
}
if (result.status !== 0) {
  console.error(`state_backends_up: status=fail exit_code=${result.status}`);
  process.exit(result.status || 1);
}

console.log(`state_backends_up: status=pass data_root=${dataRoot}`);
