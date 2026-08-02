import { afterEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import * as fs from 'node:fs';
import * as http from 'node:http';
import * as os from 'node:os';
import * as path from 'node:path';
import { RoomChannel } from '../src/dashboard/room-channel';

async function start(channel: RoomChannel) {
  const app = express();
  app.use(express.json());
  app.use('/api', channel.router);
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve, reject) => { server.once('listening', resolve); server.once('error', reject); });
  const address = server.address() as http.AddressInfo;
  return { server, baseUrl: `http://127.0.0.1:${address.port}` };
}

describe('Dashboard Room persistence and command center', () => {
  const servers: http.Server[] = [];
  afterEach(async () => { await Promise.all(servers.splice(0).map(server => new Promise<void>(resolve => server.close(() => resolve())))); });

  test('restores room goal, workspace, and agents after a channel restart', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'xiaoba-room-'));
    const originalBackend = process.env.XIAOBA_STATE_BACKEND;
    process.env.XIAOBA_STATE_BACKEND = 'local';
    try {
      const first = await start(new RoomChannel(root)); servers.push(first.server);
      const state = await fetch(`${first.baseUrl}/api/room/state`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ goal: 'Recover this mission', workspace: process.cwd() }) });
      assert.equal(state.status, 200);
      const created = await fetch(`${first.baseUrl}/api/room/agents`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ roleName: 'engineer-cat', cwd: process.cwd() }) });
      assert.equal(created.status, 200);
      await new Promise<void>(resolve => first.server.close(() => resolve())); servers.splice(servers.indexOf(first.server), 1);

      const second = await start(new RoomChannel(root)); servers.push(second.server);
      const restored = await (await fetch(`${second.baseUrl}/api/room/state`)).json() as any;
      assert.equal(restored.goal, 'Recover this mission');
      assert.equal(restored.workspace, process.cwd());
      assert.equal(restored.agents.length, 1);
      const command = await (await fetch(`${second.baseUrl}/api/room/command-center`)).json() as any;
      assert.equal(command.room.goal, 'Recover this mission');
      const task = await fetch(`${second.baseUrl}/api/room/command-center/tasks`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ goal: 'Persisted mission run' }) });
      assert.equal(task.status, 201);
      assert.equal((await task.json() as any).run.source, 'room');
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
      if (originalBackend === undefined) delete process.env.XIAOBA_STATE_BACKEND;
      else process.env.XIAOBA_STATE_BACKEND = originalBackend;
    }
  });
});
