#!/usr/bin/env node

import 'dotenv/config';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const projectRoot = process.cwd();

runNode(process.execPath, ['scripts/state-backends-up.mjs'], process.env);

const redisUrl = redisUrlWithPassword(
  process.env.XIAOBA_REDIS_URL || 'redis://127.0.0.1:6379/0',
  process.env.XIAOBA_REDIS_PASSWORD || 'xiaoba_redis_local_only',
);
runNode(
  process.execPath,
  [require.resolve('tsx/cli'), 'scripts/engineer-task-staging.ts', '--required'],
  {
    ...process.env,
    XIAOBA_TASK_BACKEND: 'redis',
    XIAOBA_REDIS_URL: redisUrl,
    XIAOBA_ENGINEER_STAGING_REQUIRED: 'true',
  },
);

console.log('state_backends_staging: status=pass');

function runNode(command, args, env) {
  const result = spawnSync(command, args, {
    cwd: projectRoot,
    env,
    encoding: 'utf-8',
    stdio: 'inherit',
  });
  if (result.error) {
    console.error(`state_backends_staging: status=fail error=${result.error.message}`);
    process.exit(1);
  }
  if (result.status !== 0) {
    console.error(`state_backends_staging: status=fail exit_code=${result.status}`);
    process.exit(result.status || 1);
  }
}

function redisUrlWithPassword(urlText, password) {
  const url = new URL(urlText);
  if (!url.password) url.password = password;
  return url.toString();
}
