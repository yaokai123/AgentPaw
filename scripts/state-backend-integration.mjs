#!/usr/bin/env node

import 'dotenv/config';
import net from 'node:net';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { applyMysqlMigrations } from './lib/mysql-migrations.mjs';

const require = createRequire(import.meta.url);
const args = new Set(process.argv.slice(2));
const required = args.has('--required') || enabled(process.env.XIAOBA_STATE_INTEGRATION_REQUIRED);
const enabledByEnv = enabled(process.env.XIAOBA_STATE_INTEGRATION_ENABLED);
const mode = normalizeMode(process.env.XIAOBA_STATE_BACKEND || 'hybrid');
const redisUrl = firstNonEmpty(process.env.XIAOBA_REDIS_URL, process.env.REDIS_URL);
const mysqlDsn = firstNonEmpty(process.env.XIAOBA_MYSQL_DSN, buildMysqlDsn(process.env));
const runId = `state-integration-${Date.now()}-${randomUUID().slice(0, 8)}`;

const checks = [];

function add(id, ok, detail = '') {
  checks.push({ id, ok, detail });
}

async function main() {
  if (!required && !enabledByEnv) {
    console.log('state_backend_integration: status=skipped');
    console.log('reason=set XIAOBA_STATE_INTEGRATION_ENABLED=true or pass --required to run live Redis/MySQL checks');
    return;
  }

  try {
    if (mode === 'redis' || mode === 'hybrid') {
      if (!redisUrl) {
        add('redis_url_configured', false, 'missing XIAOBA_REDIS_URL or REDIS_URL');
      } else {
        await runRedisCheck(redisUrl);
        await runRedisContentionCheck(redisUrl);
      }
    } else {
      add('redis_not_required', true, `mode=${mode}`);
    }

    if (mode === 'mysql' || mode === 'hybrid') {
      if (!mysqlDsn) {
        add('mysql_dsn_configured', false, 'missing XIAOBA_MYSQL_DSN or MYSQL_HOST/MYSQL_USER/MYSQL_DATABASE');
      } else {
        await runMysqlCheck(mysqlDsn);
      }
    } else {
      add('mysql_not_required', true, `mode=${mode}`);
    }
  } catch (error) {
    add('state_backend_integration_unhandled_error', false, error?.stack || String(error));
  }

  for (const check of checks) {
    const mark = check.ok ? 'PASS' : 'FAIL';
    console.log(`${mark} ${check.id}${check.detail ? ` - ${check.detail}` : ''}`);
  }

  const failed = checks.filter(check => !check.ok);
  if (failed.length > 0) {
    console.error(`state_backend_integration: status=fail checks=${checks.length} failed=${failed.length}`);
    process.exitCode = 1;
    return;
  }

  console.log(`state_backend_integration: status=pass mode=${mode} checks=${checks.length}`);
}

async function runRedisContentionCheck(urlText) {
  const sessionKey = `integration:contention:${runId}`;
  const messageId = `message:${runId}`;
  const taskId = `task-${runId}`;
  const queueName = `queue-${runId}`;
  const holder = spawnWorker('hold-lease', urlText, sessionKey, messageId);
  try {
    const held = await holder.nextJson();
    add('redis_two_process_lease_holder', held.event === 'lease_acquire' && held.ok === true, JSON.stringify(held));

    const contender = spawnWorker('try-lease', urlText, sessionKey, messageId);
    const contested = await contender.nextJson();
    await contender.done();
    add(
      'redis_two_process_lease_conflict',
      contested.event === 'lease_try' && contested.acquired === false,
      JSON.stringify(contested),
    );

    await holder.done();

    const first = spawnWorker('claim-message', urlText, sessionKey, messageId);
    const firstClaim = await first.nextJson();
    await first.done();
    add(
      'redis_two_process_message_claim_first',
      firstClaim.event === 'message_claim' && firstClaim.status === 'claimed',
      JSON.stringify(firstClaim),
    );

    const second = spawnWorker('claim-message', urlText, sessionKey, messageId);
    const secondClaim = await second.nextJson();
    await second.done();
    add(
      'redis_two_process_message_idempotency',
      secondClaim.event === 'message_claim'
        && secondClaim.status === 'completed'
        && secondClaim.result === 'worker-result',
      JSON.stringify(secondClaim),
    );

    const writer = spawnWorker('save-task', urlText, sessionKey, messageId, taskId);
    const savedTask = await writer.nextJson();
    await writer.done();
    add('redis_task_cross_process_save', savedTask.event === 'task_save' && savedTask.ok === true, JSON.stringify(savedTask));

    const reader = spawnWorker('read-task', urlText, sessionKey, messageId, taskId);
    const readTask = await reader.nextJson();
    await reader.done();
    add(
      'redis_task_cross_process_restore',
      readTask.event === 'task_read' && readTask.loaded === true && readTask.listed === true,
      JSON.stringify(readTask),
    );

    const deleter = spawnWorker('delete-task', urlText, sessionKey, messageId, taskId);
    const deletedTask = await deleter.nextJson();
    await deleter.done();
    add(
      'redis_task_cross_process_delete',
      deletedTask.event === 'task_delete' && deletedTask.deleted === true,
      JSON.stringify(deletedTask),
    );

    const claimHolder = spawnWorker('hold-task-claim', urlText, sessionKey, messageId, taskId, {
      XIAOBA_CONTENTION_OWNER_ID: 'owner-a',
      XIAOBA_CONTENTION_CLAIM_TTL_MS: '1200',
      XIAOBA_CONTENTION_HOLD_MS: '400',
    });
    const heldClaim = await claimHolder.nextJson();
    add(
      'redis_task_claim_holder',
      heldClaim.event === 'task_claim_acquire' && heldClaim.acquired === true,
      JSON.stringify(heldClaim),
    );

    const blockedOwner = spawnWorker('try-task-claim', urlText, sessionKey, messageId, taskId, {
      XIAOBA_CONTENTION_OWNER_ID: 'owner-b',
      XIAOBA_CONTENTION_CLAIM_TTL_MS: '1200',
    });
    const blockedClaim = await blockedOwner.nextJson();
    await blockedOwner.done();
    add(
      'redis_task_claim_conflict',
      blockedClaim.event === 'task_claim_try' && blockedClaim.acquired === false,
      JSON.stringify(blockedClaim),
    );
    await claimHolder.done();
    await sleep(1300);

    const takeoverOwner = spawnWorker('try-task-claim', urlText, sessionKey, messageId, taskId, {
      XIAOBA_CONTENTION_OWNER_ID: 'owner-c',
      XIAOBA_CONTENTION_CLAIM_TTL_MS: '1200',
    });
    const takeoverClaim = await takeoverOwner.nextJson();
    await takeoverOwner.done();
    add(
      'redis_task_claim_expiry_failover',
      takeoverClaim.event === 'task_claim_try' && takeoverClaim.acquired === true,
      JSON.stringify(takeoverClaim),
    );

    const fifoFirstId = `fifo-a-${runId}`;
    const fifoSecondId = `fifo-b-${runId}`;
    await enqueueQueueTask(urlText, sessionKey, messageId, queueName, fifoFirstId);
    await sleep(5);
    await enqueueQueueTask(urlText, sessionKey, messageId, queueName, fifoSecondId);

    const fifoFirst = spawnWorker('claim-complete-queue-task', urlText, sessionKey, messageId, '', {
      XIAOBA_CONTENTION_QUEUE: queueName,
      XIAOBA_CONTENTION_OWNER_ID: 'queue-fifo-a',
    });
    const fifoFirstClaim = await fifoFirst.nextJson();
    await fifoFirst.done();
    add(
      'redis_queue_fifo_first',
      fifoFirstClaim.event === 'queue_claim_complete'
        && fifoFirstClaim.completed === true
        && fifoFirstClaim.taskId === fifoFirstId,
      JSON.stringify(fifoFirstClaim),
    );

    const fifoSecond = spawnWorker('claim-complete-queue-task', urlText, sessionKey, messageId, '', {
      XIAOBA_CONTENTION_QUEUE: queueName,
      XIAOBA_CONTENTION_OWNER_ID: 'queue-fifo-b',
    });
    const fifoSecondClaim = await fifoSecond.nextJson();
    await fifoSecond.done();
    add(
      'redis_queue_fifo_second',
      fifoSecondClaim.event === 'queue_claim_complete'
        && fifoSecondClaim.completed === true
        && fifoSecondClaim.taskId === fifoSecondId,
      JSON.stringify(fifoSecondClaim),
    );

    const concurrentQueue = `${queueName}-concurrent`;
    const concurrentIds = [`concurrent-a-${runId}`, `concurrent-b-${runId}`];
    await enqueueQueueTask(urlText, sessionKey, messageId, concurrentQueue, concurrentIds[0]);
    await enqueueQueueTask(urlText, sessionKey, messageId, concurrentQueue, concurrentIds[1]);
    const concurrentA = spawnWorker('claim-hold-queue-task', urlText, sessionKey, messageId, '', {
      XIAOBA_CONTENTION_QUEUE: concurrentQueue,
      XIAOBA_CONTENTION_OWNER_ID: 'queue-worker-a',
      XIAOBA_CONTENTION_HOLD_MS: '200',
    });
    const concurrentB = spawnWorker('claim-hold-queue-task', urlText, sessionKey, messageId, '', {
      XIAOBA_CONTENTION_QUEUE: concurrentQueue,
      XIAOBA_CONTENTION_OWNER_ID: 'queue-worker-b',
      XIAOBA_CONTENTION_HOLD_MS: '200',
    });
    const [concurrentClaimA, concurrentClaimB] = await Promise.all([
      concurrentA.nextJson(),
      concurrentB.nextJson(),
    ]);
    await Promise.all([concurrentA.done(), concurrentB.done()]);
    const claimedIds = [concurrentClaimA.taskId, concurrentClaimB.taskId].sort();
    add(
      'redis_queue_two_process_unique_claims',
      concurrentClaimA.acquired === true
        && concurrentClaimB.acquired === true
        && JSON.stringify(claimedIds) === JSON.stringify([...concurrentIds].sort()),
      JSON.stringify([concurrentClaimA, concurrentClaimB]),
    );
    await sleep(1300);
    const recoveredWorker = spawnWorker('claim-complete-queue-task', urlText, sessionKey, messageId, '', {
      XIAOBA_CONTENTION_QUEUE: concurrentQueue,
      XIAOBA_CONTENTION_OWNER_ID: 'queue-recovery-worker',
    });
    const recoveredClaim = await recoveredWorker.nextJson();
    await recoveredWorker.done();
    add(
      'redis_queue_expired_owner_recovery',
      recoveredClaim.acquired === true
        && recoveredClaim.completed === true
        && concurrentIds.includes(recoveredClaim.taskId),
      JSON.stringify(recoveredClaim),
    );

    const retryQueue = `${queueName}-retry`;
    const retryId = `retry-${runId}`;
    await enqueueQueueTask(urlText, sessionKey, messageId, retryQueue, retryId, {
      XIAOBA_CONTENTION_MAX_ATTEMPTS: '2',
    });
    const retryFirst = spawnWorker('claim-fail-queue-task', urlText, sessionKey, messageId, '', {
      XIAOBA_CONTENTION_QUEUE: retryQueue,
      XIAOBA_CONTENTION_OWNER_ID: 'queue-retry-a',
    });
    const retryFirstResult = await retryFirst.nextJson();
    await retryFirst.done();
    add(
      'redis_queue_retry_wait',
      retryFirstResult.status === 'retry_wait' && retryFirstResult.attempts === 1,
      JSON.stringify(retryFirstResult),
    );
    const retrySecond = spawnWorker('claim-fail-queue-task', urlText, sessionKey, messageId, '', {
      XIAOBA_CONTENTION_QUEUE: retryQueue,
      XIAOBA_CONTENTION_OWNER_ID: 'queue-retry-b',
    });
    const retrySecondResult = await retrySecond.nextJson();
    await retrySecond.done();
    add(
      'redis_queue_dead_letter',
      retrySecondResult.status === 'dead_letter' && retrySecondResult.attempts === 2,
      JSON.stringify(retrySecondResult),
    );
    const requeueWorker = spawnWorker('requeue-queue-task', urlText, sessionKey, messageId, retryId, {
      XIAOBA_CONTENTION_QUEUE: retryQueue,
      XIAOBA_CONTENTION_MAX_ATTEMPTS: '4',
    });
    const requeueResult = await requeueWorker.nextJson();
    await requeueWorker.done();
    add(
      'redis_queue_dead_letter_requeue',
      requeueResult.requeued === true
        && requeueResult.status === 'pending'
        && requeueResult.attempts === 0
        && requeueResult.maxAttempts === 4
        && requeueResult.requeueCount === 1,
      JSON.stringify(requeueResult),
    );
    const replayWorker = spawnWorker('claim-complete-queue-task', urlText, sessionKey, messageId, '', {
      XIAOBA_CONTENTION_QUEUE: retryQueue,
      XIAOBA_CONTENTION_OWNER_ID: 'queue-replay-worker',
    });
    const replayResult = await replayWorker.nextJson();
    await replayWorker.done();
    add(
      'redis_queue_requeued_claim',
      replayResult.acquired === true
        && replayResult.completed === true
        && replayResult.taskId === retryId,
      JSON.stringify(replayResult),
    );

    const dispatchId = `engineer-dispatch-${runId}-codex_start`;
    const dispatchCwd = process.cwd();
    const dispatchWriter = spawnWorker('save-codex-dispatch', urlText, sessionKey, messageId, dispatchId, {
      XIAOBA_CONTENTION_CWD: dispatchCwd,
    });
    const dispatchSaved = await dispatchWriter.nextJson();
    await dispatchWriter.done();
    add(
      'redis_codex_dispatch_identity_saved',
      dispatchSaved.saved === true && dispatchSaved.taskId === dispatchId,
      JSON.stringify(dispatchSaved),
    );
    const dispatchReader = spawnWorker('reuse-codex-dispatch', urlText, sessionKey, messageId, dispatchId, {
      XIAOBA_CONTENTION_CWD: dispatchCwd,
      XIAOBA_TASK_BACKEND: 'redis',
    });
    const dispatchReused = await dispatchReader.nextJson();
    await dispatchReader.done();
    add(
      'redis_codex_dispatch_identity_reused',
      dispatchReused.reused === true && dispatchReused.taskId === dispatchId,
      JSON.stringify(dispatchReused),
    );
  } finally {
    holder.kill();
  }
}

async function enqueueQueueTask(redisUrl, sessionKey, messageId, queueName, taskId, extraEnv = {}) {
  const worker = spawnWorker('enqueue-queue-task', redisUrl, sessionKey, messageId, taskId, {
    XIAOBA_CONTENTION_QUEUE: queueName,
    ...extraEnv,
  });
  const result = await worker.nextJson();
  await worker.done();
  add(
    `redis_queue_enqueue_${taskId}`,
    result.event === 'queue_enqueue' && result.ok === true && result.taskId === taskId,
    JSON.stringify(result),
  );
}

function spawnWorker(command, redisUrl, sessionKey, messageId, taskId = '', extraEnv = {}) {
  const tsxCli = require.resolve('tsx/cli');
  const child = spawn(process.execPath, [tsxCli, 'scripts/state-backend-contention-worker.ts', command], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      XIAOBA_REDIS_URL: redisUrl,
      XIAOBA_CONTENTION_SESSION_KEY: sessionKey,
      XIAOBA_CONTENTION_MESSAGE_ID: messageId,
      XIAOBA_CONTENTION_TASK_ID: taskId,
      ...extraEnv,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stdout = '';
  let stderr = '';
  let settled = false;
  const waiters = [];
  const exit = new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('exit', code => {
      if (code === 0) resolve();
      else reject(new Error(`worker failed: ${command} exit=${code}\n${stderr}`));
    });
  });
  child.stdout.on('data', chunk => {
    stdout += chunk.toString('utf-8');
    flushWaiters();
  });
  child.stderr.on('data', chunk => {
    stderr += chunk.toString('utf-8');
  });
  child.on('exit', () => {
    settled = true;
    flushWaiters();
  });

  function readLine() {
    const newline = stdout.indexOf('\n');
    if (newline < 0) return null;
    const line = stdout.slice(0, newline).trim();
    stdout = stdout.slice(newline + 1);
    if (!line) return readLine();
    return line;
  }

  function flushWaiters() {
    for (let index = waiters.length - 1; index >= 0; index--) {
      const waiter = waiters[index];
      const line = readLine();
      if (!line) {
        if (settled) {
          waiters.splice(index, 1);
          waiter.reject(new Error(`worker exited before JSON output: ${command}\n${stderr}`));
        }
        continue;
      }
      waiters.splice(index, 1);
      try {
        waiter.resolve(JSON.parse(line));
      } catch (error) {
        waiter.reject(error);
      }
    }
  }

  return {
    nextJson() {
      const line = readLine();
      if (line) return Promise.resolve(JSON.parse(line));
      return new Promise((resolve, reject) => {
        waiters.push({ resolve, reject });
        flushWaiters();
      });
    },
    done() {
      return exit;
    },
    kill() {
      if (!settled) child.kill('SIGTERM');
    },
  };
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function runRedisCheck(urlText) {
  const url = new URL(urlText);
  const host = url.hostname || '127.0.0.1';
  const port = Number(url.port || 6379);
  const password = url.password ? decodeURIComponent(url.password) : '';
  const db = url.pathname && url.pathname !== '/' ? Number(url.pathname.slice(1)) : undefined;
  const key = `xiaoba:integration:${runId}`;
  const expected = JSON.stringify({ runId, backend: 'redis' });

  const client = await RedisRespClient.connect({ host, port, timeoutMs: 5000 });
  try {
    if (password) {
      const auth = await client.command(['AUTH', password]);
      add('redis_auth', auth === 'OK', String(auth));
    }
    if (Number.isInteger(db)) {
      const select = await client.command(['SELECT', String(db)]);
      add('redis_select_db', select === 'OK', `db=${db}`);
    }
    const ping = await client.command(['PING']);
    add('redis_ping', ping === 'PONG', String(ping));
    const set = await client.command(['SET', key, expected]);
    add('redis_set', set === 'OK', key);
    const got = await client.command(['GET', key]);
    add('redis_get_roundtrip', got === expected, key);
    const del = await client.command(['DEL', key]);
    add('redis_delete', del === 1, key);
  } finally {
    client.close();
  }
}

async function runMysqlCheck(dsn) {
  const mysql = require('mysql2/promise');
  const connection = await mysql.createConnection(dsn);
  const memoryId = `memory-${runId}`;
  const evidenceId = `evidence-${runId}`;
  const taskEvidenceRef = `mysql://evidence/raw/${encodeURIComponent(runId)}/integration/${encodeURIComponent(evidenceId)}`;
  try {
    const migration = await applyMysqlMigrations(connection);
    add('mysql_schema_ready', true, `migrations=${migration.discovered} applied=${migration.applied.length}`);

    await connection.execute(
      `INSERT INTO xiaoba_long_term_memory
        (session_key_hash, memory_id, kind, text, confidence, source_json, first_seen_at, updated_at,
         tenant_id, workspace_id, user_id, agent_id, task_id, role_name, metadata_json)
       VALUES (?, ?, ?, ?, ?, CAST(? AS JSON), NOW(3), NOW(3), ?, ?, ?, ?, ?, ?, CAST(? AS JSON))
       ON DUPLICATE KEY UPDATE
        updated_at = VALUES(updated_at),
        tenant_id = VALUES(tenant_id),
        workspace_id = VALUES(workspace_id),
        user_id = VALUES(user_id),
        metadata_json = VALUES(metadata_json)`,
      [
        'integration-session',
        memoryId,
        'preference',
        'integration memory check',
        'high',
        '{"kind":"integration"}',
        'tenant-integration',
        'workspace-integration',
        'user-integration',
        'agent-integration',
        'task-integration',
        'role-integration',
        '{"identity":{"tenantId":"tenant-integration","workspaceId":"workspace-integration","userId":"user-integration","agentId":"agent-integration","taskId":"task-integration","roleName":"role-integration"}}',
      ],
    );
    const [memoryRows] = await connection.execute(
      'SELECT memory_id, tenant_id, workspace_id, user_id FROM xiaoba_long_term_memory WHERE session_key_hash = ? AND memory_id = ?',
      ['integration-session', memoryId],
    );
    const memoryRow = Array.isArray(memoryRows) ? memoryRows[0] : undefined;
    add(
      'mysql_memory_roundtrip',
      Boolean(memoryRow?.memory_id === memoryId && memoryRow?.tenant_id === 'tenant-integration'),
      `${memoryId} tenant=${memoryRow?.tenant_id || 'missing'}`,
    );
    add(
      'mysql_memory_identity_metadata',
      Boolean(memoryRow?.workspace_id === 'workspace-integration' && memoryRow?.user_id === 'user-integration'),
      `workspace=${memoryRow?.workspace_id || 'missing'} user=${memoryRow?.user_id || 'missing'}`,
    );

    await connection.execute(
      `INSERT INTO xiaoba_structured_evidence
        (event_id, entry_type, session_id, session_type, occurred_at, payload_json)
       VALUES (?, ?, ?, ?, NOW(3), CAST(? AS JSON))
       ON DUPLICATE KEY UPDATE payload_json = VALUES(payload_json)`,
      [evidenceId, 'runtime', 'integration-session', 'integration', '{"entry_type":"runtime","message":"integration"}'],
    );
    const [evidenceRows] = await connection.execute(
      'SELECT event_id FROM xiaoba_structured_evidence WHERE event_id = ?',
      [evidenceId],
    );
    add('mysql_evidence_roundtrip', Array.isArray(evidenceRows) && evidenceRows.length === 1, evidenceId);

    await connection.execute(
      `INSERT INTO xiaoba_task_evidence_objects
        (reference_path, object_kind, session_id, node_id, occurred_at, payload_json, text_payload)
       VALUES (?, ?, ?, ?, NOW(3), CAST(? AS JSON), ?)
       ON DUPLICATE KEY UPDATE text_payload = VALUES(text_payload)`,
      [
        taskEvidenceRef,
        'raw',
        'integration-session',
        evidenceId,
        '{"entry_type":"tool_result_raw","message":"task evidence integration"}',
        '{"entry_type":"tool_result_raw","message":"task evidence integration"}',
      ],
    );
    const [taskEvidenceRows] = await connection.execute(
      'SELECT reference_path FROM xiaoba_task_evidence_objects WHERE reference_path = ?',
      [taskEvidenceRef],
    );
    add('mysql_task_evidence_store_roundtrip', Array.isArray(taskEvidenceRows) && taskEvidenceRows.length === 1, taskEvidenceRef);

    await connection.execute(
      `INSERT INTO xiaoba_tool_authorization_audit
        (audit_id, occurred_at, decision, tool_name, policy_id, risk,
         tenant_id, workspace_id, user_id, session_id, session_type, turn_id, turn_number, tool_call_id, metadata_json)
       VALUES (?, NOW(3), ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CAST(? AS JSON))
       ON DUPLICATE KEY UPDATE decision = VALUES(decision), metadata_json = VALUES(metadata_json)`,
      [
        `${evidenceId}-audit`,
        'denied',
        'execute_shell',
        'tenant-rbac:tenant:tenant-integration:deny',
        'high',
        'tenant-integration',
        'workspace-integration',
        'user-integration',
        'integration-session',
        'integration',
        'integration-turn',
        1,
        'integration-call',
        '{"integration":true}',
      ],
    );
    const [auditRows] = await connection.execute(
      'SELECT audit_id, tenant_id, decision FROM xiaoba_tool_authorization_audit WHERE audit_id = ?',
      [`${evidenceId}-audit`],
    );
    const auditRow = Array.isArray(auditRows) ? auditRows[0] : undefined;
    add(
      'mysql_tool_authorization_audit_roundtrip',
      Boolean(auditRow?.audit_id === `${evidenceId}-audit` && auditRow?.tenant_id === 'tenant-integration' && auditRow?.decision === 'denied'),
      `${evidenceId}-audit`,
    );

    await connection.execute(
      `INSERT INTO xiaoba_cost_events
        (event_id, occurred_at, event_type, provider, model, prompt_tokens, completion_tokens, total_tokens,
         tenant_id, workspace_id, user_id, session_id, session_type, role_name, turn_number, metadata_json)
       VALUES (?, NOW(3), ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CAST(? AS JSON))
       ON DUPLICATE KEY UPDATE total_tokens = VALUES(total_tokens), metadata_json = VALUES(metadata_json)`,
      [
        `${evidenceId}-cost`,
        'provider_usage',
        'integration-provider',
        'integration-model',
        11,
        7,
        18,
        'tenant-integration',
        'workspace-integration',
        'user-integration',
        'integration-session',
        'integration',
        'role-integration',
        1,
        '{"integration":true}',
      ],
    );
    const [costRows] = await connection.execute(
      'SELECT event_id, tenant_id, total_tokens FROM xiaoba_cost_events WHERE event_id = ?',
      [`${evidenceId}-cost`],
    );
    const costRow = Array.isArray(costRows) ? costRows[0] : undefined;
    add(
      'mysql_cost_events_roundtrip',
      Boolean(costRow?.event_id === `${evidenceId}-cost` && costRow?.tenant_id === 'tenant-integration' && Number(costRow?.total_tokens) === 18),
      `${evidenceId}-cost`,
    );
  } finally {
    await connection.execute('DELETE FROM xiaoba_long_term_memory WHERE session_key_hash = ?', ['integration-session']);
    await connection.execute('DELETE FROM xiaoba_structured_evidence WHERE session_id = ?', ['integration-session']);
    await connection.execute('DELETE FROM xiaoba_task_evidence_objects WHERE session_id = ?', ['integration-session']);
    await connection.execute('DELETE FROM xiaoba_tool_authorization_audit WHERE session_id = ?', ['integration-session']);
    await connection.execute('DELETE FROM xiaoba_cost_events WHERE session_id = ?', ['integration-session']);
    await connection.end();
  }
}

class RedisRespClient {
  constructor(socket) {
    this.socket = socket;
    this.buffer = Buffer.alloc(0);
  }

  static connect({ host, port, timeoutMs }) {
    return new Promise((resolve, reject) => {
      const socket = net.createConnection({ host, port });
      const timer = setTimeout(() => {
        socket.destroy();
        reject(new Error(`Redis connection timed out: ${host}:${port}`));
      }, timeoutMs);
      socket.once('connect', () => {
        clearTimeout(timer);
        resolve(new RedisRespClient(socket));
      });
      socket.once('error', error => {
        clearTimeout(timer);
        reject(error);
      });
    });
  }

  command(parts) {
    this.socket.write(encodeRespArray(parts));
    return this.readReply();
  }

  close() {
    this.socket.end();
  }

  readReply() {
    return new Promise((resolve, reject) => {
      const onData = chunk => {
        this.buffer = Buffer.concat([this.buffer, chunk]);
        try {
          const parsed = parseResp(this.buffer);
          if (!parsed) return;
          this.buffer = this.buffer.slice(parsed.offset);
          cleanup();
          resolve(parsed.value);
        } catch (error) {
          cleanup();
          reject(error);
        }
      };
      const onError = error => {
        cleanup();
        reject(error);
      };
      const cleanup = () => {
        this.socket.off('data', onData);
        this.socket.off('error', onError);
      };
      this.socket.on('data', onData);
      this.socket.once('error', onError);
    });
  }
}

function encodeRespArray(parts) {
  const chunks = [`*${parts.length}\r\n`];
  for (const part of parts) {
    const value = Buffer.from(String(part));
    chunks.push(`$${value.length}\r\n`, value, '\r\n');
  }
  return Buffer.concat(chunks.map(chunk => Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)));
}

function parseResp(buffer, offset = 0) {
  if (offset >= buffer.length) return null;
  const type = String.fromCharCode(buffer[offset]);
  const lineEnd = buffer.indexOf('\r\n', offset);
  if (lineEnd < 0) return null;
  const line = buffer.slice(offset + 1, lineEnd).toString();
  const next = lineEnd + 2;

  if (type === '+') return { value: line, offset: next };
  if (type === '-') throw new Error(`Redis error: ${line}`);
  if (type === ':') return { value: Number(line), offset: next };
  if (type === '$') {
    const length = Number(line);
    if (length === -1) return { value: null, offset: next };
    const end = next + length;
    if (buffer.length < end + 2) return null;
    return { value: buffer.slice(next, end).toString(), offset: end + 2 };
  }
  throw new Error(`Unsupported Redis RESP type: ${type}`);
}

function normalizeMode(value) {
  const raw = String(value || 'hybrid').trim().toLowerCase();
  return ['local', 'redis', 'mysql', 'hybrid'].includes(raw) ? raw : 'hybrid';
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

function buildMysqlDsn(env) {
  const host = String(env.MYSQL_HOST || '').trim();
  const user = String(env.MYSQL_USER || '').trim();
  const database = String(env.MYSQL_DATABASE || '').trim();
  if (!host || !user || !database) return '';
  const port = String(env.MYSQL_PORT || '3306').trim();
  const password = String(env.MYSQL_PASSWORD || '').trim();
  const auth = password
    ? `${encodeURIComponent(user)}:${encodeURIComponent(password)}`
    : encodeURIComponent(user);
  return `mysql://${auth}@${host}:${port}/${database}`;
}

await main();
