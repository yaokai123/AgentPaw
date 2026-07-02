import { describe, test } from 'node:test';
import * as assert from 'node:assert';
import { QueuedTask } from '../src/utils/task-store';
import {
  EngineerStagingEvent,
  EngineerStagingPayload,
  evaluateEngineerStagingRun,
} from '../src/roles/engineer-cat/utils/engineer-task-staging';

describe('EngineerTask controlled staging evaluation', () => {
  test('passes complete retry, cancellation, recovery, and cleanup evidence', () => {
    const tasks = [
      task('normal', 'normal-1', 1),
      task('retry_once', 'retry-1', 2),
      task('cancelled', 'cancelled-1', 1, { status: 'cancelled', skipped: true }),
      task('recovery', 'recovery-1', 2),
    ];
    const events: EngineerStagingEvent[] = [
      event('normal-1', 'completed', 1, 'normal'),
      event('retry-1', 'failed', 1, 'retry_once'),
      event('retry-1', 'completed', 2, 'retry_once'),
      event('cancelled-1', 'completed', 1, 'cancelled'),
      event('recovery-1', 'held', 1, 'recovery'),
      event('recovery-1', 'completed', 2, 'recovery'),
    ];

    const result = evaluateEngineerStagingRun(
      tasks,
      events,
      tasks.map(item => item.id),
      true,
    );

    assert.strictEqual(result.status, 'pass');
    assert.ok(result.checks.every(check => check.ok));
  });

  test('fails duplicated completion and stranded work', () => {
    const tasks = [
      task('normal', 'normal-1', 1),
      { ...task('recovery', 'recovery-1', 1), status: 'running' as const },
    ];
    const events: EngineerStagingEvent[] = [
      event('normal-1', 'completed', 1, 'normal'),
      event('normal-1', 'completed', 1, 'normal'),
      event('recovery-1', 'held', 1, 'recovery'),
    ];

    const result = evaluateEngineerStagingRun(
      tasks,
      events,
      tasks.map(item => item.id),
      false,
    );

    assert.strictEqual(result.status, 'fail');
    assert.strictEqual(result.checks.find(check => check.id === 'exactly_once_completion')?.ok, false);
    assert.strictEqual(result.checks.find(check => check.id === 'no_stranded_tasks')?.ok, false);
    assert.strictEqual(result.checks.find(check => check.id === 'redis_records_cleaned')?.ok, false);
  });
});

function task(
  scenario: EngineerStagingPayload['scenario'],
  id: string,
  attempts: number,
  result: unknown = { status: 'completed' },
): QueuedTask<EngineerStagingPayload> {
  return {
    id,
    queue: 'staging',
    status: 'completed',
    payload: { scenario },
    enqueuedAt: 1,
    availableAt: 1,
    updatedAt: 2,
    attempts,
    maxAttempts: 3,
    completedAt: 2,
    result,
  };
}

function event(
  taskId: string,
  action: EngineerStagingEvent['action'],
  attempt: number,
  scenario: EngineerStagingPayload['scenario'],
): EngineerStagingEvent {
  return { workerId: 'worker-1', taskId, action, attempt, scenario };
}
