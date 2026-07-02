import { describe, test } from 'node:test';
import * as assert from 'node:assert';
import {
  EngineerCodexCanaryCaseResult,
  evaluateEngineerCodexCanary,
} from '../src/roles/engineer-cat/utils/engineer-codex-canary';
import { EngineerTaskFile } from '../src/roles/engineer-cat/utils/engineer-task-runner';

describe('EngineerTask real Codex canary evaluation', () => {
  test('passes three completed read-only cases with job and session evidence', () => {
    const cases = ['a', 'b', 'c'].map(id => canaryCase(id));
    const result = evaluateEngineerCodexCanary(cases);
    assert.strictEqual(result.status, 'pass');
    assert.ok(result.checks.every(check => check.ok));
  });

  test('fails missing session, marker, or duplicate dispatch attempts', () => {
    const cases = [canaryCase('a'), canaryCase('b'), canaryCase('c')];
    cases[1].task!.codexSessionId = undefined;
    cases[1].task!.lastMessage = 'wrong output';
    cases[2].queueAttempts = 2;
    const result = evaluateEngineerCodexCanary(cases);
    assert.strictEqual(result.status, 'fail');
    assert.strictEqual(result.checks.find(check => check.id === 'all_codex_sessions_recorded')?.ok, false);
    assert.strictEqual(result.checks.find(check => check.id === 'all_output_markers_matched')?.ok, false);
    assert.strictEqual(result.checks.find(check => check.id === 'all_dispatched_once')?.ok, false);
  });
});

function canaryCase(id: string): EngineerCodexCanaryCaseResult {
  const marker = `MARKER_${id}`;
  return {
    caseId: id,
    marker,
    durationMs: 100,
    queueAttempts: 1,
    task: {
      version: 1,
      taskId: `task-${id}`,
      status: 'completed',
      route: 'codex_start',
      dispatchMode: 'queued',
      cwd: process.cwd(),
      request: 'redacted in report',
      allowEdits: false,
      sandbox: 'read-only',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      codexJobId: `job-${id}`,
      codexSessionId: `session-${id}`,
      lastMessage: marker,
      validation: {
        status: 'passed',
        commands: ['validation'],
        source: 'explicit',
        reasons: [],
        timeoutMs: 1000,
        results: [],
      },
      artifacts: {
        dir: 'data',
        task: 'task.json',
        plan: 'plan.md',
        validation: 'validation.md',
        finalSummary: 'final-summary.md',
      },
    } satisfies EngineerTaskFile,
  };
}
