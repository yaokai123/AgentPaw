import { afterEach, describe, test } from 'node:test';
import * as assert from 'node:assert';
import * as net from 'net';
import { RedisRespClient } from '../src/utils/redis-resp-client';

describe('RedisRespClient', () => {
  let server: net.Server | null = null;

  afterEach(async () => {
    if (!server) return;
    await new Promise<void>(resolve => server!.close(() => resolve()));
    server = null;
  });

  test('performs Redis-compatible SET GET EXISTS and DEL over RESP', async () => {
    const values = new Map<string, string>();
    server = net.createServer(socket => {
      let buffer = Buffer.alloc(0);
      socket.on('data', chunk => {
        buffer = Buffer.concat([buffer, chunk]);
        while (true) {
          const parsed = parseCommand(buffer);
          if (!parsed) break;
          buffer = buffer.subarray(parsed.offset);
          const [command, key, value] = parsed.parts;
          if (command === 'SELECT') {
            socket.write('+OK\r\n');
          } else if (command === 'SET') {
            values.set(key, value);
            socket.write('+OK\r\n');
          } else if (command === 'GET') {
            const stored = values.get(key);
            socket.write(stored === undefined ? '$-1\r\n' : `$${Buffer.byteLength(stored)}\r\n${stored}\r\n`);
          } else if (command === 'EXISTS') {
            socket.write(`:${values.has(key) ? 1 : 0}\r\n`);
          } else if (command === 'DEL') {
            socket.write(`:${values.delete(key) ? 1 : 0}\r\n`);
          }
        }
      });
    });

    const port = await listen(server);
    const client = new RedisRespClient({ url: `redis://127.0.0.1:${port}/0` });
    await client.connect();

    assert.equal(await client.set('session-1', 'payload'), 'OK');
    assert.equal(await client.get('session-1'), 'payload');
    assert.equal(await client.exists('session-1'), 1);
    assert.equal(await client.del('session-1'), 1);
    assert.equal(await client.get('session-1'), null);
    client.close();
  });
});

function listen(server: net.Server): Promise<number> {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (!address || typeof address === 'string') {
        reject(new Error('Test Redis server did not expose a TCP port.'));
        return;
      }
      resolve(address.port);
    });
  });
}

function parseCommand(buffer: Buffer): { parts: string[]; offset: number } | null {
  const firstLine = readLine(buffer, 0);
  if (!firstLine || !firstLine.value.startsWith('*')) return null;
  const count = Number(firstLine.value.slice(1));
  const parts: string[] = [];
  let offset = firstLine.offset;

  for (let index = 0; index < count; index += 1) {
    const lengthLine = readLine(buffer, offset);
    if (!lengthLine || !lengthLine.value.startsWith('$')) return null;
    const length = Number(lengthLine.value.slice(1));
    const end = lengthLine.offset + length;
    if (buffer.length < end + 2) return null;
    parts.push(buffer.subarray(lengthLine.offset, end).toString());
    offset = end + 2;
  }

  return { parts, offset };
}

function readLine(buffer: Buffer, offset: number): { value: string; offset: number } | null {
  const end = buffer.indexOf('\r\n', offset);
  if (end < 0) return null;
  return {
    value: buffer.subarray(offset, end).toString(),
    offset: end + 2,
  };
}
