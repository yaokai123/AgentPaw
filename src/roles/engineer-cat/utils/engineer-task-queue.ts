import { GracefulShutdown } from '../../../utils/graceful-shutdown';
import { TaskQueueWorker } from '../../../utils/task-queue-worker';
import { QueuedTaskStatus, TaskStore } from '../../../utils/task-store';
import {
  EngineerTaskFile,
  EngineerTaskRunOptions,
  EngineerTaskRunner,
  ToolCodexTaskAdapter,
  readTask,
} from './engineer-task-runner';

export interface EngineerTaskQueuePayload {
  options: EngineerTaskRunOptions;
}

export interface EngineerTaskQueueServiceOptions {
  taskStore?: TaskStore;
  runnerFactory?: (options: EngineerTaskRunOptions) => EngineerTaskRunner;
  pollIntervalMs?: number;
  claimTtlMs?: number;
  retryDelayMs?: number;
  registerShutdown?: boolean;
}

export interface EngineerTaskQueueItemView {
  taskId: string;
  status: QueuedTaskStatus;
  attempts: number;
  maxAttempts: number;
  enqueuedAt: number;
  availableAt: number;
  updatedAt: number;
  requeueCount: number;
  hasError: boolean;
}

export interface EngineerTaskQueueStatus {
  queue: string;
  total: number;
  counts: Record<QueuedTaskStatus, number>;
  items: EngineerTaskQueueItemView[];
}

const ENGINEER_TASK_QUEUE = 'engineer_task_dispatch';
const SHUTDOWN_HANDLER = 'engineer-task-queue';

export class EngineerTaskQueueService {
  private static instance: EngineerTaskQueueService | null = null;
  private readonly taskStore: TaskStore;
  private readonly runnerFactory: (options: EngineerTaskRunOptions) => EngineerTaskRunner;
  private readonly worker: TaskQueueWorker<EngineerTaskQueuePayload>;
  private started = false;

  constructor(options: EngineerTaskQueueServiceOptions = {}) {
    this.taskStore = options.taskStore ?? TaskStore.getInstance();
    this.runnerFactory = options.runnerFactory ?? defaultRunnerFactory;
    this.worker = new TaskQueueWorker({
      queue: ENGINEER_TASK_QUEUE,
      taskStore: this.taskStore,
      pollIntervalMs: options.pollIntervalMs
        ?? positiveInteger(process.env.XIAOBA_ENGINEER_TASK_QUEUE_POLL_MS, 1000),
      claimTtlMs: options.claimTtlMs
        ?? positiveInteger(process.env.XIAOBA_ENGINEER_TASK_QUEUE_CLAIM_TTL_MS, 60_000),
      retryDelayMs: options.retryDelayMs
        ?? nonNegativeInteger(process.env.XIAOBA_ENGINEER_TASK_QUEUE_RETRY_DELAY_MS, 5000),
      handler: async queued => this.dispatch(queued.payload),
    });
    if (options.registerShutdown !== false) {
      GracefulShutdown.addHandler(SHUTDOWN_HANDLER, async () => {
        await this.stop();
      });
    }
  }

  static getInstance(): EngineerTaskQueueService {
    if (!this.instance) this.instance = new EngineerTaskQueueService();
    return this.instance;
  }

  static setInstanceForTest(service: EngineerTaskQueueService | null): void {
    this.instance = service;
  }

  start(): void {
    if (this.started) return;
    this.started = true;
    this.worker.start();
  }

  async stop(): Promise<void> {
    if (!this.started) return;
    this.started = false;
    await this.worker.stop();
  }

  async submit(options: EngineerTaskRunOptions): Promise<EngineerTaskFile> {
    this.start();
    const runner = this.runnerFactory(options);
    const task = await runner.prepareQueued(options);
    const queued = await this.taskStore.enqueueTask(
      ENGINEER_TASK_QUEUE,
      task.taskId,
      { options: { ...options, taskId: task.taskId } },
      { maxAttempts: positiveInteger(process.env.XIAOBA_ENGINEER_TASK_QUEUE_MAX_ATTEMPTS, 3) },
    );
    if (!queued) {
      await runner.markDispatchFailed(task.taskId, 'engineer_task_queue_enqueue_failed');
      throw new Error('Engineer task queue enqueue failed.');
    }
    return task;
  }

  async runOnce(): Promise<boolean> {
    return this.worker.runOnce();
  }

  async status(options: { status?: QueuedTaskStatus; limit?: number } = {}): Promise<EngineerTaskQueueStatus> {
    const tasks = await this.taskStore.listQueuedTasks<EngineerTaskQueuePayload>(ENGINEER_TASK_QUEUE);
    const counts: Record<QueuedTaskStatus, number> = {
      pending: 0,
      running: 0,
      retry_wait: 0,
      completed: 0,
      dead_letter: 0,
    };
    for (const task of tasks) counts[task.status] += 1;
    const limit = Math.min(100, Math.max(1, Math.floor(options.limit || 20)));
    return {
      queue: ENGINEER_TASK_QUEUE,
      total: tasks.length,
      counts,
      items: tasks
        .filter(task => !options.status || task.status === options.status)
        .slice(0, limit)
        .map(task => ({
          taskId: task.id,
          status: task.status,
          attempts: task.attempts,
          maxAttempts: task.maxAttempts,
          enqueuedAt: task.enqueuedAt,
          availableAt: task.availableAt,
          updatedAt: task.updatedAt,
          requeueCount: task.requeueCount || 0,
          hasError: Boolean(task.lastError),
        })),
    };
  }

  async requeue(taskId: string, maxAttempts?: number): Promise<EngineerTaskQueueItemView | null> {
    const task = await this.taskStore.requeueQueuedTask<EngineerTaskQueuePayload>(
      ENGINEER_TASK_QUEUE,
      taskId,
      { maxAttempts },
    );
    if (!task) return null;
    this.start();
    return {
      taskId: task.id,
      status: task.status,
      attempts: task.attempts,
      maxAttempts: task.maxAttempts,
      enqueuedAt: task.enqueuedAt,
      availableAt: task.availableAt,
      updatedAt: task.updatedAt,
      requeueCount: task.requeueCount || 0,
      hasError: Boolean(task.lastError),
    };
  }

  private async dispatch(payload: EngineerTaskQueuePayload): Promise<unknown> {
    const taskId = payload.options.taskId || '';
    const existing = taskId ? await readTask(taskId) : undefined;
    if (existing?.status === 'cancelled') {
      return { taskId, status: 'cancelled', skipped: true };
    }
    const task = await this.runnerFactory(payload.options).run(payload.options);
    return {
      taskId: task.taskId,
      status: task.status,
      codexJobId: task.codexJobId,
      codexSessionId: task.codexSessionId,
    };
  }
}

export function isEngineerTaskQueueEnabled(): boolean {
  return ['1', 'true', 'yes', 'on'].includes(
    String(process.env.XIAOBA_ENGINEER_TASK_QUEUE_ENABLED || '').trim().toLowerCase(),
  );
}

function defaultRunnerFactory(options: EngineerTaskRunOptions): EngineerTaskRunner {
  return new EngineerTaskRunner(new ToolCodexTaskAdapter({
    workingDirectory: options.cwd,
    conversationHistory: [],
    surface: 'cli',
    roleName: 'engineer-cat',
  }));
}

function positiveInteger(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 1 ? Math.floor(parsed) : fallback;
}

function nonNegativeInteger(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? Math.floor(parsed) : fallback;
}
