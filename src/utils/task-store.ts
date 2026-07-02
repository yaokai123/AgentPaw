import * as fs from 'fs/promises';
import * as path from 'path';
import { randomUUID } from 'crypto';
import { Logger } from './logger';
import { RedisRespClient } from './redis-resp-client';
import { resolveStateBackendConfig } from './state-backend-config';
import { GracefulShutdown } from './graceful-shutdown';
import {
  RuntimeIdentityContext,
  assertRuntimeIdentityScope,
  findRuntimeIdentityScopeMismatch,
  normalizeRuntimeIdentity,
  runtimeIdentityRecord,
} from '../types/runtime-identity';

export interface DurableTaskStore {
  saveTask<T>(type: string, id: string, data: T, options?: TaskStoreWriteOptions): Promise<void>;
  loadTask<T>(type: string, id: string, options?: TaskStoreReadOptions): Promise<T | undefined>;
  loadTaskMetadata?(type: string, id: string): Promise<TaskMetadata | undefined>;
  deleteTask(type: string, id: string): Promise<void>;
  listTasks<T>(type: string, options?: TaskStoreReadOptions): Promise<T[]>;
  acquireTaskClaim(type: string, id: string, ownerId: string, ttlMs?: number): Promise<TaskClaim | null>;
  renewTaskClaim(claim: TaskClaim, ttlMs?: number): Promise<boolean>;
  releaseTaskClaim(claim: TaskClaim): Promise<boolean>;
  enqueueTask<T>(queue: string, id: string, payload: T, options?: EnqueueTaskOptions): Promise<QueuedTask<T>>;
  claimNextTask<T>(queue: string, ownerId: string, ttlMs?: number): Promise<QueuedTaskClaim<T> | null>;
  completeQueuedTask<T>(claimed: QueuedTaskClaim<T>, result?: unknown): Promise<boolean>;
  failQueuedTask<T>(claimed: QueuedTaskClaim<T>, error: string, retryDelayMs?: number): Promise<QueuedTask<T> | null>;
  listQueuedTasks<T>(queue: string): Promise<QueuedTask<T>[]>;
  requeueQueuedTask<T>(queue: string, id: string, options?: RequeueTaskOptions): Promise<QueuedTask<T> | null>;
  close?(): Promise<void>;
}

export interface TaskClaim {
  type: string;
  id: string;
  ownerId: string;
  token: string;
  expiresAt: number;
}

export type QueuedTaskStatus = 'pending' | 'running' | 'retry_wait' | 'completed' | 'dead_letter';

export interface EnqueueTaskOptions {
  availableAt?: number;
  maxAttempts?: number;
  identity?: RuntimeIdentityContext;
}

export interface RequeueTaskOptions {
  maxAttempts?: number;
}

export interface QueuedTask<T> {
  id: string;
  queue: string;
  status: QueuedTaskStatus;
  payload: T;
  enqueuedAt: number;
  availableAt: number;
  updatedAt: number;
  attempts: number;
  maxAttempts: number;
  ownerId?: string;
  claimToken?: string;
  lastError?: string;
  completedAt?: number;
  result?: unknown;
  requeueCount?: number;
  lastRequeuedAt?: number;
}

export interface QueuedTaskClaim<T> {
  task: QueuedTask<T>;
  claim: TaskClaim;
}

export interface TaskStoreWriteOptions {
  identity?: RuntimeIdentityContext;
}

export interface TaskStoreReadOptions {
  identity?: RuntimeIdentityContext;
}

export interface TaskMetadata {
  schema_version: 1;
  type: string;
  id: string;
  updated_at: string;
  identity?: RuntimeIdentityContext;
}

const DEFAULT_TASK_CLAIM_TTL_MS = 60_000;
const DEFAULT_QUEUE_MAX_ATTEMPTS = positiveInteger(process.env.XIAOBA_TASK_QUEUE_MAX_ATTEMPTS, 3);
const DEFAULT_QUEUE_RETRY_DELAY_MS = nonNegativeInteger(process.env.XIAOBA_TASK_QUEUE_RETRY_DELAY_MS, 5000);

function taskDir(type: string): string {
  return path.resolve(process.cwd(), 'data', `${safeSegment(type)}-tasks`);
}

function taskFilePath(type: string, id: string): string {
  return path.join(taskDir(type), `${safeSegment(id)}.json`);
}

function taskMetaFilePath(type: string, id: string): string {
  return path.join(taskDir(type), `${safeSegment(id)}.meta.json`);
}

function safeSegment(value: string): string {
  return value.replace(/[^a-zA-Z0-9_-]/g, '_');
}

export class FileSystemTaskStore implements DurableTaskStore {
  private readonly claims = new Map<string, TaskClaim>();
  private queueOperation = Promise.resolve();
  async saveTask<T>(type: string, id: string, data: T, options: TaskStoreWriteOptions = {}): Promise<void> {
    const fp = taskFilePath(type, id);
    await fs.mkdir(path.dirname(fp), { recursive: true });
    await fs.writeFile(fp, JSON.stringify(data, null, 2), 'utf-8');
    await this.saveTaskMetadata(type, id, options.identity);
  }

  async loadTask<T>(type: string, id: string, options: TaskStoreReadOptions = {}): Promise<T | undefined> {
    try {
      await this.assertReadable(type, id, options.identity);
      return JSON.parse(await fs.readFile(taskFilePath(type, id), 'utf-8')) as T;
    } catch (error: any) {
      if (error?.code === 'ENOENT' || error instanceof SyntaxError) return undefined;
      throw error;
    }
  }

  async deleteTask(type: string, id: string): Promise<void> {
    await fs.rm(taskFilePath(type, id), { force: true });
    await fs.rm(taskMetaFilePath(type, id), { force: true });
  }

  async listTasks<T>(type: string, options: TaskStoreReadOptions = {}): Promise<T[]> {
    const dir = taskDir(type);
    let files: string[];
    try {
      files = await fs.readdir(dir);
    } catch (error: any) {
      if (error?.code === 'ENOENT') return [];
      throw error;
    }
    const results = await Promise.all(
      files
        .filter(file => file.endsWith('.json') && !file.endsWith('.meta.json'))
        .map(async file => {
          try {
            const id = file.replace(/\.json$/, '');
            if (!await this.isReadable(type, id, options.identity)) return undefined;
            return JSON.parse(await fs.readFile(path.join(dir, file), 'utf-8')) as T;
          } catch {
            return undefined;
          }
        }),
    );
    const valid: T[] = [];
    for (const item of results) {
      if (item !== undefined) valid.push(item as T);
    }
    return valid;
  }

  async loadTaskMetadata(type: string, id: string): Promise<TaskMetadata | undefined> {
    try {
      const parsed = JSON.parse(await fs.readFile(taskMetaFilePath(type, id), 'utf-8')) as TaskMetadata;
      return {
        ...parsed,
        identity: normalizeRuntimeIdentity(parsed.identity),
      };
    } catch (error: any) {
      if (error?.code === 'ENOENT' || error instanceof SyntaxError) return undefined;
      throw error;
    }
  }

  async acquireTaskClaim(
    type: string,
    id: string,
    ownerId: string,
    ttlMs = DEFAULT_TASK_CLAIM_TTL_MS,
  ): Promise<TaskClaim | null> {
    const key = claimMapKey(type, id);
    const current = this.claims.get(key);
    if (current && current.expiresAt > Date.now()) return null;
    const claim = createTaskClaim(type, id, ownerId, ttlMs);
    this.claims.set(key, claim);
    return claim;
  }

  async renewTaskClaim(claim: TaskClaim, ttlMs = DEFAULT_TASK_CLAIM_TTL_MS): Promise<boolean> {
    const current = this.claims.get(claimMapKey(claim.type, claim.id));
    if (!current || current.token !== claim.token || current.ownerId !== claim.ownerId) return false;
    const expiresAt = Date.now() + ttlMs;
    current.expiresAt = expiresAt;
    claim.expiresAt = expiresAt;
    return true;
  }

  async releaseTaskClaim(claim: TaskClaim): Promise<boolean> {
    const key = claimMapKey(claim.type, claim.id);
    const current = this.claims.get(key);
    if (!current || current.token !== claim.token || current.ownerId !== claim.ownerId) return false;
    this.claims.delete(key);
    return true;
  }

  async enqueueTask<T>(
    queue: string,
    id: string,
    payload: T,
    options: EnqueueTaskOptions = {},
  ): Promise<QueuedTask<T>> {
    const now = Date.now();
    const task: QueuedTask<T> = {
      id: safeSegment(id),
      queue: safeSegment(queue),
      status: 'pending',
      payload,
      enqueuedAt: now,
      availableAt: options.availableAt ?? now,
      updatedAt: now,
      attempts: 0,
      maxAttempts: normalizeMaxAttempts(options.maxAttempts),
    };
    await this.saveTask(queueStorageType(task.queue), task.id, task, { identity: options.identity });
    return task;
  }

  async claimNextTask<T>(
    queue: string,
    ownerId: string,
    ttlMs = DEFAULT_TASK_CLAIM_TTL_MS,
  ): Promise<QueuedTaskClaim<T> | null> {
    return this.withQueueLock(async () => {
      const safeQueue = safeSegment(queue);
      const tasks = await this.listQueuedTasks<T>(safeQueue);
      const now = Date.now();
      const eligible: QueuedTask<T>[] = [];
      for (const task of tasks) {
        if (task.status === 'running') {
          const activeClaim = this.claims.get(claimMapKey(queueStorageType(safeQueue), task.id));
          if (activeClaim && activeClaim.expiresAt > now) continue;
          if (task.attempts >= task.maxAttempts) {
            task.status = 'dead_letter';
            task.lastError = 'owner lease expired';
            task.updatedAt = now;
            delete task.ownerId;
            delete task.claimToken;
            await this.saveTask(queueStorageType(safeQueue), task.id, task);
            continue;
          }
          task.status = 'retry_wait';
          task.availableAt = now;
          task.lastError = 'owner lease expired';
          task.updatedAt = now;
          delete task.ownerId;
          delete task.claimToken;
          await this.saveTask(queueStorageType(safeQueue), task.id, task);
        }
        if ((task.status === 'pending' || task.status === 'retry_wait') && task.availableAt <= now) {
          eligible.push(task);
        }
      }
      eligible.sort(compareQueuedTasks);
      for (const task of eligible) {
        const claim = await this.acquireTaskClaim(queueStorageType(safeQueue), task.id, ownerId, ttlMs);
        if (!claim) continue;
        task.status = 'running';
        task.attempts += 1;
        task.ownerId = claim.ownerId;
        task.claimToken = claim.token;
        task.updatedAt = now;
        await this.saveTask(queueStorageType(safeQueue), task.id, task);
        return { task, claim };
      }
      return null;
    });
  }

  async completeQueuedTask<T>(claimed: QueuedTaskClaim<T>, result?: unknown): Promise<boolean> {
    return this.withQueueLock(async () => {
      if (!this.matchesQueueClaim(claimed)) return false;
      const task = await this.loadTask<QueuedTask<T>>(claimed.claim.type, claimed.task.id);
      if (!task || task.status !== 'running' || task.claimToken !== claimed.claim.token) return false;
      const now = Date.now();
      task.status = 'completed';
      task.updatedAt = now;
      task.completedAt = now;
      task.result = result;
      delete task.ownerId;
      delete task.claimToken;
      await this.saveTask(claimed.claim.type, task.id, task);
      return this.releaseTaskClaim(claimed.claim);
    });
  }

  async failQueuedTask<T>(
    claimed: QueuedTaskClaim<T>,
    error: string,
    retryDelayMs = DEFAULT_QUEUE_RETRY_DELAY_MS,
  ): Promise<QueuedTask<T> | null> {
    return this.withQueueLock(async () => {
      if (!this.matchesQueueClaim(claimed)) return null;
      const task = await this.loadTask<QueuedTask<T>>(claimed.claim.type, claimed.task.id);
      if (!task || task.status !== 'running' || task.claimToken !== claimed.claim.token) return null;
      const now = Date.now();
      task.status = task.attempts >= task.maxAttempts ? 'dead_letter' : 'retry_wait';
      task.availableAt = task.status === 'retry_wait' ? now + Math.max(0, retryDelayMs) : now;
      task.updatedAt = now;
      task.lastError = error;
      delete task.ownerId;
      delete task.claimToken;
      await this.saveTask(claimed.claim.type, task.id, task);
      await this.releaseTaskClaim(claimed.claim);
      return task;
    });
  }

  async listQueuedTasks<T>(queue: string): Promise<QueuedTask<T>[]> {
    const tasks = await this.listTasks<QueuedTask<T>>(queueStorageType(queue));
    return tasks.sort(compareQueuedTasks);
  }

  async requeueQueuedTask<T>(
    queue: string,
    id: string,
    options: RequeueTaskOptions = {},
  ): Promise<QueuedTask<T> | null> {
    return this.withQueueLock(async () => {
      const safeQueue = safeSegment(queue);
      const safeId = safeSegment(id);
      const storageType = queueStorageType(safeQueue);
      const task = await this.loadTask<QueuedTask<T>>(storageType, safeId);
      if (!task || (task.status !== 'dead_letter' && task.status !== 'retry_wait')) return null;
      const now = Date.now();
      task.status = 'pending';
      task.attempts = 0;
      task.maxAttempts = options.maxAttempts === undefined
        ? task.maxAttempts
        : normalizeMaxAttempts(options.maxAttempts);
      task.availableAt = now;
      task.updatedAt = now;
      task.requeueCount = (task.requeueCount || 0) + 1;
      task.lastRequeuedAt = now;
      delete task.ownerId;
      delete task.claimToken;
      delete task.lastError;
      delete task.completedAt;
      delete task.result;
      this.claims.delete(claimMapKey(storageType, safeId));
      await this.saveTask(storageType, safeId, task);
      return task;
    });
  }

  private matchesQueueClaim<T>(claimed: QueuedTaskClaim<T>): boolean {
    return claimed.claim.type === queueStorageType(claimed.task.queue)
      && claimed.claim.id === safeSegment(claimed.task.id);
  }

  private async withQueueLock<T>(operation: () => Promise<T>): Promise<T> {
    const previous = this.queueOperation;
    let release!: () => void;
    this.queueOperation = new Promise<void>(resolve => {
      release = resolve;
    });
    await previous;
    try {
      return await operation();
    } finally {
      release();
    }
  }

  private async saveTaskMetadata(type: string, id: string, identity?: RuntimeIdentityContext): Promise<void> {
    const record = runtimeIdentityRecord(identity);
    if (!record) return;
    const fp = taskMetaFilePath(type, id);
    await fs.mkdir(path.dirname(fp), { recursive: true });
    const metadata: TaskMetadata = {
      schema_version: 1,
      type: safeSegment(type),
      id: safeSegment(id),
      updated_at: new Date().toISOString(),
      identity: record,
    };
    await fs.writeFile(fp, JSON.stringify(metadata, null, 2), 'utf-8');
  }

  private async assertReadable(type: string, id: string, identity?: RuntimeIdentityContext): Promise<void> {
    const metadata = await this.loadTaskMetadata(type, id);
    assertRuntimeIdentityScope(identity, metadata?.identity, `task:${safeSegment(type)}:${safeSegment(id)}`);
  }

  private async isReadable(type: string, id: string, identity?: RuntimeIdentityContext): Promise<boolean> {
    const metadata = await this.loadTaskMetadata(type, id);
    return !findRuntimeIdentityScopeMismatch(identity, metadata?.identity);
  }
}

type RedisLikeClient = {
  connect?: () => Promise<void>;
  isOpen?: boolean;
  get: (key: string) => Promise<string | null>;
  set: (...args: any[]) => Promise<unknown>;
  eval?: (...args: any[]) => Promise<unknown>;
  close?: () => void | Promise<void>;
};

export class RedisTaskStore implements DurableTaskStore {
  private client: RedisLikeClient | null = null;

  constructor(
    private readonly redisUrl: string,
    private readonly keyPrefix = process.env.XIAOBA_REDIS_TASK_KEY_PREFIX || 'xiaoba:task:',
    private readonly clientFactory?: () => RedisLikeClient,
  ) {}

  async saveTask<T>(type: string, id: string, data: T, options: TaskStoreWriteOptions = {}): Promise<void> {
    const safeType = safeSegment(type);
    const safeId = safeSegment(id);
    await this.eval(
      `local ids = {}
       local current = redis.call('GET', KEYS[2])
       if current then
         local ok, decoded = pcall(cjson.decode, current)
         if ok and type(decoded) == 'table' then ids = decoded end
       end
       local found = false
       for _, value in ipairs(ids) do
         if value == ARGV[1] then found = true break end
       end
       if not found then table.insert(ids, ARGV[1]) end
       redis.call('SET', KEYS[1], ARGV[2])
       redis.call('SET', KEYS[2], cjson.encode(ids))
       return 1`,
      [this.taskKey(safeType, safeId), this.indexKey(safeType)],
      [safeId, JSON.stringify(data)],
    );
    const metadata = this.buildTaskMetadata(safeType, safeId, options.identity);
    if (metadata) {
      await (await this.ensureClient()).set(this.taskMetaKey(safeType, safeId), JSON.stringify(metadata));
    }
  }

  async loadTask<T>(type: string, id: string, options: TaskStoreReadOptions = {}): Promise<T | undefined> {
    const safeType = safeSegment(type);
    const safeId = safeSegment(id);
    const metadata = await this.loadTaskMetadata(safeType, safeId);
    assertRuntimeIdentityScope(options.identity, metadata?.identity, `task:${safeType}:${safeId}`);
    const content = await (await this.ensureClient()).get(this.taskKey(safeType, safeId));
    if (!content) return undefined;
    try {
      return JSON.parse(content) as T;
    } catch {
      return undefined;
    }
  }

  async deleteTask(type: string, id: string): Promise<void> {
    const safeType = safeSegment(type);
    const safeId = safeSegment(id);
    await this.eval(
      `local ids = {}
       local current = redis.call('GET', KEYS[2])
       if current then
         local ok, decoded = pcall(cjson.decode, current)
         if ok and type(decoded) == 'table' then ids = decoded end
       end
       local remaining = {}
       for _, value in ipairs(ids) do
         if value ~= ARGV[1] then table.insert(remaining, value) end
       end
       redis.call('DEL', KEYS[1])
       redis.call('DEL', KEYS[3])
       if #remaining == 0 then
         redis.call('DEL', KEYS[2])
       else
         redis.call('SET', KEYS[2], cjson.encode(remaining))
       end
       return 1`,
      [this.taskKey(safeType, safeId), this.indexKey(safeType), this.taskMetaKey(safeType, safeId)],
      [safeId],
    );
  }

  async loadTaskMetadata(type: string, id: string): Promise<TaskMetadata | undefined> {
    const content = await (await this.ensureClient()).get(this.taskMetaKey(safeSegment(type), safeSegment(id)));
    if (!content) return undefined;
    try {
      const parsed = JSON.parse(content) as TaskMetadata;
      return {
        ...parsed,
        identity: normalizeRuntimeIdentity(parsed.identity),
      };
    } catch {
      return undefined;
    }
  }

  async listTasks<T>(type: string, options: TaskStoreReadOptions = {}): Promise<T[]> {
    const safeType = safeSegment(type);
    const client = await this.ensureClient();
    const rawIndex = await client.get(this.indexKey(safeType));
    let ids: string[] = [];
    try {
      const parsed = JSON.parse(rawIndex || '[]');
      if (Array.isArray(parsed)) ids = parsed.filter(item => typeof item === 'string');
    } catch {
      return [];
    }
    const tasks = await Promise.all(ids.map(async id => {
      const metadata = await this.loadTaskMetadata(safeType, id);
      if (findRuntimeIdentityScopeMismatch(options.identity, metadata?.identity)) return undefined;
      return this.loadTask<T>(safeType, id, options);
    }));
    const valid: T[] = [];
    for (const item of tasks) {
      if (item !== undefined) valid.push(item as T);
    }
    return valid;
  }

  async acquireTaskClaim(
    type: string,
    id: string,
    ownerId: string,
    ttlMs = DEFAULT_TASK_CLAIM_TTL_MS,
  ): Promise<TaskClaim | null> {
    const claim = createTaskClaim(type, id, ownerId, ttlMs);
    const client = await this.ensureClient();
    const result = client instanceof RedisRespClient
      ? await client.set(this.claimKey(claim.type, claim.id), JSON.stringify(claim), { nx: true, px: ttlMs })
      : await client.set(this.claimKey(claim.type, claim.id), JSON.stringify(claim), { NX: true, PX: ttlMs });
    return result === 'OK' ? claim : null;
  }

  async renewTaskClaim(claim: TaskClaim, ttlMs = DEFAULT_TASK_CLAIM_TTL_MS): Promise<boolean> {
    const expiresAt = Date.now() + ttlMs;
    const result = await this.eval(
      `local current = redis.call('GET', KEYS[1])
       if not current then return 0 end
       local ok, decoded = pcall(cjson.decode, current)
       if not ok or decoded.token ~= ARGV[1] or decoded.ownerId ~= ARGV[2] then return 0 end
       decoded.expiresAt = tonumber(ARGV[3])
       redis.call('SET', KEYS[1], cjson.encode(decoded), 'PX', ARGV[4])
       return 1`,
      [this.claimKey(claim.type, claim.id)],
      [claim.token, claim.ownerId, String(expiresAt), String(ttlMs)],
    );
    if (Number(result) === 1) claim.expiresAt = expiresAt;
    return Number(result) === 1;
  }

  async releaseTaskClaim(claim: TaskClaim): Promise<boolean> {
    const result = await this.eval(
      `local current = redis.call('GET', KEYS[1])
       if not current then return 0 end
       local ok, decoded = pcall(cjson.decode, current)
       if not ok or decoded.token ~= ARGV[1] or decoded.ownerId ~= ARGV[2] then return 0 end
       return redis.call('DEL', KEYS[1])`,
      [this.claimKey(claim.type, claim.id)],
      [claim.token, claim.ownerId],
    );
    return Number(result) === 1;
  }

  async enqueueTask<T>(
    queue: string,
    id: string,
    payload: T,
    options: EnqueueTaskOptions = {},
  ): Promise<QueuedTask<T>> {
    const safeQueue = safeSegment(queue);
    const now = Date.now();
    const task: QueuedTask<T> = {
      id: safeSegment(id),
      queue: safeQueue,
      status: 'pending',
      payload,
      enqueuedAt: now,
      availableAt: options.availableAt ?? now,
      updatedAt: now,
      attempts: 0,
      maxAttempts: normalizeMaxAttempts(options.maxAttempts),
    };
    await this.saveTask(queueStorageType(safeQueue), task.id, task, { identity: options.identity });
    return task;
  }

  async claimNextTask<T>(
    queue: string,
    ownerId: string,
    ttlMs = DEFAULT_TASK_CLAIM_TTL_MS,
  ): Promise<QueuedTaskClaim<T> | null> {
    const safeQueue = safeSegment(queue);
    const storageType = queueStorageType(safeQueue);
    const safeOwnerId = safeSegment(ownerId);
    const token = randomUUID();
    const now = Date.now();
    const expiresAt = now + ttlMs;
    const result = await this.eval(
      `local current = redis.call('GET', KEYS[1])
       if not current then return nil end
       local ok, ids = pcall(cjson.decode, current)
       if not ok or type(ids) ~= 'table' then return nil end
       local selected = nil
       local selectedKey = nil
       for _, id in ipairs(ids) do
         local taskKey = ARGV[1] .. id
         local raw = redis.call('GET', taskKey)
         if raw then
           local taskOk, task = pcall(cjson.decode, raw)
           if taskOk and task.status == 'running' and redis.call('EXISTS', taskKey .. ':claim') == 0 then
             if tonumber(task.attempts or 0) >= tonumber(task.maxAttempts or 1) then
               task.status = 'dead_letter'
             else
               task.status = 'retry_wait'
               task.availableAt = tonumber(ARGV[2])
             end
             task.lastError = 'owner lease expired'
             task.ownerId = nil
             task.claimToken = nil
             task.updatedAt = tonumber(ARGV[2])
             redis.call('SET', taskKey, cjson.encode(task))
           end
           if taskOk and (task.status == 'pending' or task.status == 'retry_wait')
             and tonumber(task.availableAt or 0) <= tonumber(ARGV[2]) then
             if not selected
               or tonumber(task.enqueuedAt or 0) < tonumber(selected.enqueuedAt or 0)
               or (tonumber(task.enqueuedAt or 0) == tonumber(selected.enqueuedAt or 0)
                 and tostring(task.id) < tostring(selected.id)) then
               selected = task
               selectedKey = taskKey
             end
           end
         end
       end
       if not selected then return nil end
       local claimKey = selectedKey .. ':claim'
       local claim = {
         type = ARGV[3],
         id = selected.id,
         ownerId = ARGV[4],
         token = ARGV[5],
         expiresAt = tonumber(ARGV[6])
       }
       local acquired = redis.call('SET', claimKey, cjson.encode(claim), 'NX', 'PX', ARGV[7])
       if not acquired then return nil end
       selected.status = 'running'
       selected.attempts = tonumber(selected.attempts or 0) + 1
       selected.ownerId = ARGV[4]
       selected.claimToken = ARGV[5]
       selected.updatedAt = tonumber(ARGV[2])
       redis.call('SET', selectedKey, cjson.encode(selected))
       return cjson.encode(selected)`,
      [this.indexKey(storageType)],
      [
        `${this.keyPrefix}${storageType}:`,
        String(now),
        storageType,
        safeOwnerId,
        token,
        String(expiresAt),
        String(ttlMs),
      ],
    );
    if (!result) return null;
    const task = JSON.parse(String(result)) as QueuedTask<T>;
    return {
      task,
      claim: {
        type: storageType,
        id: task.id,
        ownerId: safeOwnerId,
        token,
        expiresAt,
      },
    };
  }

  async completeQueuedTask<T>(claimed: QueuedTaskClaim<T>, result?: unknown): Promise<boolean> {
    const now = Date.now();
    const updated = await this.eval(
      `local claimRaw = redis.call('GET', KEYS[2])
       if not claimRaw then return 0 end
       local claimOk, claim = pcall(cjson.decode, claimRaw)
       if not claimOk or claim.token ~= ARGV[1] or claim.ownerId ~= ARGV[2] then return 0 end
       local taskRaw = redis.call('GET', KEYS[1])
       if not taskRaw then return 0 end
       local taskOk, task = pcall(cjson.decode, taskRaw)
       if not taskOk or task.status ~= 'running' or task.claimToken ~= ARGV[1] then return 0 end
       task.status = 'completed'
       task.updatedAt = tonumber(ARGV[3])
       task.completedAt = tonumber(ARGV[3])
       task.ownerId = nil
       task.claimToken = nil
       if ARGV[4] ~= '' then task.result = cjson.decode(ARGV[4]) end
       redis.call('SET', KEYS[1], cjson.encode(task))
       redis.call('DEL', KEYS[2])
       return 1`,
      [this.taskKey(claimed.claim.type, claimed.claim.id), this.claimKey(claimed.claim.type, claimed.claim.id)],
      [claimed.claim.token, claimed.claim.ownerId, String(now), result === undefined ? '' : JSON.stringify(result)],
    );
    return Number(updated) === 1;
  }

  async failQueuedTask<T>(
    claimed: QueuedTaskClaim<T>,
    error: string,
    retryDelayMs = DEFAULT_QUEUE_RETRY_DELAY_MS,
  ): Promise<QueuedTask<T> | null> {
    const now = Date.now();
    const result = await this.eval(
      `local claimRaw = redis.call('GET', KEYS[2])
       if not claimRaw then return nil end
       local claimOk, claim = pcall(cjson.decode, claimRaw)
       if not claimOk or claim.token ~= ARGV[1] or claim.ownerId ~= ARGV[2] then return nil end
       local taskRaw = redis.call('GET', KEYS[1])
       if not taskRaw then return nil end
       local taskOk, task = pcall(cjson.decode, taskRaw)
       if not taskOk or task.status ~= 'running' or task.claimToken ~= ARGV[1] then return nil end
       if tonumber(task.attempts or 0) >= tonumber(task.maxAttempts or 1) then
         task.status = 'dead_letter'
         task.availableAt = tonumber(ARGV[3])
       else
         task.status = 'retry_wait'
         task.availableAt = tonumber(ARGV[3]) + tonumber(ARGV[4])
       end
       task.updatedAt = tonumber(ARGV[3])
       task.lastError = ARGV[5]
       task.ownerId = nil
       task.claimToken = nil
       redis.call('SET', KEYS[1], cjson.encode(task))
       redis.call('DEL', KEYS[2])
       return cjson.encode(task)`,
      [this.taskKey(claimed.claim.type, claimed.claim.id), this.claimKey(claimed.claim.type, claimed.claim.id)],
      [
        claimed.claim.token,
        claimed.claim.ownerId,
        String(now),
        String(Math.max(0, retryDelayMs)),
        error,
      ],
    );
    return result ? JSON.parse(String(result)) as QueuedTask<T> : null;
  }

  async listQueuedTasks<T>(queue: string): Promise<QueuedTask<T>[]> {
    const tasks = await this.listTasks<QueuedTask<T>>(queueStorageType(queue));
    return tasks.sort(compareQueuedTasks);
  }

  async requeueQueuedTask<T>(
    queue: string,
    id: string,
    options: RequeueTaskOptions = {},
  ): Promise<QueuedTask<T> | null> {
    const safeQueue = safeSegment(queue);
    const storageType = queueStorageType(safeQueue);
    const safeId = safeSegment(id);
    const now = Date.now();
    const result = await this.eval(
      `local taskRaw = redis.call('GET', KEYS[1])
       if not taskRaw then return nil end
       local taskOk, task = pcall(cjson.decode, taskRaw)
       if not taskOk or (task.status ~= 'dead_letter' and task.status ~= 'retry_wait') then return nil end
       task.status = 'pending'
       task.attempts = 0
       if ARGV[1] ~= '' then task.maxAttempts = tonumber(ARGV[1]) end
       task.availableAt = tonumber(ARGV[2])
       task.updatedAt = tonumber(ARGV[2])
       task.requeueCount = tonumber(task.requeueCount or 0) + 1
       task.lastRequeuedAt = tonumber(ARGV[2])
       task.ownerId = nil
       task.claimToken = nil
       task.lastError = nil
       task.completedAt = nil
       task.result = nil
       redis.call('SET', KEYS[1], cjson.encode(task))
       redis.call('DEL', KEYS[2])
       return cjson.encode(task)`,
      [this.taskKey(storageType, safeId), this.claimKey(storageType, safeId)],
      [
        options.maxAttempts === undefined ? '' : String(normalizeMaxAttempts(options.maxAttempts)),
        String(now),
      ],
    );
    return result ? JSON.parse(String(result)) as QueuedTask<T> : null;
  }

  async close(): Promise<void> {
    await this.client?.close?.();
    this.client = null;
  }

  private taskKey(type: string, id: string): string {
    return `${this.keyPrefix}${type}:${id}`;
  }

  private indexKey(type: string): string {
    return `${this.keyPrefix}${type}:__index`;
  }

  private claimKey(type: string, id: string): string {
    return `${this.taskKey(safeSegment(type), safeSegment(id))}:claim`;
  }

  private taskMetaKey(type: string, id: string): string {
    return `${this.taskKey(safeSegment(type), safeSegment(id))}:meta`;
  }

  private buildTaskMetadata(type: string, id: string, identity?: RuntimeIdentityContext): TaskMetadata | null {
    const record = runtimeIdentityRecord(identity);
    if (!record) return null;
    return {
      schema_version: 1,
      type,
      id,
      updated_at: new Date().toISOString(),
      identity: record,
    };
  }

  private async ensureClient(): Promise<RedisLikeClient> {
    if (!this.client) this.client = this.clientFactory ? this.clientFactory() : this.createRedisClient();
    if (this.client.connect && !this.client.isOpen) await this.client.connect();
    return this.client;
  }

  private createRedisClient(): RedisLikeClient {
    try {
      const redisModule = require('redis');
      if (typeof redisModule.createClient === 'function') {
        return redisModule.createClient({ url: this.redisUrl });
      }
    } catch {
      // The built-in RESP adapter is sufficient for the narrow task-store contract.
    }
    return new RedisRespClient({ url: this.redisUrl });
  }

  private async eval(script: string, keys: string[], args: string[]): Promise<unknown> {
    const client = await this.ensureClient();
    if (client instanceof RedisRespClient) return client.eval(script, keys, args);
    if (!client.eval) throw new Error('Redis client does not support EVAL.');
    return client.eval(script, { keys, arguments: args });
  }
}

export class TaskStore {
  private static instance: TaskStore | null = null;
  private static shutdownRegistered = false;

  constructor(private readonly backend: DurableTaskStore = createTaskStore()) {}

  static getInstance(): TaskStore {
    if (!TaskStore.instance) TaskStore.instance = new TaskStore();
    if (!TaskStore.shutdownRegistered) {
      TaskStore.shutdownRegistered = true;
      GracefulShutdown.addHandler('task-store', async () => {
        await TaskStore.instance?.close();
      });
    }
    return TaskStore.instance;
  }

  static setInstanceForTest(store: TaskStore | null): void {
    TaskStore.instance = store;
  }

  async saveTask<T>(type: string, id: string, data: T, options?: TaskStoreWriteOptions): Promise<boolean> {
    try {
      await this.backend.saveTask(type, id, data, options);
      return true;
    } catch (err) {
      Logger.error(`Save task failed [${type}:${id}]: ${err}`);
      return false;
    }
  }

  async loadTask<T>(type: string, id: string, options?: TaskStoreReadOptions): Promise<T | undefined> {
    try {
      return await this.backend.loadTask<T>(type, id, options);
    } catch (err) {
      Logger.error(`Load task failed [${type}:${id}]: ${err}`);
      return undefined;
    }
  }

  async loadTaskMetadata(type: string, id: string): Promise<TaskMetadata | undefined> {
    try {
      return await this.backend.loadTaskMetadata?.(type, id);
    } catch (err) {
      Logger.error(`Load task metadata failed [${type}:${id}]: ${err}`);
      return undefined;
    }
  }

  async deleteTask(type: string, id: string): Promise<void> {
    try {
      await this.backend.deleteTask(type, id);
    } catch (err) {
      Logger.error(`Delete task failed [${type}:${id}]: ${err}`);
    }
  }

  async listTasks<T>(type: string, options?: TaskStoreReadOptions): Promise<T[]> {
    try {
      return await this.backend.listTasks<T>(type, options);
    } catch (err) {
      Logger.error(`List tasks failed [${type}]: ${err}`);
      return [];
    }
  }

  async acquireTaskClaim(
    type: string,
    id: string,
    ownerId: string,
    ttlMs?: number,
  ): Promise<TaskClaim | null> {
    try {
      return await this.backend.acquireTaskClaim(type, id, ownerId, ttlMs);
    } catch (err) {
      Logger.error(`Acquire task claim failed [${type}:${id} owner=${ownerId}]: ${err}`);
      return null;
    }
  }

  async renewTaskClaim(claim: TaskClaim, ttlMs?: number): Promise<boolean> {
    try {
      return await this.backend.renewTaskClaim(claim, ttlMs);
    } catch (err) {
      Logger.error(`Renew task claim failed [${claim.type}:${claim.id} owner=${claim.ownerId}]: ${err}`);
      return false;
    }
  }

  async releaseTaskClaim(claim: TaskClaim): Promise<boolean> {
    try {
      return await this.backend.releaseTaskClaim(claim);
    } catch (err) {
      Logger.error(`Release task claim failed [${claim.type}:${claim.id} owner=${claim.ownerId}]: ${err}`);
      return false;
    }
  }

  async enqueueTask<T>(
    queue: string,
    id: string,
    payload: T,
    options?: EnqueueTaskOptions,
  ): Promise<QueuedTask<T> | null> {
    try {
      return await this.backend.enqueueTask(queue, id, payload, options);
    } catch (err) {
      Logger.error(`Enqueue task failed [${queue}:${id}]: ${err}`);
      return null;
    }
  }

  async claimNextTask<T>(
    queue: string,
    ownerId: string,
    ttlMs?: number,
  ): Promise<QueuedTaskClaim<T> | null> {
    try {
      return await this.backend.claimNextTask<T>(queue, ownerId, ttlMs);
    } catch (err) {
      Logger.error(`Claim next task failed [${queue} owner=${ownerId}]: ${err}`);
      return null;
    }
  }

  async completeQueuedTask<T>(claimed: QueuedTaskClaim<T>, result?: unknown): Promise<boolean> {
    try {
      return await this.backend.completeQueuedTask(claimed, result);
    } catch (err) {
      Logger.error(`Complete queued task failed [${claimed.task.queue}:${claimed.task.id}]: ${err}`);
      return false;
    }
  }

  async failQueuedTask<T>(
    claimed: QueuedTaskClaim<T>,
    error: string,
    retryDelayMs?: number,
  ): Promise<QueuedTask<T> | null> {
    try {
      return await this.backend.failQueuedTask(claimed, error, retryDelayMs);
    } catch (err) {
      Logger.error(`Fail queued task failed [${claimed.task.queue}:${claimed.task.id}]: ${err}`);
      return null;
    }
  }

  async listQueuedTasks<T>(queue: string): Promise<QueuedTask<T>[]> {
    try {
      return await this.backend.listQueuedTasks<T>(queue);
    } catch (err) {
      Logger.error(`List queued tasks failed [${queue}]: ${err}`);
      return [];
    }
  }

  async requeueQueuedTask<T>(
    queue: string,
    id: string,
    options?: RequeueTaskOptions,
  ): Promise<QueuedTask<T> | null> {
    try {
      return await this.backend.requeueQueuedTask<T>(queue, id, options);
    } catch (err) {
      Logger.error(`Requeue task failed [${queue}:${id}]: ${err}`);
      return null;
    }
  }

  async close(): Promise<void> {
    await this.backend.close?.();
  }
}

function claimMapKey(type: string, id: string): string {
  return `${safeSegment(type)}:${safeSegment(id)}`;
}

function createTaskClaim(type: string, id: string, ownerId: string, ttlMs: number): TaskClaim {
  return {
    type: safeSegment(type),
    id: safeSegment(id),
    ownerId: safeSegment(ownerId),
    token: randomUUID(),
    expiresAt: Date.now() + ttlMs,
  };
}

function queueStorageType(queue: string): string {
  return `queue_${safeSegment(queue)}`;
}

function normalizeMaxAttempts(value: number | undefined): number {
  if (!Number.isFinite(value)) return DEFAULT_QUEUE_MAX_ATTEMPTS;
  return Math.max(1, Math.floor(value!));
}

function compareQueuedTasks<T>(left: QueuedTask<T>, right: QueuedTask<T>): number {
  return left.enqueuedAt - right.enqueuedAt || left.id.localeCompare(right.id);
}

function positiveInteger(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 1 ? Math.floor(parsed) : fallback;
}

function nonNegativeInteger(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? Math.floor(parsed) : fallback;
}

function createTaskStore(): DurableTaskStore {
  const config = resolveStateBackendConfig();
  if (config.durableTask === 'redis') {
    if (!config.redisUrl) {
      throw new Error('Redis task storage requires XIAOBA_REDIS_URL or REDIS_URL.');
    }
    return new RedisTaskStore(config.redisUrl);
  }
  return new FileSystemTaskStore();
}
