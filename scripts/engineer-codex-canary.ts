import { randomUUID } from 'crypto';
import * as fs from 'fs/promises';
import * as path from 'path';
import { EngineerTaskQueueService } from '../src/roles/engineer-cat/utils/engineer-task-queue';
import {
  EngineerTaskFile,
  EngineerTaskRunner,
  ToolCodexTaskAdapter,
  readTask,
} from '../src/roles/engineer-cat/utils/engineer-task-runner';
import {
  EngineerCodexCanaryCaseResult,
  evaluateEngineerCodexCanary,
} from '../src/roles/engineer-cat/utils/engineer-codex-canary';
import { TaskStore } from '../src/utils/task-store';

const required = process.argv.includes('--required') || enabled(process.env.XIAOBA_REAL_CODEX_CANARY);
const redisUrl = process.env.XIAOBA_REDIS_URL || process.env.REDIS_URL || '';
const timeoutMs = boundedInteger(process.env.XIAOBA_CODEX_CANARY_TIMEOUT_MS, 180_000, 30_000, 600_000);
const runId = `canary-${new Date().toISOString().replace(/[:.]/g, '-')}-${randomUUID().slice(0, 8)}`;
const reportDir = path.resolve('data', 'canary', 'engineer-codex', runId);
const projectRoot = process.cwd();

const definitions = [
  {
    caseId: 'repo-identity',
    marker: 'XIAOBA_CANARY_REPO_IDENTITY_OK',
    request: [
      'Read package.json in the current repository.',
      'Do not modify any file and do not run destructive commands.',
      'Confirm the package name is xiaoba-cli.',
      'Your final response must include exactly this marker:',
      'XIAOBA_CANARY_REPO_IDENTITY_OK',
    ].join('\n'),
  },
  {
    caseId: 'state-architecture',
    marker: 'XIAOBA_CANARY_STATE_ARCHITECTURE_OK',
    request: [
      'Read docs/state-evidence/SPEC.md.',
      'Do not modify any file.',
      'Confirm the document defines controlled Redis staging.',
      'Your final response must include exactly this marker:',
      'XIAOBA_CANARY_STATE_ARCHITECTURE_OK',
    ].join('\n'),
  },
  {
    caseId: 'release-surface',
    marker: 'XIAOBA_CANARY_RELEASE_SURFACE_OK',
    request: [
      'Read package.json and identify the release:gate script.',
      'Do not modify any file and do not execute the release gate.',
      'Your final response must include exactly this marker:',
      'XIAOBA_CANARY_RELEASE_SURFACE_OK',
    ].join('\n'),
  },
] as const;

async function main(): Promise<void> {
  if (!required) {
    console.log('engineer_codex_canary: status=skipped reason=explicit_opt_in_required');
    return;
  }
  if (!redisUrl) throw new Error('missing XIAOBA_REDIS_URL or REDIS_URL');
  if (!enabled(process.env.XIAOBA_ENGINEER_TASK_QUEUE_ENABLED)) {
    throw new Error('XIAOBA_ENGINEER_TASK_QUEUE_ENABLED must be true for the real Codex canary');
  }

  const startedAt = new Date().toISOString();
  const queue = EngineerTaskQueueService.getInstance();
  const runner = new EngineerTaskRunner(new ToolCodexTaskAdapter({
    workingDirectory: projectRoot,
    conversationHistory: [],
    surface: 'cli',
    roleName: 'engineer-cat',
  }));
  const results: EngineerCodexCanaryCaseResult[] = [];

  try {
    for (const definition of definitions) {
      const taskId = `${runId}-${definition.caseId}`;
      const caseStarted = Date.now();
      const validationMarker = `${definition.marker}_VALIDATION`;
      const validationCommand = `${JSON.stringify(process.execPath)} -e "console.log('${validationMarker}')"`;
      await queue.submit({
        taskId,
        request: definition.request,
        cwd: projectRoot,
        timeoutMs,
        allowEdits: false,
        sandbox: 'read-only',
        validationCommands: [validationCommand],
        validationTimeoutMs: 30_000,
        skipGitRepoCheck: false,
      });

      const task = await waitForTask(runner, taskId, timeoutMs);
      const queueStatus = await queue.status({ limit: 100 });
      const queueItem = queueStatus.items.find(item => item.taskId === taskId);
      results.push({
        caseId: definition.caseId,
        marker: definition.marker,
        durationMs: Date.now() - caseStarted,
        queueAttempts: queueItem?.attempts || 0,
        task,
      });
      if (task.status !== 'completed') break;
    }

    const evaluation = evaluateEngineerCodexCanary(results, definitions.length);
    const report = {
      schemaVersion: 1,
      runId,
      status: evaluation.status,
      startedAt,
      completedAt: new Date().toISOString(),
      config: {
        caseCount: definitions.length,
        queueEnabled: true,
        taskBackend: 'redis',
        allowEdits: false,
        sandbox: 'read-only',
        sequential: true,
        timeoutMs,
      },
      counts: evaluation.counts,
      checks: evaluation.checks,
      cases: results.map(item => ({
        caseId: item.caseId,
        status: item.task?.status || 'missing',
        validationStatus: item.task?.validation?.status || 'missing',
        markerMatched: Boolean(item.task?.lastMessage?.includes(item.marker)),
        queueAttempts: item.queueAttempts,
        durationMs: item.durationMs,
        taskId: item.task?.taskId,
        codexJobId: item.task?.codexJobId,
        codexSessionId: item.task?.codexSessionId,
        taskArtifact: item.task?.artifacts.task,
        validationArtifact: item.task?.artifacts.validation,
        finalSummaryArtifact: item.task?.artifacts.finalSummary,
      })),
    };

    await fs.mkdir(reportDir, { recursive: true });
    const jsonPath = path.join(reportDir, 'report.json');
    const markdownPath = path.join(reportDir, 'report.md');
    await fs.writeFile(jsonPath, `${JSON.stringify(report, null, 2)}\n`, 'utf-8');
    await fs.writeFile(markdownPath, renderMarkdown(report), 'utf-8');
    await cleanupQueueRecords(results);

    console.log(
      `engineer_codex_canary: status=${report.status} cases=${results.length}/${definitions.length} report=${path.relative(projectRoot, jsonPath)}`,
    );
    if (report.status !== 'pass') process.exitCode = 1;
  } finally {
    await queue.stop();
    await TaskStore.getInstance().close();
  }
}

async function waitForTask(
  runner: EngineerTaskRunner,
  taskId: string,
  maxWaitMs: number,
): Promise<EngineerTaskFile> {
  const deadline = Date.now() + maxWaitMs;
  while (Date.now() < deadline) {
    const current = await readTask(taskId);
    if (!current) {
      await sleep(500);
      continue;
    }
    if (current.status === 'failed' || current.status === 'cancelled' || current.status === 'blocked') {
      return current;
    }
    if (!current.codexJobId) {
      await sleep(500);
      continue;
    }
    await runner.status({
      taskId,
      waitMs: Math.min(15_000, Math.max(1000, deadline - Date.now())),
      pollIntervalMs: 1000,
      verbose: true,
    });
    const updated = await readTask(taskId);
    if (updated && updated.status !== 'running' && updated.status !== 'queued') return updated;
  }
  const timedOut = await readTask(taskId);
  if (timedOut) return timedOut;
  throw new Error(`canary task missing after timeout: ${taskId}`);
}

async function cleanupQueueRecords(results: EngineerCodexCanaryCaseResult[]): Promise<void> {
  const store = TaskStore.getInstance();
  for (const item of results) {
    if (item.task?.taskId) {
      await store.deleteTask('queue_engineer_task_dispatch', item.task.taskId);
    }
  }
}

function renderMarkdown(report: {
  runId: string;
  status: string;
  startedAt: string;
  completedAt: string;
  config: { caseCount: number; sandbox: string; allowEdits: boolean };
  checks: Array<{ id: string; ok: boolean; detail: string }>;
  cases: Array<{
    caseId: string;
    status: string;
    validationStatus: string;
    markerMatched: boolean;
    queueAttempts: number;
    durationMs: number;
    taskId?: string;
    codexJobId?: string;
    codexSessionId?: string;
  }>;
}): string {
  const checks = report.checks
    .map(check => `- [${check.ok ? 'x' : ' '}] \`${check.id}\`: ${check.detail}`)
    .join('\n');
  const cases = report.cases
    .map(item => [
      `### ${item.caseId}`,
      '',
      `- status: ${item.status}`,
      `- validation: ${item.validationStatus}`,
      `- marker matched: ${item.markerMatched}`,
      `- queue attempts: ${item.queueAttempts}`,
      `- duration: ${item.durationMs} ms`,
      `- task: \`${item.taskId || ''}\``,
      `- Codex job: \`${item.codexJobId || ''}\``,
      `- Codex session: \`${item.codexSessionId || ''}\``,
    ].join('\n'))
    .join('\n\n');
  return `# EngineerTask Real Codex Canary

- Run: \`${report.runId}\`
- Status: **${report.status}**
- Started: ${report.startedAt}
- Completed: ${report.completedAt}
- Cases: ${report.config.caseCount}
- Sandbox: ${report.config.sandbox}
- Allow edits: ${report.config.allowEdits}

## Checks

${checks}

## Cases

${cases}
`;
}

function enabled(value: string | undefined): boolean {
  return ['1', 'true', 'yes', 'on'].includes(String(value || '').trim().toLowerCase());
}

function boundedInteger(
  value: string | undefined,
  fallback: number,
  minimum: number,
  maximum: number,
): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(maximum, Math.max(minimum, Math.floor(parsed)));
}

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

main().catch(async error => {
  await fs.mkdir(reportDir, { recursive: true }).catch(() => undefined);
  await fs.writeFile(
    path.join(reportDir, 'failure.txt'),
    `${error instanceof Error ? error.stack || error.message : String(error)}\n`,
    'utf-8',
  ).catch(() => undefined);
  console.error(`engineer_codex_canary: status=fail error=${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
