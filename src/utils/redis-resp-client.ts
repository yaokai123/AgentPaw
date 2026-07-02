import * as net from 'net';

export interface RedisRespClientOptions {
  url: string;
  connectTimeoutMs?: number;
  operationTimeoutMs?: number;
}

export class RedisRespClient {
  private socket: net.Socket | null = null;
  private buffer = Buffer.alloc(0);
  private pending: Array<{
    resolve: (value: string | number | null) => void;
    reject: (error: Error) => void;
  }> = [];
  private readonly url: URL;
  private readonly connectTimeoutMs: number;
  private readonly operationTimeoutMs: number;

  constructor(options: RedisRespClientOptions) {
    this.url = new URL(options.url);
    this.connectTimeoutMs = options.connectTimeoutMs ?? 5000;
    this.operationTimeoutMs = options.operationTimeoutMs ?? Number(process.env.XIAOBA_REDIS_OPERATION_TIMEOUT_MS || 5000);
  }

  get isOpen(): boolean {
    return Boolean(this.socket && !this.socket.destroyed);
  }

  async connect(): Promise<void> {
    if (this.isOpen) return;

    const host = this.url.hostname || '127.0.0.1';
    const port = Number(this.url.port || 6379);
    this.socket = await new Promise<net.Socket>((resolve, reject) => {
      const socket = net.createConnection({ host, port });
      const timeout = setTimeout(() => {
        socket.destroy();
        reject(new Error(`Redis connection timed out: ${host}:${port}`));
      }, this.connectTimeoutMs);

      socket.once('connect', () => {
        clearTimeout(timeout);
        resolve(socket);
      });
      socket.once('error', error => {
        clearTimeout(timeout);
        reject(error);
      });
    });

    this.socket.on('data', chunk => this.consume(chunk));
    this.socket.on('error', error => this.rejectPending(error));
    this.socket.on('close', () => {
      this.socket = null;
      this.rejectPending(new Error('Redis connection closed.'));
    });

    if (this.url.password) {
      const username = decodeURIComponent(this.url.username || '');
      const password = decodeURIComponent(this.url.password);
      const auth = username
        ? await this.command(['AUTH', username, password])
        : await this.command(['AUTH', password]);
      if (auth !== 'OK') throw new Error(`Redis AUTH failed: ${String(auth)}`);
    }

    const database = this.url.pathname.replace(/^\//, '');
    if (database) {
      const selected = await this.command(['SELECT', database]);
      if (selected !== 'OK') throw new Error(`Redis SELECT failed: ${String(selected)}`);
    }
  }

  async set(
    key: string,
    value: string,
    options: { nx?: boolean; px?: number } = {},
  ): Promise<string | number | null> {
    const parts = ['SET', key, value];
    if (options.nx) parts.push('NX');
    if (options.px !== undefined) parts.push('PX', String(options.px));
    return this.command(parts);
  }

  async get(key: string): Promise<string | null> {
    const value = await this.command(['GET', key]);
    return value === null ? null : String(value);
  }

  async exists(key: string): Promise<number> {
    return Number(await this.command(['EXISTS', key]));
  }

  async del(key: string): Promise<number> {
    return Number(await this.command(['DEL', key]));
  }

  async eval(script: string, keys: string[], args: string[]): Promise<string | number | null> {
    return this.command(['EVAL', script, String(keys.length), ...keys, ...args]);
  }

  close(): void {
    this.socket?.end();
    this.socket = null;
  }

  private command(parts: string[]): Promise<string | number | null> {
    if (!this.socket || this.socket.destroyed) {
      return Promise.reject(new Error('Redis client is not connected.'));
    }

    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        const index = this.pending.findIndex(item => item.reject === rejectWithTimeout);
        if (index >= 0) this.pending.splice(index, 1);
        reject(new Error(`Redis operation timed out after ${this.operationTimeoutMs}ms.`));
      }, this.operationTimeoutMs);
      const resolveWithTimeout = (value: string | number | null) => {
        clearTimeout(timeout);
        resolve(value);
      };
      const rejectWithTimeout = (error: Error) => {
        clearTimeout(timeout);
        reject(error);
      };
      this.pending.push({ resolve: resolveWithTimeout, reject: rejectWithTimeout });
      this.socket!.write(encodeRespArray(parts), error => {
        if (!error) return;
        const pending = this.pending.shift();
        pending?.reject(error);
      });
    });
  }

  private consume(chunk: Buffer): void {
    this.buffer = Buffer.concat([this.buffer, chunk]);
    while (this.pending.length > 0) {
      let parsed: ParsedResp | null;
      try {
        parsed = parseResp(this.buffer);
      } catch (error) {
        const pending = this.pending.shift();
        pending?.reject(error instanceof Error ? error : new Error(String(error)));
        this.buffer = Buffer.alloc(0);
        continue;
      }
      if (!parsed) return;
      this.buffer = this.buffer.subarray(parsed.offset);
      this.pending.shift()?.resolve(parsed.value);
    }
  }

  private rejectPending(error: Error): void {
    for (const pending of this.pending.splice(0)) {
      pending.reject(error);
    }
  }
}

interface ParsedResp {
  value: string | number | null;
  offset: number;
}

function encodeRespArray(parts: string[]): Buffer {
  const chunks: Buffer[] = [Buffer.from(`*${parts.length}\r\n`)];
  for (const part of parts) {
    const value = Buffer.from(part);
    chunks.push(Buffer.from(`$${value.length}\r\n`), value, Buffer.from('\r\n'));
  }
  return Buffer.concat(chunks);
}

function parseResp(buffer: Buffer): ParsedResp | null {
  if (buffer.length === 0) return null;
  const type = String.fromCharCode(buffer[0]);
  const lineEnd = buffer.indexOf('\r\n');
  if (lineEnd < 0) return null;
  const line = buffer.subarray(1, lineEnd).toString();
  const next = lineEnd + 2;

  if (type === '+') return { value: line, offset: next };
  if (type === '-') throw new Error(`Redis error: ${line}`);
  if (type === ':') return { value: Number(line), offset: next };
  if (type === '$') {
    const length = Number(line);
    if (length === -1) return { value: null, offset: next };
    const end = next + length;
    if (buffer.length < end + 2) return null;
    return {
      value: buffer.subarray(next, end).toString(),
      offset: end + 2,
    };
  }

  throw new Error(`Unsupported Redis RESP type: ${type}`);
}
