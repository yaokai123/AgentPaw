import { afterEach, describe, test } from 'node:test';
import * as assert from 'node:assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { isBashCommandAllowed, isPathAllowed, isReadPathAllowed } from '../src/utils/safety';
import { ToolManager } from '../src/tools/tool-manager';
import { ToolCall } from '../src/types/tool';

describe('safety boundary', () => {
  const previousEnv = { ...process.env };

  afterEach(() => {
    process.env = { ...previousEnv };
  });

  test('blocks reads and writes outside the working directory by default', () => {
    delete process.env.XIAOBA_FS_ALLOW_OUTSIDE;
    delete process.env.XIAOBA_FS_ALLOW_OUTSIDE_READ;
    const cwd = path.resolve('workspace');
    const outside = path.resolve('outside', 'note.txt');

    assert.equal(isReadPathAllowed(outside, cwd).allowed, false);
    assert.equal(isPathAllowed(outside, cwd).allowed, false);
  });

  test('blocks .env reads and writes unless explicitly allowed', () => {
    delete process.env.XIAOBA_FS_ALLOW_DOTENV;
    const cwd = path.resolve('workspace');
    const envPath = path.join(cwd, '.env');

    assert.equal(isReadPathAllowed(envPath, cwd).allowed, false);
    assert.equal(isPathAllowed(envPath, cwd).allowed, false);

    process.env.XIAOBA_FS_ALLOW_DOTENV = 'true';
    assert.equal(isReadPathAllowed(envPath, cwd).allowed, true);
    assert.equal(isPathAllowed(envPath, cwd).allowed, true);
  });

  test('blocks high-risk shell commands', () => {
    delete process.env.XIAOBA_BASH_ALLOW_DANGEROUS;

    const result = isBashCommandAllowed('rm -rf /');

    assert.equal(result.allowed, false);
    assert.match(result.reason || '', /rm -rf/);
  });

  test('send_file cannot deliver files outside the working directory by default', async () => {
    delete process.env.XIAOBA_FS_ALLOW_OUTSIDE;
    delete process.env.XIAOBA_FS_ALLOW_OUTSIDE_READ;
    const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'xiaoba-send-file-cwd-'));
    const outsideDir = fs.mkdtempSync(path.join(os.tmpdir(), 'xiaoba-send-file-outside-'));
    const outsideFile = path.join(outsideDir, 'report.md');
    fs.writeFileSync(outsideFile, 'private report');
    let delivered = false;

    try {
      const manager = new ToolManager(cwd, {
        channel: {
          chatId: 'chat-demo',
          reply: async () => undefined,
          sendFile: async () => {
            delivered = true;
          },
        },
      });
      const toolCall: ToolCall = {
        id: 'tool-call-1',
        type: 'function',
        function: {
          name: 'send_file',
          arguments: JSON.stringify({ file_path: outsideFile, file_name: 'report.md' }),
        },
      };

      const result = await manager.executeTool(toolCall, [], {});

      assert.equal(delivered, false);
      assert.equal(result.ok, false);
      assert.equal(result.errorCode, 'POLICY_DENIED');
      assert.match(String(result.content), /执行被阻止/);
    } finally {
      fs.rmSync(cwd, { recursive: true, force: true });
      fs.rmSync(outsideDir, { recursive: true, force: true });
    }
  });
});
