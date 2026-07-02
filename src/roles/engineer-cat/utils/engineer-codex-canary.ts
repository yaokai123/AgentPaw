import { EngineerTaskFile } from './engineer-task-runner';

export interface EngineerCodexCanaryCaseResult {
  caseId: string;
  marker: string;
  durationMs: number;
  queueAttempts: number;
  task?: EngineerTaskFile;
}

export interface EngineerCodexCanaryCheck {
  id: string;
  ok: boolean;
  detail: string;
}

export interface EngineerCodexCanaryEvaluation {
  status: 'pass' | 'fail';
  checks: EngineerCodexCanaryCheck[];
  counts: {
    expected: number;
    completed: number;
    validated: number;
    markerMatched: number;
  };
}

export function evaluateEngineerCodexCanary(
  cases: EngineerCodexCanaryCaseResult[],
  expectedCount = 3,
): EngineerCodexCanaryEvaluation {
  const completed = cases.filter(item => item.task?.status === 'completed').length;
  const validated = cases.filter(item => item.task?.validation?.status === 'passed').length;
  const markerMatched = cases.filter(item => item.task?.lastMessage?.includes(item.marker)).length;
  const checks: EngineerCodexCanaryCheck[] = [];

  add(checks, 'expected_case_count', cases.length === expectedCount, `expected=${expectedCount} observed=${cases.length}`);
  add(checks, 'all_tasks_completed', completed === expectedCount, `completed=${completed}`);
  add(checks, 'all_validations_passed', validated === expectedCount, `validated=${validated}`);
  add(checks, 'all_output_markers_matched', markerMatched === expectedCount, `matched=${markerMatched}`);
  add(
    checks,
    'all_codex_jobs_recorded',
    cases.every(item => Boolean(item.task?.codexJobId)),
    `recorded=${cases.filter(item => item.task?.codexJobId).length}`,
  );
  add(
    checks,
    'all_codex_sessions_recorded',
    cases.every(item => Boolean(item.task?.codexSessionId)),
    `recorded=${cases.filter(item => item.task?.codexSessionId).length}`,
  );
  add(
    checks,
    'all_dispatched_once',
    cases.every(item => item.queueAttempts === 1),
    `attempts=${cases.map(item => item.queueAttempts).join(',')}`,
  );
  add(
    checks,
    'all_read_only',
    cases.every(item => item.task?.allowEdits === false && item.task?.sandbox === 'read-only'),
    `read_only=${cases.filter(item => item.task?.allowEdits === false && item.task?.sandbox === 'read-only').length}`,
  );

  return {
    status: checks.every(check => check.ok) ? 'pass' : 'fail',
    checks,
    counts: {
      expected: expectedCount,
      completed,
      validated,
      markerMatched,
    },
  };
}

function add(
  checks: EngineerCodexCanaryCheck[],
  id: string,
  ok: boolean,
  detail: string,
): void {
  checks.push({ id, ok, detail });
}
