import { randomUUID } from 'crypto';
import { hostname } from 'os';
import { Logger } from './logger';
import { QueuedTask, QueuedTaskClaim, TaskStore } from './task-store';

export interface TaskQueueWorkerOptions<T> {
  queue: string;
  handler: (task: QueuedTask<T>) => Promise<unknown>;
  taskStore?: TaskStore;
  ownerId?: string;
  pollIntervalMs?: number;
  claimTtlMs?: number;
  retryDelayMs?: number;
}

export class TaskQueueWorker<T> {
  private readonly taskStore: TaskStore;
  private readonly ownerId: string;
  private readonly pollIntervalMs: number;
  private readonly claimTtlMs: number;
  private readonly retryDelayMs: number;
  private running = false;
  private loopPromise: Promise<void> | null = null;
  private activeTask: Promise<void> | null = null;

  constructor(private readonly options: TaskQueueWorkerOptions<T>) {
    this.taskStore = options.taskStore ?? TaskStore.getInstance();
    this.ownerId = options.ownerId ?? `${hostname()}-${process.pid}-${randomUUID().slice(0, 8)}`;
    this.pollIntervalMs = positiveInteger(options.pollIntervalMs, 1000);
    this.claimTtlMs = positiveInteger(options.claimTtlMs, 60_000);
    this.retryDelayMs = nonNegativeInteger(options.retryDelayMs, 5000);
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.loopPromise = this.runLoop();
  }

  async stop(): Promise<void> {
    this.running = false;
    await this.loopPromise;
    await this.activeTask;
    this.loopPromise = null;
  }

  async runOnce(): Promise<boolean> {
    const claimed = await this.taskStore.claimNextTask<T>(
      this.options.queue,
      this.ownerId,
      this.claimTtlMs,
    );
    if (!claimed) return false;
    this.activeTask = this.executeClaimedTask(claimed);
    try {
      await this.activeTask;
    } finally {
      this.activeTask = null;
    }
    return true;
  }

  private async runLoop(): Promise<void> {
    while (this.running) {
      let handled = false;
      try {
        handled = await this.runOnce();
      } catch (error) {
        Logger.error(`Task queue worker loop failed [${this.options.queue}]: ${error}`);
      }
      if (!handled && this.running) await sleep(this.pollIntervalMs);
    }
  }

  private async executeClaimedTask(claimed: QueuedTaskClaim<T>): Promise<void> {
    let ownershipLost = false;
    const heartbeat = setInterval(() => {
      void this.taskStore.renewTaskClaim(claimed.claim, this.claimTtlMs).then(renewed => {
        if (!renewed) ownershipLost = true;
      });
    }, Math.max(100, Math.floor(this.claimTtlMs / 3)));
    heartbeat.unref?.();

    try {
      const result = await this.options.handler(claimed.task);
      if (ownershipLost) {
        Logger.warning(`Task queue ownership lost [${claimed.task.queue}:${claimed.task.id}]`);
        return;
      }
      const completed = await this.taskStore.completeQueuedTask(claimed, result);
      if (!completed) Logger.warning(`Task queue completion rejected [${claimed.task.queue}:${claimed.task.id}]`);
    } catch (error) {
      if (ownershipLost) {
        Logger.warning(`Task queue ownership lost after handler failure [${claimed.task.queue}:${claimed.task.id}]`);
        return;
      }
      const message = error instanceof Error ? error.message : String(error);
      const failed = await this.taskStore.failQueuedTask(claimed, message, this.retryDelayMs);
      if (!failed) Logger.warning(`Task queue failure update rejected [${claimed.task.queue}:${claimed.task.id}]`);
    } finally {
      clearInterval(heartbeat);
    }
  }
}

function positiveInteger(value: number | undefined, fallback: number): number {
  return Number.isFinite(value) && value! >= 1 ? Math.floor(value!) : fallback;
}

function nonNegativeInteger(value: number | undefined, fallback: number): number {
  return Number.isFinite(value) && value! >= 0 ? Math.floor(value!) : fallback;
}

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}
