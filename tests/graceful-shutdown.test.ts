import { describe, test } from 'node:test';
import * as assert from 'node:assert';
import { GracefulShutdown } from '../src/utils/graceful-shutdown';

describe('GracefulShutdown', () => {
  test('tracks active operations until the returned end callback is called', () => {
    const before = GracefulShutdown.getActiveOperationCount();
    const end = GracefulShutdown.beginOperation('unit-test');

    assert.strictEqual(GracefulShutdown.getActiveOperationCount(), before + 1);
    end();
    end();
    assert.strictEqual(GracefulShutdown.getActiveOperationCount(), before);
  });

  test('runs registered handlers without exiting when exitProcess is disabled', async () => {
    GracefulShutdown.registerProcessHandlers({ exitProcess: false, timeoutMs: 10 });
    let called = false;
    GracefulShutdown.addHandler('unit-test-handler', () => {
      called = true;
    });

    await GracefulShutdown.shutdown('SIGTERM');

    assert.strictEqual(called, true);
    GracefulShutdown.removeHandler('unit-test-handler');
  });
});
