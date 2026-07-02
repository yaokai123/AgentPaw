#!/usr/bin/env tsx

import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import http from 'node:http';
import net from 'node:net';
import { AgentSession } from '../src/core/agent-session';
import { createRoleAwareToolManager } from '../src/bootstrap/tool-manager';
import { ToolManager } from '../src/tools/tool-manager';
import { Logger } from '../src/utils/logger';
import type { ChatResponse, Message } from '../src/types';
import type { Tool, ToolDefinition } from '../src/types/tool';

const projectRoot = process.cwd();

class ScriptedAIService {
  private index = 0;

  constructor(private readonly responses: ChatResponse[]) {}

  async chatStream(_messages: Message[], _tools: ToolDefinition[]): Promise<ChatResponse> {
    const response = this.responses[this.index];
    this.index += 1;
    if (!response) throw new Error(`scripted response missing at index ${this.index}`);
    return response;
  }

  async chat(messages: Message[], tools: ToolDefinition[]): Promise<ChatResponse> {
    return this.chatStream(messages, tools);
  }
}

class EmptySkillManager {
  async loadSkills(): Promise<void> {}
  getAllSkills(): any[] { return []; }
  getUserInvocableSkills(): any[] { return []; }
  getSkill(): any { return undefined; }
  findAutoInvocableSkillByText(): any { return undefined; }
}

function collectFiles(root: string): string[] {
  if (!fs.existsSync(root)) return [];
  const result: string[] = [];
  for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
    const fullPath = path.join(root, entry.name);
    if (entry.isDirectory()) {
      result.push(...collectFiles(fullPath));
    } else {
      result.push(fullPath);
    }
  }
  return result;
}

function readSessionEvents(workspace: string, sessionType: string, caseId: string): any[] {
  const sessionRoot = path.join(workspace, 'logs', 'sessions', sessionType);
  const files = collectFiles(sessionRoot).filter(file => file.endsWith('.jsonl')).sort();
  if (files.length === 0) {
    throw new Error(`no session JSONL written under ${sessionRoot}`);
  }

  return fs.readFileSync(files[0], 'utf-8')
    .trim()
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line, index) => ({
      case_id: caseId,
      event_index: index + 1,
      ...JSON.parse(line),
    }));
}

function responsesFromCase(testCase: any): ChatResponse[] {
  return testCase.turns.flatMap((turn: any) => {
    if (Array.isArray(turn.responses)) {
      if (turn.responses.length === 0 || turn.responses.some((response: any) => !response || typeof response !== 'object')) {
        throw new Error(`${testCase.casePath} turn has invalid responses`);
      }
      return turn.responses;
    }
    if (!turn.response || typeof turn.response !== 'object') {
      throw new Error(`${testCase.casePath} turn missing response object or responses array`);
    }
    return turn.response;
  });
}

function createMockTools(testCase: any, workspace: string, capturedArtifacts: any[]): Tool[] {
  return (testCase.mockTools || []).map((mockTool: any) => {
    if (mockTool.name !== 'product_write_artifact') {
      throw new Error(`${testCase.casePath} declares unsupported mock tool: ${mockTool.name}`);
    }

    return {
      definition: {
        name: 'product_write_artifact',
        description: 'Write a product benchmark artifact inside the current case workspace.',
        parameters: {
          type: 'object',
          properties: {
            path: {
              type: 'string',
              description: 'Workspace-relative artifact path.',
            },
            content: {
              type: 'string',
              description: 'Artifact content.',
            },
            type: {
              type: 'string',
              description: 'Artifact type label.',
            },
          },
          required: ['path'],
        },
      },
      async execute(args: any): Promise<string> {
        const requestedPath = String(args?.path || '').trim();
        if (!requestedPath || path.isAbsolute(requestedPath)) {
          throw new Error('mock artifact path must be workspace-relative');
        }

        const workspaceRoot = path.resolve(workspace);
        const target = path.resolve(workspaceRoot, requestedPath);
        const relative = path.relative(workspaceRoot, target);
        if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) {
          throw new Error('mock artifact path escapes workspace');
        }

        fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.writeFileSync(target, String(args?.content ?? `artifact for ${testCase.id}\n`), 'utf-8');
        const artifact = {
          path: relative.split(path.sep).join('/'),
          type: String(args?.type || 'text'),
          action: 'created',
        };
        capturedArtifacts.push(artifact);
        return `created ${artifact.path}`;
      },
    };
  });
}

function materializeFixtureFiles(testCase: any, workspace: string): void {
  for (const fixture of testCase.fixtureFiles || []) {
    const requestedPath = String(fixture?.path || '').trim();
    if (!requestedPath || path.isAbsolute(requestedPath)) {
      throw new Error(`${testCase.casePath} fixture file path must be workspace-relative`);
    }

    const workspaceRoot = path.resolve(workspace);
    const target = path.resolve(workspaceRoot, requestedPath);
    const relative = path.relative(workspaceRoot, target);
    if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) {
      throw new Error(`${testCase.casePath} fixture file path escapes workspace`);
    }

    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, String(fixture?.content ?? ''), 'utf-8');
  }
}

async function runAgentSessionCase(testCase: any, out: string, traceDir: string, core: any): Promise<any> {
  const started = Date.now();
  const workspace = path.join(out, 'workspaces', testCase.id);
  fs.mkdirSync(workspace, { recursive: true });
  materializeFixtureFiles(testCase, workspace);
  const capturedArtifacts: any[] = [];
  const mockTools = createMockTools(testCase, workspace, capturedArtifacts);
  const roleName = testCase.session?.roleName;
  const useRoleAwareToolManager = testCase.roleFixture?.toolManager === 'role_aware';

  const originalCwd = process.cwd();
  const originalSilent = (Logger as any).silentMode;
  process.chdir(workspace);
  Logger.setSilentMode(true);

  try {
    const toolManager = useRoleAwareToolManager
      ? createRoleAwareToolManager(workspace, { ...(roleName ? { roleName } : {}) }, roleName)
      : new ToolManager(workspace, {}, mockTools);
    if (useRoleAwareToolManager) {
      for (const tool of mockTools) {
        toolManager.registerTool(tool);
      }
    }

    const session = new AgentSession(
      testCase.session?.key || `product:${testCase.id}`,
      {
        aiService: new ScriptedAIService(responsesFromCase(testCase)) as any,
        toolManager,
        skillManager: new EmptySkillManager() as any,
        roleName,
      },
      testCase.session?.type || 'chat',
    );

    if (testCase.roleFixture) {
      const toolNames = toolManager.getToolDefinitions()
        .map(definition => definition.name)
        .sort();
      const snapshotPath = path.join(workspace, 'runtime', 'role-tool-snapshot.json');
      fs.mkdirSync(path.dirname(snapshotPath), { recursive: true });
      fs.writeFileSync(
        snapshotPath,
        `${JSON.stringify({
          roleName: roleName || null,
          toolManager: useRoleAwareToolManager ? 'role_aware' : 'base',
          tools: toolNames,
        }, null, 2)}\n`,
        'utf-8',
      );
      capturedArtifacts.push({
        path: 'runtime/role-tool-snapshot.json',
        type: 'json',
        action: 'created',
      });
    }

    for (const turn of testCase.turns) {
      await session.handleMessage(turn.input, {
        surface: testCase.session?.surface || 'chat',
        logInput: turn.logInput || turn.input,
      } as any);
    }
  } finally {
    Logger.setSilentMode(Boolean(originalSilent));
    process.chdir(originalCwd);
  }

  const events = readSessionEvents(workspace, testCase.session?.type || 'chat', testCase.id);
  if (testCase.roleFixture) {
    const snapshotPath = path.join(workspace, 'runtime', 'role-tool-snapshot.json');
    const snapshot = JSON.parse(fs.readFileSync(snapshotPath, 'utf-8'));
    events.push({
      case_id: testCase.id,
      event_index: events.length + 1,
      entry_type: 'role_runtime_snapshot',
      role: {
        name: snapshot.roleName,
        toolManager: snapshot.toolManager,
      },
      tools: snapshot.tools,
    });
  }
  if (capturedArtifacts.length > 0) {
    events.push({
      case_id: testCase.id,
      event_index: events.length + 1,
      entry_type: 'artifact_capture',
      tool_calls: [
        {
          id: 'mock-artifact-capture',
          name: 'product_write_artifact',
          status: 'success',
          result: `captured ${capturedArtifacts.length} artifact(s)`,
          artifact_manifest: capturedArtifacts,
        },
      ],
    });
  }
  const tracePath = core.writeTraceEvents(testCase.id, events, traceDir);
  return buildCaseResult(testCase, tracePath, core, {
    durationMs: Date.now() - started,
    roleName: testCase.session?.roleName,
    validationCommands: runValidationCommands(testCase, workspace),
    workspacePath: workspace,
    workspace: core.relative(projectRoot, workspace),
  });
}

function runDeterministicCase(testCase: any, traceDir: string, core: any): any {
  const started = Date.now();
  const workspace = path.join(path.dirname(traceDir), 'workspaces', testCase.id);
  fs.mkdirSync(workspace, { recursive: true });
  materializeArtifacts(testCase, workspace);
  const tracePath = core.writeDeterministicTrace(testCase, traceDir);
  return buildCaseResult(testCase, tracePath, core, {
    durationMs: Date.now() - started,
    validationCommands: runValidationCommands(testCase, workspace),
    workspacePath: workspace,
    workspace: core.relative(projectRoot, workspace),
  });
}

function runCliE2ECase(testCase: any, out: string, traceDir: string, core: any): any {
  const started = Date.now();
  const workspace = path.join(out, 'workspaces', testCase.id);
  fs.mkdirSync(workspace, { recursive: true });
  materializeFixtureFiles(testCase, workspace);
  const command = normalizeCliCommand(testCase.command);
  const commandCwd = testCase.cwd === 'workspace' ? workspace : projectRoot;
  const result = spawnSync(command[0], command.slice(1), {
    cwd: commandCwd,
    encoding: 'utf-8',
    shell: false,
    timeout: testCase.timeoutMs || 20000,
    env: { ...process.env, FORCE_COLOR: '0' },
  });
  const durationMs = Date.now() - started;
  const stdout = (result.stdout || '').trim();
  const stderr = (result.stderr || result.error?.message || '').trim();
  const events = [
    {
      case_id: testCase.id,
      event_index: 1,
      entry_type: 'cli_e2e',
      user: {
        text: command.join(' '),
      },
      assistant: {
        text: stdout,
      },
      cli: {
        command,
        cwd: core.relative(projectRoot, commandCwd),
        exitCode: result.status,
        signal: result.signal,
        durationMs,
        stdout,
        stderr,
      },
    },
  ];
  const tracePath = core.writeTraceEvents(testCase.id, events, traceDir);
  return buildCaseResult(testCase, tracePath, core, {
    durationMs,
    roleName: testCase.expected?.roleName,
    workspacePath: workspace,
    workspace: core.relative(projectRoot, workspace),
  });
}

function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port = typeof address === 'object' && address ? address.port : 0;
      server.close(() => resolve(port));
    });
  });
}

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function requestJson(url: string): Promise<any> {
  return new Promise((resolve, reject) => {
    const request = http.get(url, { timeout: 2000 }, response => {
      let body = '';
      response.setEncoding('utf-8');
      response.on('data', chunk => { body += chunk; });
      response.on('end', () => {
        let json = null;
        try {
          json = body ? JSON.parse(body) : null;
        } catch {}
        resolve({
          statusCode: response.statusCode || 0,
          body,
          json,
        });
      });
    });
    request.on('timeout', () => {
      request.destroy(new Error(`request timed out: ${url}`));
    });
    request.on('error', reject);
  });
}

async function waitForHttp(url: string, timeoutMs: number): Promise<any> {
  const deadline = Date.now() + timeoutMs;
  let lastError: any = null;
  while (Date.now() < deadline) {
    try {
      const response = await requestJson(url);
      if (response.statusCode > 0) return response;
    } catch (error) {
      lastError = error;
    }
    await sleep(250);
  }
  throw lastError || new Error(`service did not become ready: ${url}`);
}

async function stopChild(child: any): Promise<void> {
  if (!child || child.killed) return;
  child.kill('SIGTERM');
  await Promise.race([
    new Promise(resolve => child.once('exit', resolve)),
    sleep(1500).then(() => {
      if (!child.killed) child.kill('SIGKILL');
    }),
  ]);
}

function normalizeServiceCommand(command: string[], port: number): string[] {
  if (!Array.isArray(command) || command.length === 0) {
    throw new Error('service command must be a non-empty array');
  }
  const normalized = command.map(item => item === '$PORT' ? String(port) : item);
  if (normalized[0] === 'node') return [process.execPath, ...normalized.slice(1)];
  if (normalized[0] === process.execPath) return normalized;
  throw new Error(`unsupported service command: ${normalized[0]}`);
}

function matchesExpectedJson(json: any, expected: Record<string, unknown> = {}): boolean {
  return Object.entries(expected).every(([key, value]) => json?.[key] === value);
}

async function runServiceHttpCase(testCase: any, out: string, traceDir: string, core: any): Promise<any> {
  const started = Date.now();
  const workspace = path.join(out, 'workspaces', testCase.id);
  fs.mkdirSync(workspace, { recursive: true });
  materializeFixtureFiles(testCase, workspace);
  const children: any[] = [];
  const serviceChecks: any[] = [];

  try {
    for (const service of testCase.services || []) {
      const port = await getFreePort();
      const command = normalizeServiceCommand(service.command, port);
      const child = spawn(command[0], command.slice(1), {
        cwd: service.cwd === 'workspace' ? workspace : projectRoot,
        env: {
          ...process.env,
          FORCE_COLOR: '0',
          LOG_INGEST_AUTO_ENABLED: 'false',
          XIAOBA_PET_DESKTOP: 'false',
          ...(service.env || {}),
        },
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      let output = '';
      child.stdout.on('data', chunk => { output += chunk.toString(); });
      child.stderr.on('data', chunk => { output += chunk.toString(); });
      children.push(child);

      const baseUrl = `http://127.0.0.1:${port}`;
      for (const endpoint of service.endpoints || []) {
        const url = `${baseUrl}${endpoint.path}`;
        let response: any = null;
        let errorMessage = '';
        try {
          response = await waitForHttp(url, endpoint.timeoutMs || testCase.timeoutMs || 10000);
        } catch (error: any) {
          errorMessage = error?.message || String(error);
        }
        const statusOk = response?.statusCode === (endpoint.expectedStatus || 200);
        const jsonOk = matchesExpectedJson(response?.json, endpoint.expectedJson || {});
        serviceChecks.push({
          service: service.id,
          endpoint: endpoint.id || endpoint.path,
          url,
          statusCode: response?.statusCode || 0,
          ok: Boolean(statusOk && jsonOk),
          expectedStatus: endpoint.expectedStatus || 200,
          expectedJson: endpoint.expectedJson || {},
          bodyPreview: String(response?.body || '').slice(0, 300),
          error: errorMessage,
          processOutputPreview: output.slice(-500),
        });
      }
    }
  } finally {
    await Promise.all(children.map(stopChild));
  }

  const durationMs = Date.now() - started;
  const summaryText = serviceChecks
    .map(check => `${check.service}:${check.endpoint} ${check.statusCode} ${check.ok ? 'ok' : 'failed'}`)
    .join('; ');
  const events = [
    {
      case_id: testCase.id,
      event_index: 1,
      entry_type: 'service_http',
      assistant: {
        text: summaryText,
      },
      service_checks: serviceChecks,
    },
  ];
  const tracePath = core.writeTraceEvents(testCase.id, events, traceDir);
  return buildCaseResult(testCase, tracePath, core, {
    durationMs,
    workspacePath: workspace,
    workspace: core.relative(projectRoot, workspace),
  });
}

function runValidationCommands(testCase: any, workspace: string): any[] {
  const commands = testCase.validationCommands || [];
  return commands.map((definition: any) => {
    const command = normalizeValidationCommand(definition.command);
    const started = Date.now();
    const result = spawnSync(command[0], command.slice(1), {
      cwd: workspace,
      encoding: 'utf-8',
      shell: false,
      timeout: definition.timeoutMs || 10000,
      env: { ...process.env, FORCE_COLOR: '0' },
    });
    return {
      id: definition.id,
      command,
      status: result.status === 0 ? 'pass' : 'fail',
      exitCode: result.status,
      signal: result.signal,
      durationMs: Date.now() - started,
      stdout: (result.stdout || '').trim(),
      stderr: (result.stderr || result.error?.message || '').trim(),
    };
  });
}

function normalizeCliCommand(command: string[]): string[] {
  if (!Array.isArray(command) || command.length === 0) {
    throw new Error('cli command must be a non-empty array');
  }
  if (command[0] === 'node') return [process.execPath, ...command.slice(1)];
  if (command[0] === process.execPath) return command;
  throw new Error(`unsupported cli command: ${command[0]}`);
}

function normalizeValidationCommand(command: string[]): string[] {
  if (!Array.isArray(command) || command.length === 0) {
    throw new Error('validation command must be a non-empty array');
  }
  if (command[0] === 'node') return [process.execPath, ...command.slice(1)];
  if (command[0] === process.execPath) return command;
  throw new Error(`unsupported validation command: ${command[0]}`);
}

function materializeArtifacts(testCase: any, workspace: string): void {
  for (const event of testCase.events || []) {
    for (const toolCall of event.tool_calls || []) {
      for (const artifact of toolCall.artifact_manifest || []) {
        if (!artifact.path) continue;
        const target = path.join(workspace, artifact.path);
        fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.writeFileSync(target, `artifact for ${testCase.id}\n`, 'utf-8');
      }
    }
  }
}

function buildCaseResult(testCase: any, tracePath: string, core: any, extra: Record<string, unknown> = {}): any {
  const { workspacePath, ...publicExtra } = extra;
  const verifiers = core.runVerifiers(testCase, tracePath, {
    durationMs: extra.durationMs,
    workspace: workspacePath,
    roleName: extra.roleName,
    validationCommands: extra.validationCommands,
  });
  const failed = verifiers.filter((verifier: any) => verifier.status !== 'pass');
  return {
    id: testCase.id,
    title: testCase.title,
    mode: testCase.mode,
    productArea: testCase.productArea,
    durationMs: extra.durationMs,
    status: failed.length === 0 ? 'pass' : 'fail',
    trace: core.relative(projectRoot, tracePath),
    verifiers,
    ...publicExtra,
  };
}

async function main(): Promise<void> {
  const core = await import('./replay-core.mjs') as any;
  const args = core.parseReplayArgs(process.argv.slice(2), {
    projectRoot,
    defaultCases: path.join(projectRoot, 'benchmarks', 'product', 'cases'),
    defaultOutDir: 'replay-product',
    usage: 'Usage: tsx scripts/replay-product.ts [--cases <dir>] [--out <dir>] [--baseline <scorecard.json>] [--lane <quick|full|nightly>]',
  });
  const { traceDir } = core.ensureRunDirs(args.out);
  const cases = core.loadCases(args.cases, { lane: args.lane });
  const caseResults = [];

  for (const testCase of cases) {
    if (testCase.mode === 'deterministic') {
      caseResults.push(runDeterministicCase(testCase, traceDir, core));
    } else if (testCase.mode === 'agent_session') {
      caseResults.push(await runAgentSessionCase(testCase, args.out, traceDir, core));
    } else if (testCase.mode === 'cli_e2e') {
      caseResults.push(runCliE2ECase(testCase, args.out, traceDir, core));
    } else if (testCase.mode === 'service_http') {
      caseResults.push(await runServiceHttpCase(testCase, args.out, traceDir, core));
    } else {
      throw new Error(`unsupported product case mode: ${testCase.mode}`);
    }
  }

  const result = core.writeRunArtifacts({
    projectRoot,
    runId: args.runId,
    casesRoot: args.cases,
    out: args.out,
    caseResults,
    reportTitle: 'Product Benchmark Report',
    consolePrefix: 'replay_product',
    baseline: args.baseline,
    lane: args.lane,
  });

  if (result.status !== 'pass') process.exit(1);
}

main().catch(error => {
  console.error('replay_product: status=fail');
  console.error(`error=${error.message}`);
  process.exit(1);
});
