import { QueuedTask } from '../../../utils/task-store';

export type EngineerStagingScenario = 'normal' | 'retry_once' | 'cancelled' | 'recovery';

export interface EngineerStagingPayload {
  scenario: EngineerStagingScenario;
}

export interface EngineerStagingEvent {
  workerId: string;
  taskId: string;
  action: 'claimed' | 'failed' | 'completed' | 'held';
  attempt: number;
  scenario: EngineerStagingScenario;
}

export interface EngineerStagingCheck {
  id: string;
  ok: boolean;
  detail: string;
}

export interface EngineerStagingEvaluation {
  status: 'pass' | 'fail';
  counts: {
    expected: number;
    completed: number;
    deadLetter: number;
    stranded: number;
    completionEvents: number;
  };
  checks: EngineerStagingCheck[];
}

export function evaluateEngineerStagingRun(
  tasks: Array<QueuedTask<EngineerStagingPayload>>,
  events: EngineerStagingEvent[],
  expectedTaskIds: string[],
  cleanupOk: boolean,
): EngineerStagingEvaluation {
  const expected = new Set(expectedTaskIds);
  const byId = new Map(tasks.map(task => [task.id, task]));
  const completionCounts = countEvents(events, 'completed');
  const completed = tasks.filter(task => task.status === 'completed').length;
  const deadLetter = tasks.filter(task => task.status === 'dead_letter').length;
  const stranded = tasks.filter(task => task.status !== 'completed' && task.status !== 'dead_letter').length;
  const checks: EngineerStagingCheck[] = [];

  addCheck(
    checks,
    'all_expected_tasks_present',
    expectedTaskIds.every(id => byId.has(id)) && tasks.length === expected.size,
    `expected=${expected.size} observed=${tasks.length}`,
  );
  addCheck(
    checks,
    'all_tasks_completed',
    expectedTaskIds.every(id => byId.get(id)?.status === 'completed'),
    `completed=${completed} expected=${expected.size}`,
  );
  addCheck(checks, 'no_dead_letters', deadLetter === 0, `dead_letter=${deadLetter}`);
  addCheck(checks, 'no_stranded_tasks', stranded === 0, `stranded=${stranded}`);
  addCheck(
    checks,
    'exactly_once_completion',
    expectedTaskIds.every(id => completionCounts.get(id) === 1),
    `completion_events=${sumMap(completionCounts)} expected=${expected.size}`,
  );

  const retryTask = tasks.find(task => task.payload.scenario === 'retry_once');
  addCheck(
    checks,
    'retry_once_succeeds_on_second_attempt',
    Boolean(
      retryTask
      && retryTask.status === 'completed'
      && retryTask.attempts === 2
      && events.some(event => event.taskId === retryTask.id && event.action === 'failed' && event.attempt === 1)
      && events.some(event => event.taskId === retryTask.id && event.action === 'completed' && event.attempt === 2),
    ),
    retryTask ? `task=${retryTask.id} attempts=${retryTask.attempts}` : 'missing retry task',
  );

  const cancelledTask = tasks.find(task => task.payload.scenario === 'cancelled');
  const cancelledResult = cancelledTask?.result as { status?: string; skipped?: boolean } | undefined;
  addCheck(
    checks,
    'cancelled_task_skipped',
    Boolean(
      cancelledTask
      && cancelledTask.status === 'completed'
      && cancelledResult?.status === 'cancelled'
      && cancelledResult.skipped === true,
    ),
    cancelledTask ? `task=${cancelledTask.id} status=${cancelledTask.status}` : 'missing cancelled task',
  );

  const recoveryTask = tasks.find(task => task.payload.scenario === 'recovery');
  addCheck(
    checks,
    'expired_owner_recovered',
    Boolean(
      recoveryTask
      && recoveryTask.status === 'completed'
      && recoveryTask.attempts === 2
      && events.some(event => event.taskId === recoveryTask.id && event.action === 'held' && event.attempt === 1)
      && events.some(event => event.taskId === recoveryTask.id && event.action === 'completed' && event.attempt === 2),
    ),
    recoveryTask ? `task=${recoveryTask.id} attempts=${recoveryTask.attempts}` : 'missing recovery task',
  );

  addCheck(checks, 'redis_records_cleaned', cleanupOk, cleanupOk ? 'temporary queue removed' : 'cleanup failed');

  return {
    status: checks.every(check => check.ok) ? 'pass' : 'fail',
    counts: {
      expected: expected.size,
      completed,
      deadLetter,
      stranded,
      completionEvents: sumMap(completionCounts),
    },
    checks,
  };
}

function countEvents(
  events: EngineerStagingEvent[],
  action: EngineerStagingEvent['action'],
): Map<string, number> {
  const counts = new Map<string, number>();
  for (const event of events) {
    if (event.action !== action) continue;
    counts.set(event.taskId, (counts.get(event.taskId) || 0) + 1);
  }
  return counts;
}

function sumMap(values: Map<string, number>): number {
  let total = 0;
  for (const value of values.values()) total += value;
  return total;
}

function addCheck(
  checks: EngineerStagingCheck[],
  id: string,
  ok: boolean,
  detail: string,
): void {
  checks.push({ id, ok, detail });
}
