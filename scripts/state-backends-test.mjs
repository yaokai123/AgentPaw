#!/usr/bin/env node

import 'dotenv/config';
import { spawnSync } from 'node:child_process';

const projectRoot = process.cwd();

runNodeScript('scripts/state-backends-up.mjs', process.env);
runNodeScript('scripts/state-backend-integration.mjs', {
  ...process.env,
  XIAOBA_STATE_BACKEND: 'hybrid',
  XIAOBA_STATE_INTEGRATION_REQUIRED: 'true',
  XIAOBA_REDIS_URL: redisUrlWithPassword(
    process.env.XIAOBA_REDIS_URL || 'redis://127.0.0.1:6379/0',
    process.env.XIAOBA_REDIS_PASSWORD || 'xiaoba_redis_local_only',
  ),
  XIAOBA_MYSQL_DSN: process.env.XIAOBA_MYSQL_DSN
    || 'mysql://xiaoba:xiaoba_pass@127.0.0.1:3306/xiaoba',
});

console.log('state_backends_test: status=pass');

function runNodeScript(scriptPath, env) {
  const result = spawnSync(process.execPath, [scriptPath], {
    cwd: projectRoot,
    env,
    encoding: 'utf-8',
    stdio: 'inherit',
  });
  if (result.error) {
    console.error(`state_backends_test: status=fail script=${scriptPath} error=${result.error.message}`);
    process.exit(1);
  }
  if (result.status !== 0) {
    console.error(`state_backends_test: status=fail script=${scriptPath} exit_code=${result.status}`);
    process.exit(result.status || 1);
  }
}

function redisUrlWithPassword(urlText, password) {
  const url = new URL(urlText);
  if (!url.password) url.password = password;
  return url.toString();
}
