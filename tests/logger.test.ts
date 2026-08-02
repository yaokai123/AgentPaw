import { afterEach, beforeEach, describe, test } from 'node:test';
import * as assert from 'node:assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { Logger } from '../src/utils/logger';
import { SessionTurnLogger } from '../src/utils/session-turn-logger';
import { createStructuredLogLine } from '../src/utils/structured-log-sink';

describe('Logger', () => {
  let testRoot: string;
  let originalCwd: string;

  beforeEach(() => {
    originalCwd = process.cwd();
    testRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'xiaoba-logger-'));
    process.chdir(testRoot);
  });

  afterEach(async () => {
    Logger.setSilentMode(false);
    await waitForFlush();
    process.chdir(originalCwd);
    if (testRoot && fs.existsSync(testRoot)) {
      fs.rmSync(testRoot, { recursive: true, force: true });
    }
  });

  test('runtime log lines persist only through session JSONL context', async () => {
    Logger.setSilentMode(true);
    const sessionLogger = new SessionTurnLogger('feishu', 'user:ou_demo');
    const sessionLogPath = sessionLogger.getLogFilePath();
    if (fs.existsSync(sessionLogPath)) {
      fs.unlinkSync(sessionLogPath);
    }

    Logger.info('outside context');
    await Logger.withSessionContext('user:ou_demo', sessionLogger, async () => {
      Logger.info('inside context');
      await Promise.resolve();
      Logger.info('still inside context');
    });

    assert.ok(sessionLogPath);

    await waitForFlush();

    const plainLogFiles = listFiles(path.join(testRoot, 'logs'))
      .filter(filePath => filePath.endsWith('.log'));
    assert.deepEqual(plainLogFiles, []);

    const sessionEntries = fs.readFileSync(sessionLogPath, 'utf-8')
      .trim()
      .split('\n')
      .filter(Boolean)
      .map(line => JSON.parse(line));
    assert.deepStrictEqual(
      sessionEntries.map(entry => ({
        entry_type: entry.entry_type,
        level: entry.level,
        message: entry.message,
        session_id: entry.session_id,
      })),
      [
        {
          entry_type: 'runtime',
          level: 'INFO',
          message: 'inside context',
          session_id: 'user:ou_demo',
        },
        {
          entry_type: 'runtime',
          level: 'INFO',
          message: 'still inside context',
          session_id: 'user:ou_demo',
        },
      ],
    );
  });

  test('session JSONL turn logs include benchmark-friendly structured fields', () => {
    const sessionLogger = new SessionTurnLogger('feishu', 'user:ou_demo');
    const sessionLogPath = sessionLogger.getLogFilePath();
    if (fs.existsSync(sessionLogPath)) {
      fs.unlinkSync(sessionLogPath);
    }

    sessionLogger.logTurn(
      '画图并发我',
      '已生成图片',
      [
        {
          id: 'call-1',
          name: 'execute_shell',
          arguments: { command: 'Rscript plot.R' },
          result: 'saved /share/home/example-user/project/output/CD3D_feature.png',
          duration_ms: 12,
          status: 'success',
          artifact_manifest: [{
            path: '/share/home/example-user/project/output/CD3D_feature.png',
            type: 'png',
            action: 'created'
          }]
        },
        {
          id: 'call-2',
          name: 'execute_shell',
          arguments: { command: 'Rscript retry.R' },
          result: 'timeout while running Rscript',
          duration_ms: 30000,
          status: 'failure',
          error_code: 'TOOL_TIMEOUT'
        },
        {
          id: 'call-3',
          name: 'send_file',
          arguments: { file_path: 'output/report.md', file_name: 'report.md' },
          result: 'sent',
          duration_ms: 5,
          status: 'success',
          artifact_manifest: [
            {
              path: path.join(testRoot, 'output', 'report.md'),
              type: 'md',
              action: 'sent',
            },
          ],
          delivery_evidence: [
            {
              type: 'file',
              status: 'sent',
              surface: 'pet',
              chatId: 'pet-session-secret-123',
              filePath: path.join(testRoot, 'output', 'report.md'),
              fileName: 'report.md',
            },
          ],
          sandbox_evidence: {
            type: 'docker',
            enabled: true,
            image: 'node:20-bookworm-slim',
            workdir: '/workspace',
            mountSource: path.join(testRoot, 'project'),
            mountTarget: '/workspace',
            mountMode: 'rw',
            network: 'none',
            timeoutMs: 30000,
          },
          audit_evidence: {
            type: 'tool_authorization',
            decision: 'allowed',
            toolName: 'send_file',
            policyId: 'default-allow',
            risk: 'high',
            resourceScope: path.join(testRoot, 'output', 'report.md'),
            argsPreview: '{"file_path":"output/report.md"}',
            tenantId: 'tenant-demo',
            timestamp: '2026-06-17T00:00:00.000Z',
          },
        },
      ],
      { prompt: 100, completion: 20 },
    );

    const [entry] = fs.readFileSync(sessionLogPath, 'utf-8')
      .trim()
      .split('\n')
      .map(line => JSON.parse(line));

    assert.equal(entry.schema_version, 2);
    assert.match(entry.turn_id, /^user_ou_demo\.turn\.1$/);
    assert.equal(entry.tokens.prompt, 100);
    assert.equal(entry.tokens.completion, 20);
    assert.equal(entry.assistant.tool_calls[0].tool_call_id, 'call-1');
    assert.equal(entry.assistant.tool_calls[0].status, 'success');
    assert.deepEqual(entry.assistant.tool_calls[0].artifact_manifest, [
      {
        path: '/share/home/[USER]/project/output/CD3D_feature.png',
        type: 'png',
        action: 'created',
      },
    ]);
    assert.equal(entry.assistant.tool_calls[1].status, 'failure');
    assert.equal(entry.assistant.tool_calls[1].error_code, 'TOOL_TIMEOUT');
    assert.equal(entry.assistant.tool_calls[2].status, 'success');
    assert.deepEqual(entry.assistant.tool_calls[2].delivery_evidence, [
      {
        type: 'file',
        status: 'sent',
        surface: 'pet',
        chatId: 'pet-...[redacted]',
        filePath: entry.assistant.tool_calls[2].artifact_manifest[0].path,
        fileName: 'report.md',
      },
    ]);
    assert.equal(entry.assistant.tool_calls[2].sandbox_evidence.type, 'docker');
    assert.match(entry.assistant.tool_calls[2].sandbox_evidence.mountSource, /\[(?:USER|TEMP)\].*project$/);
    assert.ok(!entry.assistant.tool_calls[2].sandbox_evidence.mountSource.includes(testRoot));
    assert.equal(entry.assistant.tool_calls[2].audit_evidence.decision, 'allowed');
    assert.equal(entry.assistant.tool_calls[2].audit_evidence.tenantId, 'tenant-demo');
    assert.equal(entry.assistant.tool_calls[2].audit_evidence.resourceScope, entry.assistant.tool_calls[2].artifact_manifest[0].path);
  });

  test('structured log sink formats stdout-friendly JSON envelopes', () => {
    const line = createStructuredLogLine({
      schema_version: 2,
      entry_type: 'runtime',
      event_id: 'event-1',
      timestamp: '2026-06-05T00:00:00.000Z',
      session_id: 'session-1',
      session_type: 'cli',
      level: 'INFO',
      message: 'ready',
    });

    const parsed = JSON.parse(line);
    assert.equal(parsed.source, 'xiaoba-session-log');
    assert.equal(parsed.schema_version, 2);
    assert.equal(parsed.entry.entry_type, 'runtime');
    assert.equal(parsed.entry.message, 'ready');
    assert.ok(parsed.emitted_at);
  });
});

function waitForFlush(): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, 20));
}

function listFiles(root: string): string[] {
  if (!fs.existsSync(root)) {
    return [];
  }
  const result: string[] = [];
  const visit = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        visit(fullPath);
      } else {
        result.push(fullPath);
      }
    }
  };
  visit(root);
  return result;
}
