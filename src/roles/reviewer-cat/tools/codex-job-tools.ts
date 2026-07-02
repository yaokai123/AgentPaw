import { spawn, ChildProcessWithoutNullStreams, execFile, execFileSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { randomUUID } from 'crypto';
import {
  Tool,
  ToolArtifactManifestItem,
  ToolDefinition,
  ToolExecutionContext,
  ToolResultStatus,
  ToolStructuredOutput,
} from '../../../types/tool';
import { TaskClaim, TaskStore } from '../../../utils/task-store';
import { GracefulShutdown } from '../../../utils/graceful-shutdown';

type CodexJobStatus = 'running' | 'completed' | 'failed' | 'timeout' | 'cancelled' | 'spawn_error' | 'orphaned' | 'suspended';
type CodexJobKind = 'start' | 'resume';

interface CodexJobFile {
  version: 1;
  jobId: string;
  kind: CodexJobKind;
  status: CodexJobStatus;
  cwd: string;
  prompt: string;
  command: string;
  args: string[];
  sandbox?: string;
  timeoutMs: number;
  createdAt: string;
  updatedAt: string;
  startedAt: string;
  completedAt?: string;
  pid?: number;
  exitCode?: number | null;
  timedOut?: boolean;
  codexSessionId?: string;
  resumeFromSessionId?: string;
  parentJobId?: string;
  eventCount: number;
  lastEventType?: string;
  lastMessage?: string;
  stderrPreview?: string;
  paths: {
    dir: string;
    job: string;
    events: string;
    stderr: string;
    lastMessage: string;
  };
}

interface ActiveCodexJob {
  child: ChildProcessWithoutNullStreams;
  timer: NodeJS.Timeout;
  claimTimer: NodeJS.Timeout;
  claim: TaskClaim;
  stdoutBuffer: string;
}

interface StartCodexJobOptions {
  message: string;
  jobId?: string;
  reuseExisting?: boolean;
  cwd: string;
  timeoutMs: number;
  allowEdits: boolean;
  sandbox?: string;
  model?: string;
  skipGitRepoCheck: boolean;
}

interface ResumeCodexJobOptions extends StartCodexJobOptions {
  parentJobId?: string;
  codexSessionId: string;
}

interface CodexJobStatusOptions {
  recentEvents: number;
  includeGitStatus: boolean;
  maxChars: number;
  verbose: boolean;
}

interface CodexSessionListOptions {
  cwd: string;
  matchMode: 'exact' | 'prefix' | 'contains' | 'all';
  query?: string;
  limit: number;
  includeFiles: boolean;
}

interface CodexSessionSummary {
  id: string;
  cwd: string | null;
  thread: string | null;
  updatedAt: string;
  file?: string;
}

const DEFAULT_TIMEOUT_MS = 10 * 60 * 1000;
const DEFAULT_RECENT_EVENTS = 12;
const MAX_MESSAGE_CHARS = 8000;
const MAX_STATUS_CHARS = 24000;
const MAX_COMPACT_STATUS_CHARS = 2400;
const JOB_ROOT = path.resolve('data', 'codex-jobs');
const DEFAULT_SESSION_LIST_LIMIT = 20;
const TASK_CLAIM_TTL_MS = readPositiveNumber(process.env.XIAOBA_TASK_CLAIM_TTL_MS, 60_000);
const TASK_OWNER_ID = `${os.hostname()}-${process.pid}-${randomUUID().slice(0, 8)}`;

export class CodexSessionListTool implements Tool {
  definition: ToolDefinition = {
    name: 'codex_session_list',
    description: [
      '列出本机 Codex sessions，可按项目 cwd 精确过滤。',
      '用于先查出 codex_session_id，再交给 codex_job_resume 指定会话继续和 Codex 交互。'
    ].join('\n'),
    parameters: {
      type: 'object',
      properties: {
        cwd: {
          type: 'string',
          description: '要查询的项目工作目录。默认当前工具工作目录。'
        },
        match_mode: {
          type: 'string',
          enum: ['exact', 'prefix', 'contains', 'all'],
          description: 'cwd 匹配方式。默认 exact；prefix 用于查子目录；all 不按 cwd 过滤。'
        },
        query: {
          type: 'string',
          description: '可选关键词，匹配 session id、thread、cwd 或文件路径。'
        },
        limit: {
          type: 'number',
          description: '最多返回多少条，默认 20。'
        },
        include_files: {
          type: 'boolean',
          description: '是否返回本地 session jsonl 文件路径。默认 false。'
        }
      }
    }
  };

  async execute(args: any, context: ToolExecutionContext): Promise<string | ToolStructuredOutput> {
    const cwd = resolveCwd(context.workingDirectory, args.cwd);
    const payload = listCodexSessions({
      cwd,
      matchMode: normalizeSessionMatchMode(args.match_mode),
      query: readOptionalString(args.query),
      limit: readPositiveNumber(args.limit, DEFAULT_SESSION_LIST_LIMIT),
      includeFiles: args.include_files === true,
    });

    return {
      content: JSON.stringify(payload, null, 2),
      status: 'success',
      ok: true,
    };
  }
}

export class CodexJobStartTool implements Tool {
  definition: ToolDefinition = {
    name: 'codex_job_start',
    description: [
      '后台启动 Codex 工程任务，使用 codex exec --json 输出结构化事件。',
      '此工具立即返回 job_id，不等待 Codex 完成；后续用 codex_job_status 查询进度。'
    ].join('\n'),
    parameters: {
      type: 'object',
      properties: {
        message: {
          type: 'string',
          description: '发给 Codex 的完整工程任务。'
        },
        job_id: {
          type: 'string',
          description: '可选的稳定 job id；不填自动生成。'
        },
        cwd: {
          type: 'string',
          description: 'Codex 工作目录。默认当前工具工作目录。'
        },
        timeout_ms: {
          type: 'number',
          description: '超时时间，默认 600000ms。'
        },
        allow_edits: {
          type: 'boolean',
          description: '是否允许修改工作区。默认 true。'
        },
        sandbox: {
          type: 'string',
          enum: ['read-only', 'workspace-write', 'danger-full-access'],
          description: 'Codex sandbox。默认随 allow_edits 选择 workspace-write/read-only。'
        },
        model: {
          type: 'string',
          description: '可选 Codex model。'
        },
        skip_git_repo_check: {
          type: 'boolean',
          description: '是否允许在非 git 仓库运行。默认 false。'
        }
      },
      required: ['message']
    }
  };

  async execute(args: any, context: ToolExecutionContext): Promise<string | ToolStructuredOutput> {
    const message = readMessage(args.message);
    if (!message) {
      return '错误：message 不能为空';
    }

    let result: CodexJobFile;
    try {
      result = await CodexJobManager.start({
        message,
        jobId: args.job_id ? safeSegment(String(args.job_id)) : undefined,
        reuseExisting: args.reuse_existing === true,
        cwd: resolveCwd(context.workingDirectory, args.cwd),
        timeoutMs: readPositiveNumber(args.timeout_ms, DEFAULT_TIMEOUT_MS),
        allowEdits: args.allow_edits !== false,
        sandbox: normalizeSandbox(args.sandbox, args.allow_edits !== false),
        model: readOptionalString(args.model),
        skipGitRepoCheck: args.skip_git_repo_check === true,
      });
    } catch (error: any) {
      return `codex_job_start 启动失败: ${String(error?.message || error)}`;
    }

    return structuredCodexJobOutput(formatJobStart(result), result, 'created');
  }
}

export class CodexJobStatusTool implements Tool {
  definition: ToolDefinition = {
    name: 'codex_job_status',
    description: '查询 Codex job 状态。默认返回低 token 摘要；需要完整 JSONL 事件和 git status 时传 verbose=true。',
    parameters: {
      type: 'object',
      properties: {
        job_id: {
          type: 'string',
          description: 'codex_job_start 或 codex_job_resume 返回的 job_id。'
        },
        recent_events: {
          type: 'number',
          description: '返回最近多少条事件，默认 12。'
        },
        include_git_status: {
          type: 'boolean',
          description: '是否附带 cwd 的 git status --short。compact 默认 false；verbose 默认 true。'
        },
        max_chars: {
          type: 'number',
          description: '最大返回字符数。compact 默认 2400；verbose 默认 24000。'
        },
        verbose: {
          type: 'boolean',
          description: '是否返回完整 JSON、最近事件和 git status。默认 false，避免轮询吃 token。'
        },
        wait_ms: {
          type: 'number',
          description: '如果 job 仍在 running，最多等待多久再返回，默认 0。建议 30000。'
        },
        poll_interval_ms: {
          type: 'number',
          description: 'wait_ms 启用时的轮询间隔，默认 5000ms。'
        }
      },
      required: ['job_id']
    }
  };

  async execute(args: any, _context: ToolExecutionContext): Promise<string | ToolStructuredOutput> {
    const jobId = safeSegment(String(args.job_id || ''));
    if (!jobId) {
      return '错误：job_id 不能为空';
    }

    const waitMs = readNonNegativeNumber(args.wait_ms, 0);
    const pollIntervalMs = readPositiveNumber(args.poll_interval_ms, 5000);
    if (waitMs > 0) {
      await CodexJobManager.wait(jobId, waitMs, pollIntervalMs);
    }

    const verbose = args.verbose === true;
    const content = await CodexJobManager.status(jobId, {
      recentEvents: readPositiveNumber(args.recent_events, DEFAULT_RECENT_EVENTS),
      includeGitStatus: args.include_git_status === true || (verbose && args.include_git_status !== false),
      maxChars: readPositiveNumber(
        args.max_chars,
        verbose ? MAX_STATUS_CHARS : MAX_COMPACT_STATUS_CHARS,
      ),
      verbose,
    });
    const job = await CodexJobManager.read(jobId);
    return job ? structuredCodexJobOutput(content, job, 'updated') : content;
  }
}

export class CodexJobResumeTool implements Tool {
  definition: ToolDefinition = {
    name: 'codex_job_resume',
    description: [
      '基于已有 Codex session 追加一轮任务，使用 codex exec resume --json 后台运行。',
      '需要传 parent job_id 或 codex_session_id；此工具立即返回新的 job_id。'
    ].join('\n'),
    parameters: {
      type: 'object',
      properties: {
        message: {
          type: 'string',
          description: '本轮返工或继续任务的指令。'
        },
        job_id: {
          type: 'string',
          description: '可选，新 resume job 的 job id；不填自动生成。'
        },
        parent_job_id: {
          type: 'string',
          description: '上一轮 job id；工具会从中读取 codexSessionId。'
        },
        codex_session_id: {
          type: 'string',
          description: 'Codex 官方 session id。parent_job_id 取不到时可直接传。'
        },
        cwd: {
          type: 'string',
          description: '运行 cwd。默认继承 parent job cwd，否则用当前工具工作目录。'
        },
        timeout_ms: {
          type: 'number',
          description: '超时时间，默认 600000ms。'
        },
        allow_edits: {
          type: 'boolean',
          description: '保留给策略判断；resume 主要沿用 Codex 原 session。默认 true。'
        },
        sandbox: {
          type: 'string',
          enum: ['read-only', 'workspace-write', 'danger-full-access'],
          description: 'Codex sandbox。默认继承 parent job，否则随 allow_edits 选择 workspace-write/read-only。'
        },
        model: {
          type: 'string',
          description: '可选 Codex model。'
        },
        skip_git_repo_check: {
          type: 'boolean',
          description: '是否允许在非 git 仓库运行。默认 false。'
        }
      },
      required: ['message']
    }
  };

  async execute(args: any, context: ToolExecutionContext): Promise<string | ToolStructuredOutput> {
    const message = readMessage(args.message);
    if (!message) {
      return '错误：message 不能为空';
    }

    const parentJobId = args.parent_job_id ? safeSegment(String(args.parent_job_id)) : undefined;
    const parentJob = parentJobId ? await CodexJobManager.read(parentJobId) : undefined;
    const codexSessionId = readOptionalString(args.codex_session_id) || parentJob?.codexSessionId;
    if (!codexSessionId) {
      return '错误：缺少 codex_session_id，且 parent_job_id 中还没有解析到 Codex session id。请先用 codex_job_status 查看上一轮是否已产生 session。';
    }

    let result: CodexJobFile;
    try {
      result = await CodexJobManager.resume({
        message,
        jobId: args.job_id ? safeSegment(String(args.job_id)) : undefined,
        reuseExisting: args.reuse_existing === true,
        parentJobId,
        codexSessionId,
        cwd: resolveCwd(context.workingDirectory, args.cwd || parentJob?.cwd),
        timeoutMs: readPositiveNumber(args.timeout_ms, DEFAULT_TIMEOUT_MS),
        allowEdits: args.allow_edits !== false,
        sandbox: readOptionalString(args.sandbox)
          || parentJob?.sandbox
          || normalizeSandbox(undefined, args.allow_edits !== false),
        model: readOptionalString(args.model),
        skipGitRepoCheck: args.skip_git_repo_check === true,
      });
    } catch (error: any) {
      return `codex_job_resume 启动失败: ${String(error?.message || error)}`;
    }

    return structuredCodexJobOutput(formatJobStart(result, codexSessionId), result, 'created');
  }
}

export class CodexJobCancelTool implements Tool {
  definition: ToolDefinition = {
    name: 'codex_job_cancel',
    description: '取消正在运行的 Codex job。Windows 下会尝试 taskkill /T /F 杀进程树。',
    parameters: {
      type: 'object',
      properties: {
        job_id: {
          type: 'string',
          description: '要取消的 job id。'
        }
      },
      required: ['job_id']
    }
  };

  async execute(args: any, _context: ToolExecutionContext): Promise<string | ToolStructuredOutput> {
    const jobId = safeSegment(String(args.job_id || ''));
    if (!jobId) {
      return '错误：job_id 不能为空';
    }

    const content = await CodexJobManager.cancel(jobId);
    const job = await CodexJobManager.read(jobId);
    return job ? structuredCodexJobOutput(content, job, 'updated') : content;
  }
}

class CodexJobManager {
  private static active = new Map<string, ActiveCodexJob>();
  private static jobs = new Map<string, CodexJobFile>();
  private static shutdownRegistered = false;

  private static ensureShutdownHandler() {
    if (this.shutdownRegistered) return;
    this.shutdownRegistered = true;
    GracefulShutdown.addHandler('codex-job-manager', async () => {
      for (const [jobId, activeJob] of this.active.entries()) {
        const job = await this.read(jobId);
        if (job) {
          job.status = 'suspended';
          job.updatedAt = new Date().toISOString();
          await persistJob(job);
        }
        clearTimeout(activeJob.timer);
        clearInterval(activeJob.claimTimer);
        await TaskStore.getInstance().releaseTaskClaim(activeJob.claim);
        try {
          await killProcessTree(activeJob.child.pid);
        } catch {}
      }
      this.active.clear();
    });
  }

  static async start(options: StartCodexJobOptions): Promise<CodexJobFile> {
    this.ensureShutdownHandler();
    const jobId = options.jobId || createJobId('codex');
    const existing = options.jobId ? await this.read(jobId) : undefined;
    if (existing) {
      if (!options.reuseExisting) {
        throw new Error(`Codex job already exists: ${jobId}`);
      }
      validateReusableJob(existing, 'start', options.cwd);
      return existing;
    }
    const paths = buildJobPaths(jobId);
    ensureFreshJobDir(paths.dir);

    const args = buildStartArgs(options, paths.lastMessage);
    const job = createJobFile({
      jobId,
      kind: 'start',
      cwd: options.cwd,
      prompt: options.message,
      command: 'codex',
      args,
      sandbox: options.sandbox,
      timeoutMs: options.timeoutMs,
      paths,
    });

    this.jobs.set(jobId, job);
    await this.launch(job, options.message);
    return job;
  }

  static async resume(options: ResumeCodexJobOptions): Promise<CodexJobFile> {
    this.ensureShutdownHandler();
    const jobId = options.jobId || createJobId('codex-resume');
    const existing = options.jobId ? await this.read(jobId) : undefined;
    if (existing) {
      if (!options.reuseExisting) {
        throw new Error(`Codex job already exists: ${jobId}`);
      }
      validateReusableJob(existing, 'resume', options.cwd);
      return existing;
    }
    const paths = buildJobPaths(jobId);
    ensureFreshJobDir(paths.dir);

    const args = buildResumeArgs(options, paths.lastMessage);
    const job = createJobFile({
      jobId,
      kind: 'resume',
      cwd: options.cwd,
      prompt: options.message,
      command: 'codex',
      args,
      sandbox: options.sandbox,
      timeoutMs: options.timeoutMs,
      paths,
      parentJobId: options.parentJobId,
      resumeFromSessionId: options.codexSessionId,
      codexSessionId: options.codexSessionId,
    });

    this.jobs.set(jobId, job);
    await this.launch(job, options.message);
    return job;
  }

  static async read(jobId: string): Promise<CodexJobFile | undefined> {
    const safeId = safeSegment(jobId);
    const live = this.jobs.get(safeId);
    if (live) return live;
    const stored = await TaskStore.getInstance().loadTask<CodexJobFile>('codex_job', safeId);
    if (stored) this.jobs.set(safeId, stored);
    return stored;
  }

  static peek(jobId: string): CodexJobFile | undefined {
    return this.jobs.get(safeSegment(jobId));
  }

  static async status(
    jobId: string,
    options: CodexJobStatusOptions,
  ): Promise<string> {
    const job = await this.read(jobId);
    if (!job) {
      return `错误：找不到 Codex job: ${jobId}`;
    }

    const active = this.active.get(jobId);
    if (job.status === 'running' && !active && !isProcessProbablyAlive(job.pid)) {
      job.status = 'orphaned';
      job.updatedAt = new Date().toISOString();
      await persistJob(job);
    }

    const lastMessage = readOptionalFile(job.paths.lastMessage) || job.lastMessage || '';
    const stderr = readOptionalFile(job.paths.stderr);
    if (!options.verbose) {
      return formatCompactStatus(job, lastMessage, stderr, options.maxChars);
    }

    const recentEvents = readRecentEvents(job.paths.events, options.recentEvents);
    const gitStatus = options.includeGitStatus ? collectGitStatus(job.cwd) : '';

    const payload = {
      job_id: job.jobId,
      status: job.status,
      kind: job.kind,
      pid: job.pid || null,
      cwd: job.cwd,
      codex_session_id: job.codexSessionId || null,
      parent_job_id: job.parentJobId || null,
      created_at: job.createdAt,
      updated_at: job.updatedAt,
      completed_at: job.completedAt || null,
      exit_code: job.exitCode ?? null,
      event_count: job.eventCount,
      last_event_type: job.lastEventType || null,
      job_file: job.paths.job,
      events_file: job.paths.events,
      stderr_file: job.paths.stderr,
      last_message_file: job.paths.lastMessage,
      last_message: truncate(lastMessage, 6000),
      stderr_preview: truncate(stderr || job.stderrPreview || '', 3000),
      recent_events: recentEvents,
      git_status: gitStatus,
    };

    return truncate(JSON.stringify(payload, null, 2), options.maxChars);
  }

  static async wait(jobId: string, waitMs: number, pollIntervalMs: number): Promise<void> {
    const deadline = Date.now() + waitMs;
    while (Date.now() < deadline) {
      const job = await this.read(jobId);
      if (!job || job.status !== 'running') {
        return;
      }
      await sleep(Math.min(pollIntervalMs, Math.max(0, deadline - Date.now())));
    }
  }

  static async cancel(jobId: string): Promise<string> {
    const job = await this.read(jobId);
    if (!job) {
      return `错误：找不到 Codex job: ${jobId}`;
    }

    const active = this.active.get(jobId);
    if (!active && !isProcessProbablyAlive(job.pid)) {
      if (job.status === 'running') {
        job.status = 'orphaned';
        job.updatedAt = new Date().toISOString();
        await persistJob(job);
      }
      return `codex_job_cancel: job=${jobId} 当前没有可管理的运行进程，status=${job.status}`;
    }

    job.status = 'cancelled';
    job.completedAt = new Date().toISOString();
    job.updatedAt = job.completedAt;
    await persistJob(job);

    if (active) {
      clearTimeout(active.timer);
      this.active.delete(jobId);
      await killProcessTree(active.child.pid);
    } else {
      await killProcessTree(job.pid);
    }

    return `codex_job_cancel 已请求取消: job_id=${jobId}, pid=${job.pid || 'unknown'}`;
  }

  private static async launch(job: CodexJobFile, input: string): Promise<void> {
    await persistJob(job);
    const claim = await TaskStore.getInstance().acquireTaskClaim(
      'codex_job',
      job.jobId,
      TASK_OWNER_ID,
      TASK_CLAIM_TTL_MS,
    );
    if (!claim) {
      job.status = 'suspended';
      job.stderrPreview = 'TASK_CLAIM_CONFLICT: another runtime owns this Codex job.';
      job.updatedAt = new Date().toISOString();
      await persistJob(job);
      throw new Error(`TASK_CLAIM_CONFLICT job=${job.jobId}`);
    }
    fs.writeFileSync(job.paths.events, '', 'utf-8');
    fs.writeFileSync(job.paths.stderr, '', 'utf-8');

    let child: ChildProcessWithoutNullStreams;
    try {
      child = spawn(job.command, job.args, {
        cwd: job.cwd,
        shell: process.platform === 'win32',
        windowsHide: true,
        env: process.env,
      });
    } catch (error: any) {
      job.status = 'spawn_error';
      job.stderrPreview = String(error?.message || error);
      job.completedAt = new Date().toISOString();
      job.updatedAt = job.completedAt;
      await persistJob(job);
      await TaskStore.getInstance().releaseTaskClaim(claim);
      return;
    }

    job.pid = child.pid;
    await persistJob(job);

    const timer = setTimeout(() => {
      const current = this.jobs.get(job.jobId) || job;
      if (current.status !== 'running') {
        return;
      }
      current.status = 'timeout';
      current.timedOut = true;
      current.updatedAt = new Date().toISOString();
      void persistJob(current);
      void TaskStore.getInstance().releaseTaskClaim(claim);
      killProcessTree(child.pid).catch(() => undefined);
    }, job.timeoutMs);
    timer.unref?.();

    const claimTimer = setInterval(() => {
      void TaskStore.getInstance().renewTaskClaim(claim, TASK_CLAIM_TTL_MS).then(renewed => {
        if (renewed) return;
        const current = this.jobs.get(job.jobId) || job;
        if (current.status === 'running') {
          current.status = 'suspended';
          current.stderrPreview = truncate(
            `${current.stderrPreview || ''}\nTASK_CLAIM_LOST: owner heartbeat failed.`,
            4000,
          );
          current.updatedAt = new Date().toISOString();
          void persistJob(current);
          killProcessTree(child.pid).catch(() => undefined);
        }
      });
    }, Math.max(1000, Math.floor(TASK_CLAIM_TTL_MS / 3)));
    claimTimer.unref?.();

    const active: ActiveCodexJob = {
      child,
      timer,
      claimTimer,
      claim,
      stdoutBuffer: '',
    };
    this.active.set(job.jobId, active);

    child.stdout.on('data', chunk => {
      active.stdoutBuffer += chunk.toString('utf-8');
      active.stdoutBuffer = drainJsonLines(job.jobId, active.stdoutBuffer);
    });

    child.stderr.on('data', chunk => {
      const text = chunk.toString('utf-8');
      fs.appendFileSync(job.paths.stderr, text, 'utf-8');
      const current = this.jobs.get(job.jobId) || job;
      current.stderrPreview = truncate((current.stderrPreview || '') + text, 4000);
      const sessionId = extractSessionIdFromText(text);
      if (sessionId) {
        current.codexSessionId = sessionId;
      }
      current.updatedAt = new Date().toISOString();
      void persistJob(current);
    });

    child.on('error', error => {
      const current = this.jobs.get(job.jobId) || job;
      current.status = 'spawn_error';
      current.stderrPreview = truncate(`${current.stderrPreview || ''}\n${String(error.message || error)}`, 4000);
      current.completedAt = new Date().toISOString();
      current.updatedAt = current.completedAt;
      clearTimeout(timer);
      clearInterval(claimTimer);
      this.active.delete(job.jobId);
      void TaskStore.getInstance().releaseTaskClaim(claim);
      void persistJob(current);
    });

    child.on('close', code => {
      const activeJob = this.active.get(job.jobId);
      const rest = activeJob?.stdoutBuffer || '';
      if (rest.trim()) {
        processJsonLine(job.jobId, rest.trim());
      }

      const current = this.jobs.get(job.jobId) || job;
      const wasTimeout = current.status === 'timeout';
      const wasCancelled = current.status === 'cancelled';
      current.exitCode = code;
      current.completedAt = new Date().toISOString();
      current.updatedAt = current.completedAt;
      if (!wasTimeout && !wasCancelled && current.status !== 'spawn_error') {
        current.status = code === 0 ? 'completed' : 'failed';
      }
      const lastMessage = readOptionalFile(current.paths.lastMessage);
      if (lastMessage) {
        current.lastMessage = truncate(lastMessage, MAX_MESSAGE_CHARS);
      }
      clearTimeout(timer);
      clearInterval(claimTimer);
      this.active.delete(job.jobId);
      void TaskStore.getInstance().releaseTaskClaim(claim);
      void persistJob(current);
    });

    child.stdin.write(input);
    child.stdin.end();
  }
}

function buildStartArgs(options: StartCodexJobOptions, lastMessagePath: string): string[] {
  const args = [
    'exec',
    '--json',
    '--cd',
    options.cwd,
    '--sandbox',
    options.sandbox || normalizeSandbox(undefined, options.allowEdits),
    '-o',
    lastMessagePath,
  ];
  if (options.model) {
    args.push('--model', options.model);
  }
  if (options.skipGitRepoCheck) {
    args.push('--skip-git-repo-check');
  }
  args.push('-');
  return args;
}

function buildResumeArgs(options: ResumeCodexJobOptions, lastMessagePath: string): string[] {
  const args = [
    'exec',
    '--cd',
    options.cwd,
    '--sandbox',
    options.sandbox || normalizeSandbox(undefined, options.allowEdits),
    'resume',
    '--json',
    '-o',
    lastMessagePath,
  ];
  if (options.model) {
    args.push('--model', options.model);
  }
  if (options.skipGitRepoCheck) {
    args.push('--skip-git-repo-check');
  }
  args.push(options.codexSessionId, '-');
  return args;
}

function createJobFile(input: {
  jobId: string;
  kind: CodexJobKind;
  cwd: string;
  prompt: string;
  command: string;
  args: string[];
  sandbox?: string;
  timeoutMs: number;
  paths: CodexJobFile['paths'];
  parentJobId?: string;
  resumeFromSessionId?: string;
  codexSessionId?: string;
}): CodexJobFile {
  const now = new Date().toISOString();
  return {
    version: 1,
    jobId: input.jobId,
    kind: input.kind,
    status: 'running',
    cwd: input.cwd,
    prompt: input.prompt,
    command: input.command,
    args: input.args,
    sandbox: input.sandbox,
    timeoutMs: input.timeoutMs,
    createdAt: now,
    updatedAt: now,
    startedAt: now,
    parentJobId: input.parentJobId,
    resumeFromSessionId: input.resumeFromSessionId,
    codexSessionId: input.codexSessionId,
    eventCount: 0,
    paths: input.paths,
  };
}

function buildJobPaths(jobId: string): CodexJobFile['paths'] {
  const dir = path.join(JOB_ROOT, safeSegment(jobId));
  return {
    dir,
    job: path.join(dir, 'job.json'),
    events: path.join(dir, 'events.jsonl'),
    stderr: path.join(dir, 'stderr.log'),
    lastMessage: path.join(dir, 'last-message.txt'),
  };
}

function ensureFreshJobDir(dir: string): void {
  if (fs.existsSync(dir)) {
    throw new Error(`Codex job directory already exists: ${dir}`);
  }
  fs.mkdirSync(dir, { recursive: true });
}

function validateReusableJob(
  job: CodexJobFile,
  expectedKind: CodexJobKind,
  expectedCwd: string,
): void {
  if (job.kind !== expectedKind) {
    throw new Error(
      `Codex job reuse rejected: kind mismatch for ${job.jobId} (${job.kind} != ${expectedKind})`,
    );
  }
  if (path.resolve(job.cwd) !== path.resolve(expectedCwd)) {
    throw new Error(`Codex job reuse rejected: cwd mismatch for ${job.jobId}`);
  }
}

const jobPersistChains = new Map<string, Promise<void>>();

function persistJob(job: CodexJobFile): Promise<void> {
  fs.mkdirSync(job.paths.dir, { recursive: true });
  const jobId = safeSegment(job.jobId);
  const snapshot = JSON.parse(JSON.stringify(job)) as CodexJobFile;
  const previous = jobPersistChains.get(jobId) || Promise.resolve();
  const next = previous
    .catch(() => undefined)
    .then(async () => {
      await TaskStore.getInstance().saveTask('codex_job', jobId, snapshot);
    })
    .finally(() => {
      if (jobPersistChains.get(jobId) === next) jobPersistChains.delete(jobId);
    });
  jobPersistChains.set(jobId, next);
  return next;
}

function drainJsonLines(jobId: string, buffer: string): string {
  let rest = buffer;
  let newlineIndex = rest.indexOf('\n');
  while (newlineIndex >= 0) {
    const line = rest.slice(0, newlineIndex).trim();
    rest = rest.slice(newlineIndex + 1);
    if (line) {
      processJsonLine(jobId, line);
    }
    newlineIndex = rest.indexOf('\n');
  }
  return rest;
}

function processJsonLine(jobId: string, line: string): void {
  const job = CodexJobManager.peek(jobId);
  if (!job) {
    return;
  }

  fs.appendFileSync(job.paths.events, line + '\n', 'utf-8');
  job.eventCount++;
  try {
    const event = JSON.parse(line);
    job.lastEventType = readEventType(event);
    const sessionId = findSessionId(event);
    if (sessionId) {
      job.codexSessionId = sessionId;
    }
    const message = extractMessageText(event);
    if (message) {
      job.lastMessage = truncate(message, MAX_MESSAGE_CHARS);
    }
  } catch {
    job.lastEventType = 'unparsed';
  }
  job.updatedAt = new Date().toISOString();
  void persistJob(job);
}

function readRecentEvents(filePath: string, limit: number): Array<Record<string, unknown>> {
  const content = readOptionalFile(filePath);
  if (!content) {
    return [];
  }
  return content
    .trim()
    .split('\n')
    .filter(Boolean)
    .slice(-limit)
    .map(line => {
      try {
        const event = JSON.parse(line);
        return {
          type: readEventType(event),
          summary: truncate(extractMessageText(event) || JSON.stringify(event), 900),
        };
      } catch {
        return {
          type: 'unparsed',
          summary: truncate(line, 900),
        };
      }
    });
}

function listCodexSessions(options: CodexSessionListOptions): {
  count: number;
  codex_home: string;
  target_cwd: string;
  match_mode: CodexSessionListOptions['matchMode'];
  sessions: CodexSessionSummary[];
  warning?: string;
} {
  const codexHome = resolveCodexHome();
  const sessionsRoot = path.join(codexHome, 'sessions');
  if (!fs.existsSync(sessionsRoot)) {
    return {
      count: 0,
      codex_home: codexHome,
      target_cwd: options.cwd,
      match_mode: options.matchMode,
      sessions: [],
      warning: `Codex sessions 目录不存在: ${sessionsRoot}`,
    };
  }

  const index = readCodexSessionIndex(codexHome);
  const files = collectJsonlFiles(sessionsRoot);
  const query = options.query?.toLowerCase();
  const sessions: CodexSessionSummary[] = [];

  for (const file of files) {
    const meta = readSessionMeta(file);
    if (!meta?.id) {
      continue;
    }

    const cwd = typeof meta.cwd === 'string' ? path.resolve(meta.cwd) : null;
    const indexed = index.get(meta.id);
    const stat = safeStat(file);
    const summary: CodexSessionSummary = {
      id: meta.id,
      cwd,
      thread: indexed?.thread || null,
      updatedAt: indexed?.updatedAt || stat?.mtime.toISOString() || '',
    };
    if (options.includeFiles) {
      summary.file = file;
    }

    if (!matchesSessionCwd(cwd, options.cwd, options.matchMode)) {
      continue;
    }
    if (query && !sessionContainsQuery(summary, file, query)) {
      continue;
    }

    sessions.push(summary);
  }

  sessions.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
  return {
    count: sessions.length,
    codex_home: codexHome,
    target_cwd: options.cwd,
    match_mode: options.matchMode,
    sessions: sessions.slice(0, options.limit),
  };
}

function readCodexSessionIndex(codexHome: string): Map<string, { thread: string; updatedAt: string }> {
  const indexPath = path.join(codexHome, 'session_index.jsonl');
  const index = new Map<string, { thread: string; updatedAt: string }>();
  const content = readOptionalFile(indexPath);
  if (!content) {
    return index;
  }

  for (const line of content.split('\n')) {
    if (!line.trim()) {
      continue;
    }
    try {
      const item = JSON.parse(line);
      if (typeof item?.id === 'string') {
        index.set(item.id, {
          thread: typeof item.thread_name === 'string' ? item.thread_name : '',
          updatedAt: typeof item.updated_at === 'string' ? item.updated_at : '',
        });
      }
    } catch {
      // Ignore malformed index lines; Codex can still be queried from session files.
    }
  }

  return index;
}

function collectJsonlFiles(root: string): string[] {
  const files: string[] = [];
  const pending = [root];
  while (pending.length > 0) {
    const dir = pending.pop()!;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }

    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        pending.push(fullPath);
      } else if (entry.isFile() && entry.name.endsWith('.jsonl')) {
        files.push(fullPath);
      }
    }
  }
  return files;
}

function readSessionMeta(filePath: string): any | undefined {
  let text = '';
  try {
    const fd = fs.openSync(filePath, 'r');
    try {
      const buffer = Buffer.alloc(64 * 1024);
      const bytes = fs.readSync(fd, buffer, 0, buffer.length, 0);
      text = buffer.slice(0, bytes).toString('utf-8');
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return undefined;
  }

  for (const line of text.split('\n').slice(0, 40)) {
    if (!line.trim()) {
      continue;
    }
    try {
      const item = JSON.parse(line);
      if (item?.type === 'session_meta' && item.payload && typeof item.payload === 'object') {
        return item.payload;
      }
    } catch {
      // Keep scanning; a partial last line in the fixed-size read is harmless.
    }
  }
  return undefined;
}

function matchesSessionCwd(
  sessionCwd: string | null,
  targetCwd: string,
  matchMode: CodexSessionListOptions['matchMode'],
): boolean {
  if (matchMode === 'all') {
    return true;
  }
  if (!sessionCwd) {
    return false;
  }

  const session = path.resolve(sessionCwd);
  const target = path.resolve(targetCwd);
  if (matchMode === 'exact') {
    return session === target;
  }
  if (matchMode === 'prefix') {
    return session === target || session.startsWith(target + path.sep);
  }
  return session.toLowerCase().includes(target.toLowerCase());
}

function sessionContainsQuery(summary: CodexSessionSummary, filePath: string, query: string): boolean {
  return [
    summary.id,
    summary.cwd || '',
    summary.thread || '',
    summary.updatedAt,
    filePath,
  ].some(value => value.toLowerCase().includes(query));
}

function normalizeSessionMatchMode(value: unknown): CodexSessionListOptions['matchMode'] {
  const text = String(value || 'exact').trim();
  if (text === 'prefix' || text === 'contains' || text === 'all') {
    return text;
  }
  return 'exact';
}

function resolveCodexHome(): string {
  return path.resolve(process.env.CODEX_HOME || path.join(os.homedir(), '.codex'));
}

function safeStat(filePath: string): fs.Stats | undefined {
  try {
    return fs.statSync(filePath);
  } catch {
    return undefined;
  }
}

function collectGitStatus(cwd: string): string {
  try {
    return execFileSync('git', ['-C', cwd, 'status', '--short'], {
      encoding: 'utf-8',
      windowsHide: true,
      timeout: 5000,
      maxBuffer: 512 * 1024,
    }).trim();
  } catch (error: any) {
    return `git status 获取失败: ${String(error?.message || error)}`;
  }
}

function formatCompactStatus(
  job: CodexJobFile,
  lastMessage: string,
  stderr: string,
  maxChars: number,
): string {
  const running = job.status === 'running';
  const lines = [
    `codex: running=${running ? 'true' : 'false'} status=${job.status}`,
    `job_id=${job.jobId}`,
  ];

  if (job.codexSessionId) {
    lines.push(`session=${job.codexSessionId}`);
  }

  const message = singleLine(lastMessage || job.lastMessage || '');
  if (message) {
    lines.push(`output=${truncate(message, 1200)}`);
  }

  const stderrPreview = singleLine(stderr || job.stderrPreview || '');
  if (stderrPreview) {
    lines.push(`error=${truncate(stderrPreview, 600)}`);
  }

  return truncate(lines.join('\n'), maxChars);
}

function formatJobStart(job: CodexJobFile, sessionId?: string): string {
  return [
    `codex: running=${job.status === 'running' ? 'true' : 'false'} status=${job.status}`,
    `job_id=${job.jobId}`,
    sessionId ? `session=${sessionId}` : '',
  ].filter(Boolean).join('\n');
}

function structuredCodexJobOutput(
  content: string,
  job: CodexJobFile,
  action: 'created' | 'updated',
): ToolStructuredOutput {
  const status = toolStatusForCodexJob(job.status);
  return {
    content,
    status,
    ok: status === 'success',
    errorCode: status === 'success' ? undefined : `CODEX_JOB_${job.status.toUpperCase()}`,
    retryable: job.status === 'running' || job.status === 'orphaned',
    artifactManifest: artifactManifestForCodexJob(job, action),
  };
}

function artifactManifestForCodexJob(
  job: CodexJobFile,
  action: 'created' | 'updated',
): ToolArtifactManifestItem[] {
  return [
    job.paths.job,
    job.paths.events,
    job.paths.stderr,
    job.paths.lastMessage,
  ].map(filePath => ({
    path: filePath,
    type: artifactType(filePath),
    action,
  }));
}

function toolStatusForCodexJob(status: CodexJobStatus): ToolResultStatus {
  if (status === 'running' || status === 'completed') {
    return 'success';
  }
  if (status === 'timeout') {
    return 'timeout';
  }
  if (status === 'cancelled') {
    return 'cancelled';
  }
  return 'failure';
}

function failureOutput(content: string, errorCode: string): ToolStructuredOutput {
  return {
    content,
    status: 'failure',
    ok: false,
    errorCode,
    retryable: false,
  };
}

function singleLine(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

function readEventType(event: any): string {
  return String(event?.type || event?.event || event?.kind || 'unknown');
}

function extractMessageText(event: any): string {
  const direct = [
    event?.message,
    event?.text,
    event?.content,
    event?.delta,
    event?.last_message,
    event?.lastMessage,
  ].find(value => typeof value === 'string' && value.trim());
  if (direct) {
    return direct.trim();
  }

  const item = event?.item || event?.data || event?.payload;
  if (item && item !== event) {
    return extractMessageText(item);
  }

  if (Array.isArray(event?.content)) {
    return event.content
      .map((part: any) => typeof part === 'string' ? part : part?.text)
      .filter(Boolean)
      .join('\n')
      .trim();
  }

  return '';
}

function findSessionId(value: any): string | undefined {
  if (!value || typeof value !== 'object') {
    return undefined;
  }

  for (const [key, raw] of Object.entries(value)) {
    if (typeof raw === 'string') {
      const normalized = key.toLowerCase().replace(/[_-]/g, '');
      if (normalized === 'sessionid' || normalized === 'conversationid' || normalized === 'threadid') {
        return raw;
      }
      const eventType = readEventType(value).toLowerCase();
      if (normalized === 'id' && (eventType.includes('session') || eventType.includes('thread'))) {
        return raw;
      }
    }
  }

  for (const raw of Object.values(value)) {
    if (raw && typeof raw === 'object') {
      const found = findSessionId(raw);
      if (found) {
        return found;
      }
    }
  }

  return undefined;
}

function extractSessionIdFromText(text: string): string | undefined {
  const match = text.match(/session id:\s*([a-zA-Z0-9_-]+)/i);
  return match?.[1];
}

function collectProcessExists(pid: number | undefined): boolean {
  if (!pid) {
    return false;
  }
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function isProcessProbablyAlive(pid: number | undefined): boolean {
  return collectProcessExists(pid);
}

function killProcessTree(pid: number | undefined): Promise<void> {
  return new Promise(resolve => {
    if (!pid) {
      resolve();
      return;
    }

    if (process.platform === 'win32') {
      execFile('taskkill', ['/PID', String(pid), '/T', '/F'], () => resolve());
      return;
    }

    try {
      process.kill(pid, 'SIGTERM');
    } catch {
      // Ignore: process may have already exited.
    }
    resolve();
  });
}

function createJobId(prefix: string): string {
  const now = new Date();
  const ts = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}-${String(now.getHours()).padStart(2, '0')}${String(now.getMinutes()).padStart(2, '0')}${String(now.getSeconds()).padStart(2, '0')}`;
  return `${prefix}-${ts}-${randomUUID().slice(0, 8)}`;
}

function readMessage(value: unknown): string {
  return String(value || '').trim();
}

function readOptionalString(value: unknown): string | undefined {
  const text = String(value || '').trim();
  return text || undefined;
}

function readOptionalFile(filePath: string): string {
  try {
    return fs.readFileSync(filePath, 'utf-8');
  } catch {
    return '';
  }
}

function resolveCwd(base: string, value: unknown): string {
  const text = String(value || '.').trim();
  return path.resolve(base, text || '.');
}

function readPositiveNumber(value: unknown, fallback: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function readNonNegativeNumber(value: unknown, fallback: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
}

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function normalizeSandbox(value: unknown, allowEdits: boolean): string {
  const text = String(value || '').trim();
  if (['read-only', 'workspace-write', 'danger-full-access'].includes(text)) {
    return text;
  }
  return allowEdits ? 'workspace-write' : 'read-only';
}

function safeSegment(value: string): string {
  return value.replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/^-+|-+$/g, '') || '';
}

function artifactType(filePath: string): string {
  const ext = path.extname(filePath).replace(/^\./, '').toLowerCase();
  return ext || 'file';
}

function truncate(value: string, maxChars: number): string {
  if (value.length <= maxChars) {
    return value;
  }
  return `${value.slice(0, maxChars)}\n...[truncated ${value.length - maxChars} chars]`;
}
