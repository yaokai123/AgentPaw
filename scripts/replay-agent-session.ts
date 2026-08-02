#!/usr/bin/env tsx

import fs from 'node:fs';
import path from 'node:path';
import { AgentSession } from '../src/core/agent-session';
import { ToolManager } from '../src/tools/tool-manager';
import { Logger } from '../src/utils/logger';
import type { ChatResponse, Message } from '../src/types';
import type { ToolDefinition } from '../src/types/tool';
import { closeRuntimeResources } from '../src/utils/runtime-resource-manager';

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

  const lines = fs.readFileSync(files[0], 'utf-8')
    .trim()
    .split(/\r?\n/)
    .filter(Boolean);

  return lines.map((line, index) => ({
    case_id: caseId,
    event_index: index + 1,
    ...JSON.parse(line),
  }));
}

function responsesFromCase(testCase: any): ChatResponse[] {
  return testCase.turns.map((turn: any) => {
    if (!turn.response || typeof turn.response !== 'object') {
      throw new Error(`${testCase.casePath} turn missing response object`);
    }
    return turn.response;
  });
}

async function runCase(testCase: any, out: string, traceDir: string, core: any): Promise<any> {
  const workspace = path.join(out, 'workspaces', testCase.id);
  fs.mkdirSync(workspace, { recursive: true });

  const originalCwd = process.cwd();
  const originalSilent = (Logger as any).silentMode;
  process.chdir(workspace);
  Logger.setSilentMode(true);

  try {
    const session = new AgentSession(
      testCase.session?.key || `replay:${testCase.id}`,
      {
        aiService: new ScriptedAIService(responsesFromCase(testCase)) as any,
        toolManager: new ToolManager(),
        skillManager: new EmptySkillManager() as any,
      },
      testCase.session?.type || 'chat',
    );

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
  const tracePath = core.writeTraceEvents(testCase.id, events, traceDir);
  const verifiers = core.runVerifiers(testCase, tracePath);
  const failed = verifiers.filter((verifier: any) => verifier.status !== 'pass');

  return {
    id: testCase.id,
    title: testCase.title,
    mode: testCase.mode,
    status: failed.length === 0 ? 'pass' : 'fail',
    trace: core.relative(projectRoot, tracePath),
    workspace: core.relative(projectRoot, workspace),
    verifiers,
  };
}

async function main(): Promise<void> {
  const core = await import('./replay-core.mjs') as any;
  const args = core.parseReplayArgs(process.argv.slice(2), {
    projectRoot,
    defaultCases: path.join(projectRoot, 'benchmarks', 'smoke', 'cases'),
    defaultOutDir: 'replay-agent-session',
    usage: 'Usage: tsx scripts/replay-agent-session.ts [--cases <dir>] [--out <dir>]',
  });
  const { traceDir } = core.ensureRunDirs(args.out);
  const cases = core.loadCases(args.cases, { mode: 'agent_session' });
  const caseResults = [];

  for (const testCase of cases) {
    caseResults.push(await runCase(testCase, args.out, traceDir, core));
  }

  const result = core.writeRunArtifacts({
    projectRoot,
    runId: args.runId,
    casesRoot: args.cases,
    out: args.out,
    caseResults,
    reportTitle: 'AgentSession Replay Report',
    consolePrefix: 'replay_agent_session',
  });

  if (result.status !== 'pass') process.exit(1);
}

main()
  .catch(error => {
    console.error('replay_agent_session: status=fail');
    console.error(`error=${error.message}`);
    process.exitCode = 1;
  })
  .finally(async () => {
    await closeRuntimeResources();
  });
