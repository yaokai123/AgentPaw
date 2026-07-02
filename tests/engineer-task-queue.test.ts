import { afterEach, beforeEach, describe, test } from 'node:test';
import * as assert from 'node:assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {
  FileSystemTaskStore,
  QueuedTaskClaim,
  TaskStore,
} from '../src/utils/task-store';
import {
  CodexTaskAdapter,
  EngineerTaskRunOptions,
  EngineerTaskRunner,
  readTask,
} from '../src/roles/engineer-cat/utils/engineer-task-runner';
import {
  EngineerTaskQueueService,
} from '../src/roles/engineer-cat/utils/engineer-task-queue';
import {
  EngineerTaskQueueRequeueTool,
  EngineerTaskQueueStatusTool,
  EngineerTaskRunTool,
} from '../src/roles/engineer-cat/tools/engineer-task-tools';
import { CodexJobStartTool } from '../src/roles/reviewer-cat/tools/codex-job-tools';

const originalCwd = process.cwd();
const originalQueueEnabled = process.env.XIAOBA_ENGINEER_TASK_QUEUE_ENABLED;

class FakeCodexAdapter implements CodexTaskAdapter {
  starts = 0;
  startOptions: EngineerTaskRunOptions[] = [];

  async start(options: EngineerTaskRunOptions) {
    this.starts += 1;
    this.startOptions.push(options);
    const jobId = options.codexJobId || `codex-job-${this.starts}`;
    return {
      jobId,
      sessionId: `codex-session-${this.starts}`,
      raw: `codex: running=true status=running\njob_id=${jobId}\nsession=codex-session-${this.starts}`,
    };
  }

  async resume(options: EngineerTaskRunOptions & { codexSessionId: string }) {
    return {
      jobId: `codex-resume-${this.starts}`,
      sessionId: options.codexSessionId,
      raw: `codex: running=true status=running\njob_id=codex-resume-${this.starts}\nsession=${options.codexSessionId}`,
    };
  }

  async status() {
    return { status: 'running', raw: 'codex: running=true status=running' };
  }

  async cancel() {
    return 'cancelled';
  }
}

class ControlledTaskBackend extends FileSystemTaskStore {
  allowClaims = false;

  override async claimNextTask<T>(
    queue: string,
    ownerId: string,
    ttlMs?: number,
  ): Promise<QueuedTaskClaim<T> | null> {
    if (!this.allowClaims) return null;
    return super.claimNextTask(queue, ownerId, ttlMs);
  }
}

describe('EngineerTask queue dispatch', () => {
  let root: string;
  let backend: ControlledTaskBackend;
  let store: TaskStore;
  let codex: FakeCodexAdapter;
  let service: EngineerTaskQueueService;

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'xiaoba-engineer-queue-'));
    process.chdir(root);
    backend = new ControlledTaskBackend();
    store = new TaskStore(backend);
    codex = new FakeCodexAdapter();
    TaskStore.setInstanceForTest(store);
    service = new EngineerTaskQueueService({
      taskStore: store,
      runnerFactory: () => new EngineerTaskRunner(codex),
      pollIntervalMs: 50,
      claimTtlMs: 1000,
      retryDelayMs: 0,
      registerShutdown: false,
    });
  });

  afterEach(async () => {
    await service.stop();
    EngineerTaskQueueService.setInstanceForTest(null);
    TaskStore.setInstanceForTest(null);
    if (originalQueueEnabled === undefined) {
      delete process.env.XIAOBA_ENGINEER_TASK_QUEUE_ENABLED;
    } else {
      process.env.XIAOBA_ENGINEER_TASK_QUEUE_ENABLED = originalQueueEnabled;
    }
    process.chdir(originalCwd);
    fs.rmSync(root, { recursive: true, force: true });
  });

  test('persists queued state before dispatch and then starts one Codex job', async () => {
    const options = taskOptions('queued-task');
    const queued = await service.submit(options);
    assert.strictEqual(queued.status, 'queued');
    assert.strictEqual(queued.dispatchMode, 'queued');
    assert.strictEqual(codex.starts, 0);

    await service.stop();
    backend.allowClaims = true;
    assert.strictEqual(await service.runOnce(), true);
    const running = await readTask('queued-task');
    assert.strictEqual(running?.status, 'running');
    assert.strictEqual(running?.codexJobId, 'engineer-dispatch-queued-task-codex_start');
    assert.strictEqual(codex.starts, 1);

    await new EngineerTaskRunner(codex).run(options);
    assert.strictEqual(codex.starts, 1, 'idempotent replay must not start a second Codex job');
  });

  test('skips a queued task cancelled before worker dispatch', async () => {
    const options = taskOptions('cancelled-task');
    await service.submit(options);
    await new EngineerTaskRunner(codex).cancel('cancelled-task');

    await service.stop();
    backend.allowClaims = true;
    assert.strictEqual(await service.runOnce(), true);
    assert.strictEqual(codex.starts, 0);
    assert.strictEqual((await readTask('cancelled-task'))?.status, 'cancelled');
  });

  test('direct runner mode remains the default behavior', async () => {
    const task = await new EngineerTaskRunner(codex).run(taskOptions('direct-task'));
    assert.strictEqual(task.status, 'running');
    assert.strictEqual(task.dispatchMode, 'direct');
    assert.strictEqual(codex.starts, 1);
  });

  test('engineer_task_run returns queued state when opt-in mode is enabled', async () => {
    process.env.XIAOBA_ENGINEER_TASK_QUEUE_ENABLED = 'true';
    EngineerTaskQueueService.setInstanceForTest(service);
    const output = await new EngineerTaskRunTool().execute({
      request: 'Queue this engineering task.',
      task_id: 'tool-queued-task',
      cwd: root,
      allow_edits: false,
      skip_git_repo_check: true,
    }, {
      workingDirectory: root,
      conversationHistory: [],
      roleName: 'engineer-cat',
    });
    assert.notStrictEqual(typeof output, 'string');
    assert.match((output as any).content, /status=queued/);
    assert.match((output as any).content, /dispatch_mode=queued/);
    assert.strictEqual(codex.starts, 0);
  });

  test('queue status returns counts and bounded metadata without persisted payloads', async () => {
    await store.enqueueTask(
      'engineer_task_dispatch',
      'private-task',
      { options: { ...taskOptions('private-task'), request: 'do not expose this request' } },
      { maxAttempts: 2 },
    );
    const output = await new EngineerTaskQueueStatusTool().execute({ limit: 1 });
    assert.strictEqual(output.ok, true);
    assert.match(String(output.content), /"taskId": "private-task"/);
    assert.match(String(output.content), /"pending": 1/);
    assert.doesNotMatch(String(output.content), /do not expose this request/);
    assert.doesNotMatch(String(output.content), /"payload"/);
    assert.doesNotMatch(String(output.content), /claimToken/);
  });

  test('controlled requeue rejects active work and resets dead-letter dispatch', async () => {
    await store.enqueueTask(
      'engineer_task_dispatch',
      'dead-task',
      { options: taskOptions('dead-task') },
      { maxAttempts: 1 },
    );
    process.env.XIAOBA_ENGINEER_TASK_QUEUE_ENABLED = 'true';
    EngineerTaskQueueService.setInstanceForTest(service);
    const rejected = await new EngineerTaskQueueRequeueTool().execute({ task_id: 'dead-task' });
    assert.strictEqual(rejected.status, 'blocked');
    assert.strictEqual(rejected.errorCode, 'ENGINEER_TASK_QUEUE_REQUEUE_REJECTED');

    backend.allowClaims = true;
    const claimed = await store.claimNextTask('engineer_task_dispatch', 'failing-worker', 1000);
    assert.ok(claimed);
    const dead = await store.failQueuedTask(claimed!, 'dispatch failed');
    assert.strictEqual(dead?.status, 'dead_letter');
    backend.allowClaims = false;

    const replayed = await new EngineerTaskQueueRequeueTool().execute({
      task_id: 'dead-task',
      max_attempts: 5,
    });
    assert.strictEqual(replayed.status, 'success');
    assert.match(String(replayed.content), /queue_status=pending/);
    assert.match(String(replayed.content), /attempts=0\/5/);
    const queue = await store.listQueuedTasks('engineer_task_dispatch');
    assert.strictEqual(queue[0].status, 'pending');
    assert.strictEqual(queue[0].requeueCount, 1);
    assert.strictEqual(queue[0].lastError, undefined);
  });

  test('requeue control is blocked while queue mode is disabled', async () => {
    delete process.env.XIAOBA_ENGINEER_TASK_QUEUE_ENABLED;
    const output = await new EngineerTaskQueueRequeueTool().execute({ task_id: 'missing-task' });
    assert.strictEqual(output.status, 'blocked');
    assert.strictEqual(output.errorCode, 'ENGINEER_TASK_QUEUE_DISABLED');
  });

  test('queued dispatch supplies one stable internal Codex job id', async () => {
    const adapter = new FakeCodexAdapter();
    const runner = new EngineerTaskRunner(adapter);
    const options = taskOptions('stable-dispatch');
    await runner.prepareQueued(options);
    const task = await runner.run(options);
    assert.strictEqual(task.codexJobId, 'engineer-dispatch-stable-dispatch-codex_start');
    assert.strictEqual(adapter.startOptions[0].codexJobId, 'engineer-dispatch-stable-dispatch-codex_start');
    assert.strictEqual(adapter.startOptions[0].reuseExistingCodexJob, true);
  });

  test('internal Codex start reuses a matching persisted job and rejects mismatched cwd', async () => {
    const jobId = 'engineer-dispatch-recovery-codex_start';
    const jobDir = path.join(root, 'data', 'codex-jobs', jobId);
    const existing = {
      version: 1,
      jobId,
      kind: 'start',
      status: 'running',
      cwd: root,
      prompt: 'existing dispatch',
      command: 'codex',
      args: [],
      sandbox: 'read-only',
      timeoutMs: 1000,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      startedAt: new Date().toISOString(),
      eventCount: 0,
      paths: {
        dir: jobDir,
        job: path.join(jobDir, 'job.json'),
        events: path.join(jobDir, 'events.jsonl'),
        stderr: path.join(jobDir, 'stderr.log'),
        lastMessage: path.join(jobDir, 'last-message.txt'),
      },
    };
    await store.saveTask('codex_job', jobId, existing);

    const reused = await new CodexJobStartTool().execute({
      message: 'same EngineerTask recovery',
      job_id: jobId,
      reuse_existing: true,
      cwd: root,
      allow_edits: false,
      skip_git_repo_check: true,
    }, {
      workingDirectory: root,
      conversationHistory: [],
      roleName: 'engineer-cat',
    });
    assert.notStrictEqual(typeof reused, 'string');
    assert.match(String((reused as any).content), new RegExp(`job_id=${jobId}`));

    const duplicate = await new CodexJobStartTool().execute({
      message: 'manual duplicate',
      job_id: jobId,
      cwd: root,
      allow_edits: false,
      skip_git_repo_check: true,
    }, {
      workingDirectory: root,
      conversationHistory: [],
      roleName: 'engineer-cat',
    });
    assert.strictEqual(typeof duplicate, 'string');
    assert.match(String(duplicate), /already exists/);

    const rejected = await new CodexJobStartTool().execute({
      message: 'wrong workspace',
      job_id: jobId,
      reuse_existing: true,
      cwd: path.join(root, 'other'),
      allow_edits: false,
      skip_git_repo_check: true,
    }, {
      workingDirectory: root,
      conversationHistory: [],
      roleName: 'engineer-cat',
    });
    assert.strictEqual(typeof rejected, 'string');
    assert.match(String(rejected), /cwd mismatch/);
  });

  function taskOptions(taskId: string): EngineerTaskRunOptions {
    return {
      request: 'Implement a small verified change.',
      taskId,
      cwd: root,
      allowEdits: false,
      skipGitRepoCheck: true,
    };
  }
});
