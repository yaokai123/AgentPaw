import { describe, test } from 'node:test';
import * as assert from 'node:assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { ExecutionRunStore } from '../src/core/execution-run-store';

describe('ExecutionRunStore filesystem concurrency', () => {
  test('preserves concurrent creates across independent store instances', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'xiaoba-run-store-'));
    try {
      const stores = Array.from({ length: 20 }, () => new ExecutionRunStore(root));
      const created = await Promise.all(stores.map((store, index) => store.create({ source: 'room', title: `room-${index}` })));
      const listed = await new ExecutionRunStore(root).list({ limit: 100 });
      assert.strictEqual(listed.length, created.length);
      assert.deepStrictEqual(new Set(listed.map(run => run.runId)), new Set(created.map(run => run.runId)));
      assert.doesNotThrow(() => JSON.parse(fs.readFileSync(path.join(root, 'data', 'execution-runs', 'runs.json'), 'utf-8')));
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  test('serializes concurrent updates to one run without losing completed steps', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'xiaoba-run-store-'));
    try {
      const store = new ExecutionRunStore(root);
      const run = await store.create({ source: 'room', title: 'updates' });
      await store.start(run.runId);
      await Promise.all(Array.from({ length: 20 }, (_, index) => new ExecutionRunStore(root).completeStep(run.runId, `step-${index}`)));
      const updated = await store.get(run.runId);
      assert.strictEqual(updated?.completedStepIds.length, 20);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});
