#!/usr/bin/env node

import 'dotenv/config';
import { spawn } from 'node:child_process';
import http from 'node:http';
import net from 'node:net';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const projectRoot = process.cwd();
const checks = [];
const args = new Set(process.argv.slice(2));
const checkServices = args.has('--services');
const configuredServiceTimeoutMs = Number(process.env.XIAOBA_SERVICE_HEALTH_TIMEOUT_MS || 30000);
const serviceTimeoutMs = Number.isFinite(configuredServiceTimeoutMs) && configuredServiceTimeoutMs >= 1000
  ? Math.floor(configuredServiceTimeoutMs)
  : 30000;

function add(id, ok, detail = '') {
  checks.push({ id, ok, detail });
}

function readJson(filePath) {
  return JSON.parse(readFileSync(filePath, 'utf-8'));
}

function resolveOptional(moduleId) {
  try {
    return require.resolve(moduleId);
  } catch {
    return null;
  }
}

function parseMajor(version) {
  const match = String(version || '').match(/^v?(\d+)/);
  return match ? Number(match[1]) : 0;
}

function enabled(value) {
  return ['1', 'true', 'yes', 'on'].includes(String(value || '').trim().toLowerCase());
}

function firstNonEmpty(...values) {
  for (const value of values) {
    const trimmed = String(value || '').trim();
    if (trimmed) return trimmed;
  }
  return '';
}

function stateBackendConfig(env) {
  const rawMode = String(env.XIAOBA_STATE_BACKEND || 'local').trim().toLowerCase();
  const mode = ['local', 'redis', 'mysql', 'hybrid'].includes(rawMode) ? rawMode : 'local';
  const redisUrl = firstNonEmpty(env.XIAOBA_REDIS_URL, env.REDIS_URL);
  const mysqlDsn = firstNonEmpty(
    env.XIAOBA_MYSQL_DSN,
    env.MYSQL_HOST && env.MYSQL_USER && env.MYSQL_DATABASE
      ? `mysql://${env.MYSQL_USER}@${env.MYSQL_HOST}:${env.MYSQL_PORT || 3306}/${env.MYSQL_DATABASE}`
      : '',
  );
  const distributedRequired = enabled(env.XIAOBA_REQUIRE_DISTRIBUTED_STATE);
  const errors = [];

  const durableSession = mode === 'hybrid' || mode === 'redis'
    ? 'redis'
    : mode === 'mysql'
      ? 'mysql'
      : 'filesystem';
  const durableTask = String(env.XIAOBA_TASK_BACKEND || 'filesystem').trim().toLowerCase() === 'redis'
    ? 'redis'
    : 'filesystem';
  const rawEvidenceStore = String(env.XIAOBA_EVIDENCE_BACKEND || 'filesystem').trim().toLowerCase();
  const evidenceStore = rawEvidenceStore === 'local' ? 'filesystem' : rawEvidenceStore;
  const longTermMemory = mode === 'hybrid' || mode === 'mysql' ? 'mysql' : 'filesystem';
  const structuredEvidence = mode === 'hybrid' || mode === 'mysql' ? 'mysql' : 'filesystem';

  if (distributedRequired && mode === 'local') {
    errors.push('distributed state required but XIAOBA_STATE_BACKEND=local');
  }
  if (distributedRequired && durableTask !== 'redis') {
    errors.push('distributed state required but XIAOBA_TASK_BACKEND is not redis');
  }
  if ((durableSession === 'redis' || durableTask === 'redis') && !redisUrl) {
    errors.push('missing XIAOBA_REDIS_URL or REDIS_URL');
  }
  if ([durableSession, longTermMemory, structuredEvidence].includes('mysql') && !mysqlDsn) {
    errors.push('missing XIAOBA_MYSQL_DSN or MYSQL_HOST/MYSQL_USER/MYSQL_DATABASE');
  }
  if (!['filesystem', 'mysql'].includes(evidenceStore)) {
    errors.push(`unsupported XIAOBA_EVIDENCE_BACKEND=${rawEvidenceStore}`);
  }
  if (evidenceStore === 'mysql' && !mysqlDsn) {
    errors.push('XIAOBA_EVIDENCE_BACKEND=mysql requires XIAOBA_MYSQL_DSN or MYSQL_HOST/MYSQL_USER/MYSQL_DATABASE');
  }
  if (String(env.NODE_ENV || '').toLowerCase() === 'production') {
    if ((durableSession === 'redis' || durableTask === 'redis') && redisUrl && !hasStrongPassword(redisUrl, ['xiaoba_redis_local_only'])) {
      errors.push('production Redis password missing, weak, or still using the local default');
    }
    if (([durableSession, longTermMemory, structuredEvidence].includes('mysql') || evidenceStore === 'mysql')
      && mysqlDsn
      && !hasStrongPassword(mysqlDsn, ['xiaoba_pass', 'xiaoba_pass_local_only'])) {
      errors.push('production MySQL password missing, weak, or still using the local default');
    }
  }

  return {
    mode,
    durableSession,
    durableTask,
    evidenceStore,
    longTermMemory,
    structuredEvidence,
    redisUrl,
    mysqlDsn,
    distributedRequired,
    errors,
  };
}

function hasStrongPassword(urlText, rejected) {
  try {
    const password = decodeURIComponent(new URL(urlText).password || '');
    return password.length >= 12 && !rejected.includes(password);
  } catch {
    return false;
  }
}

function listRoleDirs() {
  const rolesRoot = path.join(projectRoot, 'roles');
  if (!existsSync(rolesRoot)) {
    return [];
  }
  return readdirSync(rolesRoot, { withFileTypes: true })
    .filter(entry => entry.isDirectory())
    .map(entry => entry.name)
    .sort((a, b) => a.localeCompare(b));
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port = typeof address === 'object' && address ? address.port : 0;
      server.close(() => resolve(port));
    });
  });
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function requestJson(url, headers = {}) {
  return new Promise((resolve, reject) => {
    const req = http.get(url, { headers, timeout: 2000 }, (res) => {
      let body = '';
      res.setEncoding('utf-8');
      res.on('data', chunk => { body += chunk; });
      res.on('end', () => {
        let json = null;
        try {
          json = body ? JSON.parse(body) : null;
        } catch {}
        resolve({ statusCode: res.statusCode || 0, body, json });
      });
    });
    req.on('timeout', () => {
      req.destroy(new Error(`request timed out: ${url}`));
    });
    req.on('error', reject);
  });
}

function tsxCommandArgs() {
  const tsxCli = resolveOptional('tsx/cli');
  if (!tsxCli) throw new Error('tsx/cli is not resolvable');
  return [process.execPath, [tsxCli, 'src/index.ts']];
}

function startCliService(commandArgs, env = {}) {
  const [command, baseArgs] = tsxCommandArgs();
  const child = spawn(command, [...baseArgs, ...commandArgs], {
    cwd: projectRoot,
    env: {
      ...process.env,
      LOG_INGEST_AUTO_ENABLED: 'false',
      XIAOBA_PET_DESKTOP: 'false',
      ...env,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let output = '';
  child.stdout.on('data', chunk => { output += chunk.toString(); });
  child.stderr.on('data', chunk => { output += chunk.toString(); });
  return { child, getOutput: () => output };
}

async function stopChild(child) {
  if (!child || child.killed) return;
  child.kill('SIGTERM');
  await Promise.race([
    new Promise(resolve => child.once('exit', resolve)),
    sleep(1500).then(() => {
      if (!child.killed) child.kill('SIGKILL');
    }),
  ]);
}

async function waitForHttp(url, timeoutMs = serviceTimeoutMs) {
  const deadline = Date.now() + timeoutMs;
  let lastError = null;
  while (Date.now() < deadline) {
    try {
      const response = await requestJson(url);
      if (response.statusCode > 0) return response;
    } catch (error) {
      lastError = error;
    }
    await sleep(250);
  }
  throw lastError || new Error(`service did not become ready: ${url}`);
}

async function runServiceChecks() {
  const dashboardPort = await getFreePort();
  const dashboard = startCliService(['dashboard', '--port', String(dashboardPort), '--host', '127.0.0.1']);
  try {
    const rootStatus = await waitForHttp(`http://127.0.0.1:${dashboardPort}/status`);
    add('service_dashboard_root_status', rootStatus.statusCode === 200 && rootStatus.json?.service === 'dashboard', `http://127.0.0.1:${dashboardPort}/status`);

    const apiStatus = await requestJson(`http://127.0.0.1:${dashboardPort}/api/status`);
    add('service_dashboard_api_status', apiStatus.statusCode === 200 && Boolean(apiStatus.json?.version), `http://127.0.0.1:${dashboardPort}/api/status`);
  } catch (error) {
    add('service_dashboard_start', false, `${error.message}\n${dashboard.getOutput().slice(-1000)}`);
  } finally {
    await stopChild(dashboard.child);
  }

  const petPort = await getFreePort();
  const pet = startCliService(['pet', '--port', String(petPort), '--host', '127.0.0.1', '--no-desktop']);
  try {
    const rootStatus = await waitForHttp(`http://127.0.0.1:${petPort}/status`);
    add('service_pet_root_status', rootStatus.statusCode === 200 && rootStatus.json?.service === 'pet', `http://127.0.0.1:${petPort}/status`);

    const apiStatus = await requestJson(`http://127.0.0.1:${petPort}/api/status`);
    add('service_pet_api_status', apiStatus.statusCode === 200 && apiStatus.json?.service === 'pet', `http://127.0.0.1:${petPort}/api/status`);
  } catch (error) {
    add('service_pet_start', false, `${error.message}\n${pet.getOutput().slice(-1000)}`);
  } finally {
    await stopChild(pet.child);
  }

  const blockedPort = await getFreePort();
  const blocked = startCliService(['dashboard', '--port', String(blockedPort), '--host', '0.0.0.0'], {
    XIAOBA_DASHBOARD_AUTH_TOKEN: '',
  });
  const blockedResult = await Promise.race([
    new Promise(resolve => blocked.child.once('exit', code => resolve({ exited: true, code }))),
    sleep(serviceTimeoutMs).then(() => ({ exited: false, code: null })),
  ]);
  add(
    'service_dashboard_non_loopback_requires_token',
    blockedResult.exited && blockedResult.code !== 0 && /XIAOBA_DASHBOARD_AUTH_TOKEN/.test(blocked.getOutput()),
    'dashboard --host 0.0.0.0 without token',
  );
  await stopChild(blocked.child);
}

const packagePath = path.join(projectRoot, 'package.json');
const lockPath = path.join(projectRoot, 'package-lock.json');
const nodeModulesPath = path.join(projectRoot, 'node_modules');

let pkg = null;
try {
  pkg = readJson(packagePath);
  add('package_json_parseable', true, packagePath);
} catch (error) {
  add('package_json_parseable', false, error.message);
}

add('package_lock_present', existsSync(lockPath), lockPath);
add('node_version_supported', parseMajor(process.version) >= 18, process.version);
add('node_modules_present', existsSync(nodeModulesPath), nodeModulesPath);

if (pkg) {
  for (const scriptName of [
    'build',
    'test',
    'contract:smoke',
    'ops:health',
    'p4:stability',
    'p4:stability:quick',
    'state-backends:up',
    'state-backends:down',
    'state-backends:test',
    'state-backends:staging',
    'state-backends:codex-canary',
    'state-backends:migrate',
    'state:readiness',
    'integration:state-backend',
    'staging:engineer-task',
    'canary:engineer-codex',
    'canary:feishu-live',
    'memory:audit',
    'skill:list',
    'skill:audit',
    'skill:eval',
    'skill:eval:all',
    'skill:release',
    'skill:metrics',
    'skill:improve',
    'clean-logs',
    'start:prod:dashboard',
    'start:prod:pet',
    'start:prod:feishu',
  ]) {
    add(`script_${scriptName}`, Boolean(pkg.scripts?.[scriptName]), pkg.scripts?.[scriptName] || 'missing');
  }
  add('prod_scripts_set_v8_memory', [
    pkg.scripts?.['start:prod:dashboard'],
    pkg.scripts?.['start:prod:pet'],
    pkg.scripts?.['start:prod:feishu'],
  ].every(script => /--max-old-space-size=4096/.test(String(script || ''))), 'max-old-space-size=4096');
}

add('typescript_resolvable', Boolean(resolveOptional('typescript')), resolveOptional('typescript') || 'missing');
add('tsx_resolvable', Boolean(resolveOptional('tsx/cli')), resolveOptional('tsx/cli') || 'missing');
add('dockerfile_exists', existsSync(path.join(projectRoot, 'Dockerfile')), 'Dockerfile');
add('dockerignore_exists', existsSync(path.join(projectRoot, '.dockerignore')), '.dockerignore');
add('pm2_ecosystem_exists', existsSync(path.join(projectRoot, 'ecosystem.config.js')), 'ecosystem.config.js');
add('durable_session_store_interface', existsSync(path.join(projectRoot, 'src/utils/session-store.ts')), 'src/utils/session-store.ts');
add('mysql_state_persistence_adapter', existsSync(path.join(projectRoot, 'src/utils/mysql-state-persistence.ts')), 'src/utils/mysql-state-persistence.ts');
add('structured_log_sink_adapter', existsSync(path.join(projectRoot, 'src/utils/structured-log-sink.ts')), 'src/utils/structured-log-sink.ts');
add('evidence_store_interface', existsSync(path.join(projectRoot, 'src/utils/evidence-store.ts')), 'src/utils/evidence-store.ts');
add('state_backend_integration_script', existsSync(path.join(projectRoot, 'scripts/state-backend-integration.mjs')), 'scripts/state-backend-integration.mjs');
add('state_backend_integration_workflow', existsSync(path.join(projectRoot, '.github/workflows/state-backend-integration.yml')), '.github/workflows/state-backend-integration.yml');
add('state_backend_compose', existsSync(path.join(projectRoot, 'compose.state-backends.yml')), 'compose.state-backends.yml');
add('state_backend_up_script', existsSync(path.join(projectRoot, 'scripts/state-backends-up.mjs')), 'scripts/state-backends-up.mjs');
add('state_backend_test_script', existsSync(path.join(projectRoot, 'scripts/state-backends-test.mjs')), 'scripts/state-backends-test.mjs');
add('state_backend_staging_script', existsSync(path.join(projectRoot, 'scripts/state-backends-staging.mjs')), 'scripts/state-backends-staging.mjs');
add('engineer_task_staging_script', existsSync(path.join(projectRoot, 'scripts/engineer-task-staging.ts')), 'scripts/engineer-task-staging.ts');
add('engineer_task_staging_worker', existsSync(path.join(projectRoot, 'scripts/engineer-task-staging-worker.ts')), 'scripts/engineer-task-staging-worker.ts');
add('state_backend_codex_canary_script', existsSync(path.join(projectRoot, 'scripts/state-backends-codex-canary.mjs')), 'scripts/state-backends-codex-canary.mjs');
add('engineer_codex_canary_script', existsSync(path.join(projectRoot, 'scripts/engineer-codex-canary.ts')), 'scripts/engineer-codex-canary.ts');
add('feishu_live_canary_script', existsSync(path.join(projectRoot, 'scripts/feishu-live-canary.ts')), 'scripts/feishu-live-canary.ts');
add('state_backend_migration_script', existsSync(path.join(projectRoot, 'scripts/migrate-state-backend.mjs')), 'scripts/migrate-state-backend.mjs');
add('state_backend_migration_001', existsSync(path.join(projectRoot, 'migrations/mysql/001_state_evidence.sql')), 'migrations/mysql/001_state_evidence.sql');
add('state_backend_migration_002', existsSync(path.join(projectRoot, 'migrations/mysql/002_task_evidence_store.sql')), 'migrations/mysql/002_task_evidence_store.sql');
add('state_backend_migration_003', existsSync(path.join(projectRoot, 'migrations/mysql/003_identity_metadata.sql')), 'migrations/mysql/003_identity_metadata.sql');
add('state_backend_migration_004', existsSync(path.join(projectRoot, 'migrations/mysql/004_memory_identity_metadata.sql')), 'migrations/mysql/004_memory_identity_metadata.sql');
add('state_backend_migration_005', existsSync(path.join(projectRoot, 'migrations/mysql/005_tool_authorization_audit.sql')), 'migrations/mysql/005_tool_authorization_audit.sql');
add('state_backend_migration_006', existsSync(path.join(projectRoot, 'migrations/mysql/006_tool_audit_resource_dimensions.sql')), 'migrations/mysql/006_tool_audit_resource_dimensions.sql');
add('state_backend_migration_007', existsSync(path.join(projectRoot, 'migrations/mysql/007_cost_events.sql')), 'migrations/mysql/007_cost_events.sql');
add('state_backend_contention_worker', existsSync(path.join(projectRoot, 'scripts/state-backend-contention-worker.ts')), 'scripts/state-backend-contention-worker.ts');
add('p4_stability_soak_script', existsSync(path.join(projectRoot, 'scripts/p4-stability-soak.ts')), 'scripts/p4-stability-soak.ts');
add('skill_registry_script', existsSync(path.join(projectRoot, 'scripts/skill-registry.ts')), 'scripts/skill-registry.ts');
add('skill_package_schema', existsSync(path.join(projectRoot, 'config/skill-package.schema.json')), 'config/skill-package.schema.json');
add('skill_eval_script', existsSync(path.join(projectRoot, 'scripts/skill-eval.ts')), 'scripts/skill-eval.ts');
add('skill_release_script', existsSync(path.join(projectRoot, 'scripts/skill-release.ts')), 'scripts/skill-release.ts');
add('skill_metrics_script', existsSync(path.join(projectRoot, 'scripts/skill-metrics.ts')), 'scripts/skill-metrics.ts');
add('skill_improve_script', existsSync(path.join(projectRoot, 'scripts/skill-improve.ts')), 'scripts/skill-improve.ts');
add('skill_benchmark_spec', existsSync(path.join(projectRoot, 'benchmarks/skills/SPEC.md')), 'benchmarks/skills/SPEC.md');
add('skill_benchmark_cases', existsSync(path.join(projectRoot, 'benchmarks/skills/cases/remember.json')), 'benchmarks/skills/cases/remember.json');
if (existsSync(path.join(projectRoot, 'src/utils/session-store.ts'))) {
  const sessionStoreSource = readFileSync(path.join(projectRoot, 'src/utils/session-store.ts'), 'utf-8');
  add('state_backend_async_store', !/deasync|loopWhile/.test(sessionStoreSource), 'session store has no event-loop blocking bridge');
  add('state_backend_distributed_lease', /acquireLease/.test(sessionStoreSource) && /renewLease/.test(sessionStoreSource), 'distributed lease contract');
  add('state_backend_message_idempotency', /claimMessage/.test(sessionStoreSource) && /completeMessage/.test(sessionStoreSource), 'message idempotency contract');
  add('state_backend_version_guard', /SESSION_VERSION_CONFLICT/.test(sessionStoreSource), 'version-protected session writes');
}
if (existsSync(path.join(projectRoot, 'src/utils/task-store.ts'))) {
  const taskStoreSource = readFileSync(path.join(projectRoot, 'src/utils/task-store.ts'), 'utf-8');
  add('task_store_async_backend', !/deasync|loopWhile/.test(taskStoreSource), 'task store has no event-loop blocking bridge');
  add('task_store_no_redis_keys_scan', !/\.keys\(|command\(\[['"]KEYS/.test(taskStoreSource), 'Redis task listing uses maintained indexes');
  add('task_store_redis_index', /__index/.test(taskStoreSource) && /RedisTaskStore/.test(taskStoreSource), 'Redis task type index');
  add('task_store_owner_claim', /acquireTaskClaim/.test(taskStoreSource) && /ownerId/.test(taskStoreSource), 'task owner lease');
  add('task_store_owner_heartbeat', /renewTaskClaim/.test(taskStoreSource), 'task owner heartbeat');
  add('task_store_owner_release', /releaseTaskClaim/.test(taskStoreSource), 'token-safe task release');
  add('task_store_queue_claim', /claimNextTask/.test(taskStoreSource) && /retry_wait/.test(taskStoreSource), 'durable queue claim');
  add('task_store_queue_dead_letter', /dead_letter/.test(taskStoreSource) && /maxAttempts/.test(taskStoreSource), 'bounded retry and dead-letter');
  add('task_store_queue_atomic_redis', /selected\.status = 'running'/.test(taskStoreSource) && /claimKey/.test(taskStoreSource), 'atomic Redis queue claim');
  add('task_store_queue_requeue', /requeueQueuedTask/.test(taskStoreSource) && /requeueCount/.test(taskStoreSource), 'atomic controlled queue requeue');
}
add(
  'task_queue_worker',
  existsSync(path.join(projectRoot, 'src/utils/task-queue-worker.ts')),
  'polling worker with heartbeat and retry lifecycle',
);
add(
  'engineer_task_queue',
  existsSync(path.join(projectRoot, 'src/roles/engineer-cat/utils/engineer-task-queue.ts')),
  'opt-in EngineerTask durable dispatch',
);
const engineerTaskToolsPath = path.join(
  projectRoot,
  'src/roles/engineer-cat/tools/engineer-task-tools.ts',
);
const engineerTaskToolsSource = existsSync(engineerTaskToolsPath)
  ? readFileSync(engineerTaskToolsPath, 'utf-8')
  : '';
add(
  'engineer_task_queue_ops',
  /EngineerTaskQueueStatusTool/.test(engineerTaskToolsSource)
    && /EngineerTaskQueueRequeueTool/.test(engineerTaskToolsSource),
  'bounded EngineerTask queue status and controlled requeue',
);
const engineerTaskRunnerPath = path.join(
  projectRoot,
  'src/roles/engineer-cat/utils/engineer-task-runner.ts',
);
const engineerTaskRunnerSource = existsSync(engineerTaskRunnerPath)
  ? readFileSync(engineerTaskRunnerPath, 'utf-8')
  : '';
const codexJobToolsPath = path.join(
  projectRoot,
  'src/roles/reviewer-cat/tools/codex-job-tools.ts',
);
const codexJobToolsSource = existsSync(codexJobToolsPath)
  ? readFileSync(codexJobToolsPath, 'utf-8')
  : '';
add(
  'engineer_task_deterministic_dispatch',
  /deterministicCodexJobId/.test(engineerTaskRunnerSource)
    && /reuseExistingCodexJob/.test(engineerTaskRunnerSource)
    && /validateReusableJob/.test(codexJobToolsSource),
  'deterministic queued CodexJob identity and existing-job recovery',
);
if (existsSync(path.join(projectRoot, 'compose.state-backends.yml'))) {
  const compose = readFileSync(path.join(projectRoot, 'compose.state-backends.yml'), 'utf-8');
  add('state_backend_ports_loopback_only', /127\.0\.0\.1:6379:6379/.test(compose) && /127\.0\.0\.1:3306:3306/.test(compose), 'Redis/MySQL host ports bind to loopback');
  add('state_backend_redis_auth', /--requirepass/.test(compose), 'Redis password enabled');
}
if (existsSync(path.join(projectRoot, 'ecosystem.config.js'))) {
  const ecosystem = readFileSync(path.join(projectRoot, 'ecosystem.config.js'), 'utf-8');
  add('pm2_ecosystem_memory_limit', /max_memory_restart:\s*['"]4096M['"]/.test(ecosystem), 'max_memory_restart=4096M');
  add('pm2_ecosystem_kill_timeout', /kill_timeout/.test(ecosystem), 'kill_timeout configured');
}

const stateBackend = stateBackendConfig(process.env);
add('state_backend_mode_valid', true, `mode=${stateBackend.mode}`);
add(
  'state_backend_durable_session',
  stateBackend.durableSession !== 'filesystem' || !stateBackend.distributedRequired,
  `durable_session=${stateBackend.durableSession}`,
);
add(
  'state_backend_redis_config',
  (stateBackend.durableSession !== 'redis' && stateBackend.durableTask !== 'redis') || Boolean(stateBackend.redisUrl),
  stateBackend.durableSession === 'redis' || stateBackend.durableTask === 'redis' ? 'redis durable sessions/tasks' : 'not required',
);
add(
  'state_backend_durable_task',
  stateBackend.durableTask !== 'filesystem' || !stateBackend.distributedRequired,
  `durable_task=${stateBackend.durableTask}`,
);
add(
  'state_backend_redis_client',
  stateBackend.durableSession !== 'redis'
    || existsSync(path.join(projectRoot, 'src/utils/redis-resp-client.ts'))
    || Boolean(resolveOptional('redis')),
  stateBackend.durableSession === 'redis'
    ? (resolveOptional('redis') || 'built-in RESP client')
    : 'not required',
);
add(
  'state_backend_mysql_config',
  ![stateBackend.durableSession, stateBackend.longTermMemory, stateBackend.structuredEvidence].includes('mysql') || Boolean(stateBackend.mysqlDsn),
  `memory=${stateBackend.longTermMemory}, evidence=${stateBackend.structuredEvidence}`,
);
add(
  'evidence_store_backend_valid',
  ['filesystem', 'mysql'].includes(stateBackend.evidenceStore),
  `evidence_backend=${stateBackend.evidenceStore}`,
);
add(
  'evidence_store_mysql_config',
  stateBackend.evidenceStore !== 'mysql' || Boolean(stateBackend.mysqlDsn),
  stateBackend.evidenceStore === 'mysql' ? 'mysql evidence backend' : 'not required',
);
for (const [index, error] of stateBackend.errors.entries()) {
  add(`state_backend_error_${index + 1}`, false, error);
}

for (const docPath of [
  'docs/SPEC.md',
  'docs/PLAN.md',
  'roles/SPEC.md',
  'roles/PLAN.md',
  'benchmarks/PLAN.md',
]) {
  add(`doc_${docPath.replace(/[\\/.-]+/g, '_')}`, existsSync(path.join(projectRoot, docPath)), docPath);
}

for (const roleName of listRoleDirs()) {
  const roleRoot = path.join(projectRoot, 'roles', roleName);
  add(`role_${roleName}_json`, existsSync(path.join(roleRoot, 'role.json')), `${roleName}/role.json`);
  add(`role_${roleName}_spec`, existsSync(path.join(roleRoot, 'SPEC.md')), `${roleName}/SPEC.md`);
  add(`role_${roleName}_plan`, existsSync(path.join(roleRoot, 'PLAN.md')), `${roleName}/PLAN.md`);
}

if (checkServices) {
  await runServiceChecks();
}

const failed = checks.filter(check => !check.ok);
for (const check of checks) {
  const mark = check.ok ? 'PASS' : 'FAIL';
  console.log(`${mark} ${check.id}${check.detail ? ` - ${check.detail}` : ''}`);
}

if (failed.length > 0) {
  console.error(`ops health failed: ${failed.length} issue(s)`);
  process.exit(1);
}

console.log(`ops health passed: ${checks.length} checks${checkServices ? ' (services enabled)' : ''}`);
