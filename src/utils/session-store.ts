import * as fs from 'fs/promises';
import * as path from 'path';
import { randomUUID } from 'crypto';
import { Message } from '../types';
import { Logger } from './logger';
import { RedisRespClient } from './redis-resp-client';
import { resolveStateBackendConfig } from './state-backend-config';
import {
  RuntimeIdentityContext,
  assertRuntimeIdentityScope,
  normalizeRuntimeIdentity,
  runtimeIdentityRecord,
} from '../types/runtime-identity';

const PERSISTENT_SYSTEM_PREFIXES = [
  '[compact_boundary]',
  '[session_memory]',
  '[im_visible_transcript]',
  '[last_turn_anchor]',
];
const DEFAULT_LEASE_TTL_MS = 120_000;
const DEFAULT_IDEMPOTENCY_TTL_MS = 24 * 60 * 60 * 1000;

export interface SessionSnapshot {
  messages: Message[];
  version: number;
  identity?: RuntimeIdentityContext;
}

export interface SessionSaveOptions {
  identity?: RuntimeIdentityContext;
}

export interface SessionReadOptions {
  identity?: RuntimeIdentityContext;
}

export interface SessionLease {
  sessionKey: string;
  token: string;
  expiresAt: number;
}

export type MessageClaim =
  | { status: 'claimed' }
  | { status: 'pending' }
  | { status: 'completed'; result?: string };

export interface DurableSessionStore {
  saveContext(sessionKey: string, messages: Message[], expectedVersion?: number, options?: SessionSaveOptions): Promise<number>;
  loadContext(sessionKey: string, options?: SessionReadOptions): Promise<SessionSnapshot>;
  hasSession(sessionKey: string): Promise<boolean>;
  deleteSession(sessionKey: string): Promise<void>;
  acquireLease(sessionKey: string, ttlMs?: number): Promise<SessionLease | null>;
  renewLease(lease: SessionLease, ttlMs?: number): Promise<boolean>;
  releaseLease(lease: SessionLease): Promise<void>;
  claimMessage(sessionKey: string, messageId: string, ttlMs?: number): Promise<MessageClaim>;
  completeMessage(sessionKey: string, messageId: string, result?: string, ttlMs?: number): Promise<void>;
  releaseMessageClaim(sessionKey: string, messageId: string): Promise<void>;
  close?(): Promise<void>;
}

function sessionsDir(): string {
  return path.resolve(process.cwd(), 'data', 'sessions');
}

function keyToFilename(key: string): string {
  return key.replace(/[^a-zA-Z0-9_-]/g, '_') + '.jsonl';
}

function filePath(key: string): string {
  return path.join(sessionsDir(), keyToFilename(key));
}

function metaFilePath(key: string): string {
  return path.join(sessionsDir(), `${keyToFilename(key)}.meta.json`);
}

function shouldPersistMessage(message: Message): boolean {
  if ((message as any).__injected) return false;
  if (message.role !== 'system') return true;
  const content = message.content;
  return typeof content === 'string'
    && PERSISTENT_SYSTEM_PREFIXES.some(prefix => content.startsWith(prefix));
}

function serializeMessages(messages: Message[]): string {
  return messages
    .filter(shouldPersistMessage)
    .map(message => JSON.stringify(message))
    .join('\n') + '\n';
}

function parseJsonlMessages(content: string, sessionKey: string, source: string): Message[] {
  if (!content.trim()) return [];
  const messages: Message[] = [];
  for (const line of content.trim().split('\n')) {
    try {
      messages.push(JSON.parse(line) as Message);
    } catch {
      Logger.warning(`Skipping corrupted ${source} JSONL line [${sessionKey}]: ${line.slice(0, 50)}`);
    }
  }
  return messages;
}

function parseRedisSnapshot(content: string | null, sessionKey: string): SessionSnapshot {
  if (!content) return { messages: [], version: 0 };
  try {
    const envelope = JSON.parse(content);
    if (
      envelope
      && typeof envelope === 'object'
      && Number.isInteger(envelope.version)
      && typeof envelope.payload === 'string'
    ) {
      return {
        messages: parseJsonlMessages(envelope.payload, sessionKey, 'redis session'),
        version: envelope.version,
        identity: normalizeRuntimeIdentity(envelope.identity),
      };
    }
  } catch {
    // Legacy Redis values used raw JSONL and remain readable during migration.
  }
  return {
    messages: parseJsonlMessages(content, sessionKey, 'redis session'),
    version: 0,
  };
}

export class FileSystemSessionStore implements DurableSessionStore {
  private readonly versions = new Map<string, number>();
  private readonly leases = new Map<string, SessionLease>();
  private readonly messageClaims = new Map<string, { state: 'pending' | 'completed'; result?: string; expiresAt: number }>();

  async saveContext(
    sessionKey: string,
    messages: Message[],
    expectedVersion?: number,
    options: SessionSaveOptions = {},
  ): Promise<number> {
    await fs.mkdir(sessionsDir(), { recursive: true });
    const currentVersion = this.versions.get(sessionKey) || 0;
    if (expectedVersion !== undefined && expectedVersion !== currentVersion) {
      throw new Error(`SESSION_VERSION_CONFLICT expected=${expectedVersion} actual=${currentVersion}`);
    }
    await fs.writeFile(filePath(sessionKey), serializeMessages(messages), 'utf-8');
    const identity = runtimeIdentityRecord(options.identity);
    if (identity) {
      await fs.writeFile(metaFilePath(sessionKey), JSON.stringify({
        schema_version: 1,
        session_key: sessionKey,
        identity,
        updated_at: new Date().toISOString(),
      }, null, 2), 'utf-8');
    }
    const nextVersion = currentVersion + 1;
    this.versions.set(sessionKey, nextVersion);
    return nextVersion;
  }

  async loadContext(sessionKey: string, options: SessionReadOptions = {}): Promise<SessionSnapshot> {
    try {
      const content = await fs.readFile(filePath(sessionKey), 'utf-8');
      const snapshot = {
        messages: parseJsonlMessages(content, sessionKey, 'session'),
        version: this.versions.get(sessionKey) || 0,
        identity: await this.loadIdentity(sessionKey),
      };
      assertRuntimeIdentityScope(options.identity, snapshot.identity, `session:${sessionKey}`);
      return snapshot;
    } catch (error: any) {
      if (error?.code === 'ENOENT') return { messages: [], version: 0 };
      throw error;
    }
  }

  async hasSession(sessionKey: string): Promise<boolean> {
    try {
      await fs.access(filePath(sessionKey));
      return true;
    } catch {
      return false;
    }
  }

  async deleteSession(sessionKey: string): Promise<void> {
    await fs.rm(filePath(sessionKey), { force: true });
    await fs.rm(metaFilePath(sessionKey), { force: true });
    this.versions.delete(sessionKey);
  }

  private async loadIdentity(sessionKey: string): Promise<RuntimeIdentityContext | undefined> {
    try {
      const parsed = JSON.parse(await fs.readFile(metaFilePath(sessionKey), 'utf-8'));
      return normalizeRuntimeIdentity(parsed?.identity);
    } catch {
      return undefined;
    }
  }

  async acquireLease(sessionKey: string, ttlMs = DEFAULT_LEASE_TTL_MS): Promise<SessionLease | null> {
    const existing = this.leases.get(sessionKey);
    if (existing && existing.expiresAt > Date.now()) return null;
    const lease = { sessionKey, token: randomUUID(), expiresAt: Date.now() + ttlMs };
    this.leases.set(sessionKey, lease);
    return lease;
  }

  async renewLease(lease: SessionLease, ttlMs = DEFAULT_LEASE_TTL_MS): Promise<boolean> {
    const current = this.leases.get(lease.sessionKey);
    if (!current || current.token !== lease.token) return false;
    current.expiresAt = Date.now() + ttlMs;
    lease.expiresAt = current.expiresAt;
    return true;
  }

  async releaseLease(lease: SessionLease): Promise<void> {
    if (this.leases.get(lease.sessionKey)?.token === lease.token) {
      this.leases.delete(lease.sessionKey);
    }
  }

  async claimMessage(sessionKey: string, messageId: string, ttlMs = DEFAULT_IDEMPOTENCY_TTL_MS): Promise<MessageClaim> {
    const key = `${sessionKey}:${messageId}`;
    const existing = this.messageClaims.get(key);
    if (existing && existing.expiresAt > Date.now()) {
      return existing.state === 'completed'
        ? { status: 'completed', result: existing.result }
        : { status: 'pending' };
    }
    this.messageClaims.set(key, { state: 'pending', expiresAt: Date.now() + ttlMs });
    return { status: 'claimed' };
  }

  async completeMessage(sessionKey: string, messageId: string, result?: string, ttlMs = DEFAULT_IDEMPOTENCY_TTL_MS): Promise<void> {
    this.messageClaims.set(`${sessionKey}:${messageId}`, {
      state: 'completed',
      result,
      expiresAt: Date.now() + ttlMs,
    });
  }

  async releaseMessageClaim(sessionKey: string, messageId: string): Promise<void> {
    const key = `${sessionKey}:${messageId}`;
    if (this.messageClaims.get(key)?.state === 'pending') this.messageClaims.delete(key);
  }
}

type RedisLikeClient = {
  connect?: () => Promise<void>;
  isOpen?: boolean;
  get: (key: string) => Promise<string | null>;
  exists: (key: string) => Promise<number>;
  del: (key: string) => Promise<number>;
  set: (...args: any[]) => Promise<unknown>;
  eval?: (...args: any[]) => Promise<unknown>;
  close?: () => void | Promise<void>;
};

export class RedisSessionStore implements DurableSessionStore {
  private client: RedisLikeClient | null = null;

  constructor(
    private readonly redisUrl: string,
    private readonly keyPrefix = process.env.XIAOBA_REDIS_KEY_PREFIX || 'xiaoba:session:',
    private readonly clientFactory?: () => RedisLikeClient,
  ) {}

  async saveContext(
    sessionKey: string,
    messages: Message[],
    expectedVersion?: number,
    options: SessionSaveOptions = {},
  ): Promise<number> {
    const client = await this.ensureClient();
    const key = this.redisKey(sessionKey);
    const expected = expectedVersion ?? (await this.loadContext(sessionKey, { identity: options.identity })).version;
    const nextVersion = expected + 1;
    const value = JSON.stringify({
      version: nextVersion,
      payload: serializeMessages(messages),
      identity: runtimeIdentityRecord(options.identity),
    });
    const result = await this.eval(
      client,
      `local current = redis.call('GET', KEYS[1])
       local version = 0
       if current then
         local ok, decoded = pcall(cjson.decode, current)
         if ok and decoded.version then version = tonumber(decoded.version) end
       end
       if version ~= tonumber(ARGV[1]) then return -1 end
       redis.call('SET', KEYS[1], ARGV[2])
       return tonumber(ARGV[1]) + 1`,
      [key],
      [String(expected), value],
    );
    if (Number(result) < 0) {
      throw new Error(`SESSION_VERSION_CONFLICT expected=${expected}`);
    }
    return Number(result);
  }

  async loadContext(sessionKey: string, options: SessionReadOptions = {}): Promise<SessionSnapshot> {
    const snapshot = parseRedisSnapshot(await (await this.ensureClient()).get(this.redisKey(sessionKey)), sessionKey);
    assertRuntimeIdentityScope(options.identity, snapshot.identity, `session:${sessionKey}`);
    return snapshot;
  }

  async hasSession(sessionKey: string): Promise<boolean> {
    return (await (await this.ensureClient()).exists(this.redisKey(sessionKey))) > 0;
  }

  async deleteSession(sessionKey: string): Promise<void> {
    await (await this.ensureClient()).del(this.redisKey(sessionKey));
  }

  async acquireLease(sessionKey: string, ttlMs = DEFAULT_LEASE_TTL_MS): Promise<SessionLease | null> {
    const client = await this.ensureClient();
    const token = randomUUID();
    const result = await this.setNxPx(client, this.leaseKey(sessionKey), token, ttlMs);
    return result === 'OK' ? { sessionKey, token, expiresAt: Date.now() + ttlMs } : null;
  }

  async renewLease(lease: SessionLease, ttlMs = DEFAULT_LEASE_TTL_MS): Promise<boolean> {
    const result = await this.eval(
      await this.ensureClient(),
      `if redis.call('GET', KEYS[1]) == ARGV[1] then
         return redis.call('PEXPIRE', KEYS[1], ARGV[2])
       end
       return 0`,
      [this.leaseKey(lease.sessionKey)],
      [lease.token, String(ttlMs)],
    );
    if (Number(result) === 1) lease.expiresAt = Date.now() + ttlMs;
    return Number(result) === 1;
  }

  async releaseLease(lease: SessionLease): Promise<void> {
    await this.eval(
      await this.ensureClient(),
      `if redis.call('GET', KEYS[1]) == ARGV[1] then
         return redis.call('DEL', KEYS[1])
       end
       return 0`,
      [this.leaseKey(lease.sessionKey)],
      [lease.token],
    );
  }

  async claimMessage(sessionKey: string, messageId: string, ttlMs = DEFAULT_IDEMPOTENCY_TTL_MS): Promise<MessageClaim> {
    const client = await this.ensureClient();
    const key = this.idempotencyKey(sessionKey, messageId);
    const claimed = await this.setNxPx(client, key, JSON.stringify({ state: 'pending' }), ttlMs);
    if (claimed === 'OK') return { status: 'claimed' };
    const current = await client.get(key);
    try {
      const parsed = JSON.parse(current || '{}');
      return parsed.state === 'completed'
        ? { status: 'completed', result: parsed.result }
        : { status: 'pending' };
    } catch {
      return { status: 'pending' };
    }
  }

  async completeMessage(sessionKey: string, messageId: string, result?: string, ttlMs = DEFAULT_IDEMPOTENCY_TTL_MS): Promise<void> {
    await this.setPx(
      await this.ensureClient(),
      this.idempotencyKey(sessionKey, messageId),
      JSON.stringify({ state: 'completed', result }),
      ttlMs,
    );
  }

  async releaseMessageClaim(sessionKey: string, messageId: string): Promise<void> {
    const client = await this.ensureClient();
    const key = this.idempotencyKey(sessionKey, messageId);
    await this.eval(
      client,
      `local current = redis.call('GET', KEYS[1])
       if not current then return 0 end
       local ok, decoded = pcall(cjson.decode, current)
       if ok and decoded.state == 'pending' then return redis.call('DEL', KEYS[1]) end
       return 0`,
      [key],
      [],
    );
  }

  async close(): Promise<void> {
    await this.client?.close?.();
    this.client = null;
  }

  private redisKey(sessionKey: string): string {
    return `${this.keyPrefix}${keyToFilename(sessionKey).replace(/\.jsonl$/, '')}`;
  }

  private leaseKey(sessionKey: string): string {
    return `${this.redisKey(sessionKey)}:lease`;
  }

  private idempotencyKey(sessionKey: string, messageId: string): string {
    const safeId = messageId.replace(/[^a-zA-Z0-9:_-]/g, '_').slice(0, 180);
    return `${this.redisKey(sessionKey)}:message:${safeId}`;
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
      // The built-in RESP adapter keeps packaged deployments dependency-light.
    }
    return new RedisRespClient({ url: this.redisUrl });
  }

  private async setNxPx(client: RedisLikeClient, key: string, value: string, ttlMs: number): Promise<unknown> {
    if (client instanceof RedisRespClient) return client.set(key, value, { nx: true, px: ttlMs });
    return client.set(key, value, { NX: true, PX: ttlMs });
  }

  private async setPx(client: RedisLikeClient, key: string, value: string, ttlMs: number): Promise<unknown> {
    if (client instanceof RedisRespClient) return client.set(key, value, { px: ttlMs });
    return client.set(key, value, { PX: ttlMs });
  }

  private async eval(client: RedisLikeClient, script: string, keys: string[], args: string[]): Promise<unknown> {
    if (client instanceof RedisRespClient) return client.eval(script, keys, args);
    if (!client.eval) throw new Error('Redis client does not support EVAL.');
    return client.eval(script, { keys, arguments: args });
  }
}

export class SessionStore {
  private static instance: SessionStore | null = null;
  private readonly versions = new Map<string, number>();

  constructor(private readonly backend: DurableSessionStore = createDurableSessionStore()) {}

  static getInstance(): SessionStore {
    if (!SessionStore.instance) SessionStore.instance = new SessionStore();
    return SessionStore.instance;
  }

  static setInstanceForTest(store: SessionStore | null): void {
    SessionStore.instance = store;
  }

  async saveContext(sessionKey: string, messages: Message[], identity?: RuntimeIdentityContext): Promise<boolean> {
    try {
      const nextVersion = await this.backend.saveContext(sessionKey, messages, this.versions.get(sessionKey), { identity });
      this.versions.set(sessionKey, nextVersion);
      return true;
    } catch (err) {
      Logger.error(`Save context failed [${sessionKey}]: ${err}`);
      return false;
    }
  }

  async loadContext(sessionKey: string, identity?: RuntimeIdentityContext): Promise<Message[]> {
    try {
      const snapshot = await this.backend.loadContext(sessionKey, { identity });
      this.versions.set(sessionKey, snapshot.version);
      return snapshot.messages;
    } catch (err) {
      Logger.error(`Load context failed [${sessionKey}]: ${err}`);
      return [];
    }
  }

  async hasSession(sessionKey: string): Promise<boolean> {
    try {
      return await this.backend.hasSession(sessionKey);
    } catch (err) {
      Logger.error(`Check context failed [${sessionKey}]: ${err}`);
      return false;
    }
  }

  async deleteSession(sessionKey: string): Promise<void> {
    try {
      await this.backend.deleteSession(sessionKey);
      this.versions.delete(sessionKey);
      Logger.info(`Session deleted: ${sessionKey}`);
    } catch (err) {
      Logger.error(`Delete context failed [${sessionKey}]: ${err}`);
    }
  }

  acquireLease(sessionKey: string, ttlMs?: number): Promise<SessionLease | null> {
    return this.backend.acquireLease(sessionKey, ttlMs);
  }

  renewLease(lease: SessionLease, ttlMs?: number): Promise<boolean> {
    return this.backend.renewLease(lease, ttlMs);
  }

  releaseLease(lease: SessionLease): Promise<void> {
    return this.backend.releaseLease(lease);
  }

  claimMessage(sessionKey: string, messageId: string, ttlMs?: number): Promise<MessageClaim> {
    return this.backend.claimMessage(sessionKey, messageId, ttlMs);
  }

  completeMessage(sessionKey: string, messageId: string, result?: string, ttlMs?: number): Promise<void> {
    return this.backend.completeMessage(sessionKey, messageId, result, ttlMs);
  }

  releaseMessageClaim(sessionKey: string, messageId: string): Promise<void> {
    return this.backend.releaseMessageClaim(sessionKey, messageId);
  }

  async close(): Promise<void> {
    await this.backend.close?.();
  }
}

function createDurableSessionStore(): DurableSessionStore {
  const config = resolveStateBackendConfig();
  if (config.durableSession === 'redis') {
    if (!config.redisUrl) throw new Error('Redis durable sessions require XIAOBA_REDIS_URL or REDIS_URL.');
    return new RedisSessionStore(config.redisUrl);
  }
  if (config.durableSession === 'mysql') {
    Logger.warning('MySQL durable sessions are not enabled; falling back to filesystem sessions.');
  }
  return new FileSystemSessionStore();
}
