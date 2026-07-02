import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDockerRunArgs,
  getDockerSandboxProfile,
  isDockerToolSandboxEnabled,
  runDockerSandboxCommand,
} from '../src/tools/sandbox/docker-tool-sandbox';

test('Docker tool sandbox is opt-in and builds a constrained run command', () => {
  assert.equal(isDockerToolSandboxEnabled({}), false);
  assert.equal(isDockerToolSandboxEnabled({ XIAOBA_TOOL_SANDBOX: 'docker' }), true);

  const profile = getDockerSandboxProfile({
    XIAOBA_TOOL_SANDBOX_IMAGE: 'alpine:3.20',
    XIAOBA_TOOL_SANDBOX_MOUNT_MODE: 'ro',
    XIAOBA_TOOL_SANDBOX_NETWORK: 'none',
    XIAOBA_TOOL_SANDBOX_CPUS: '0.5',
    XIAOBA_TOOL_SANDBOX_MEMORY: '256m',
  });

  const args = buildDockerRunArgs('echo ok', 'D:\\repo', profile);
  assert.deepEqual(args.slice(0, 8), [
    'run',
    '--rm',
    '--network',
    'none',
    '--workdir',
    '/workspace',
    '--mount',
    'type=bind,source=D:\\repo,target=/workspace,readonly=true',
  ]);
  assert.ok(args.includes('--cpus'));
  assert.ok(args.includes('0.5'));
  assert.ok(args.includes('--memory'));
  assert.ok(args.includes('256m'));
  assert.deepEqual(args.slice(-4), ['alpine:3.20', 'sh', '-lc', 'echo ok']);
});

test('Docker tool sandbox returns execution evidence without requiring real Docker in tests', async () => {
  const calls: Array<{ file: string; args: string[]; timeout: number }> = [];
  const result = await runDockerSandboxCommand({
    command: 'echo ok',
    workingDirectory: 'D:\\repo',
    timeoutMs: 1234,
    env: {
      XIAOBA_TOOL_SANDBOX_IMAGE: 'alpine:3.20',
      XIAOBA_TOOL_SANDBOX_MOUNT_MODE: 'rw',
    },
    runner: async (file, args, options) => {
      calls.push({ file, args, timeout: options.timeout });
      return { stdout: 'ok\n', stderr: '' };
    },
  });

  assert.equal(calls.length, 1);
  assert.equal(calls[0].file, 'docker');
  assert.equal(calls[0].timeout, 1234);
  assert.equal(result.stdout, 'ok\n');
  assert.equal(result.evidence.type, 'docker');
  assert.equal(result.evidence.enabled, true);
  assert.equal(result.evidence.image, 'alpine:3.20');
  assert.equal(result.evidence.mountMode, 'rw');
  assert.equal(result.evidence.network, 'none');
  assert.equal(result.evidence.exitCode, 0);
  assert.equal(result.evidence.timedOut, false);
});

test('Docker tool sandbox attaches evidence to failed executions', async () => {
  await assert.rejects(
    runDockerSandboxCommand({
      command: 'exit 1',
      workingDirectory: 'D:\\repo',
      timeoutMs: 99,
      env: { XIAOBA_TOOL_SANDBOX_IMAGE: 'alpine:3.20' },
      runner: async () => {
        const error: any = new Error('failed');
        error.code = 1;
        throw error;
      },
    }),
    (error: any) => {
      assert.equal(error.sandboxEvidence.type, 'docker');
      assert.equal(error.sandboxEvidence.image, 'alpine:3.20');
      assert.equal(error.sandboxEvidence.exitCode, 1);
      assert.equal(error.sandboxEvidence.timeoutMs, 99);
      return true;
    },
  );
});
