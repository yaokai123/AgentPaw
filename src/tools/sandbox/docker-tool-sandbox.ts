import { execFile } from 'child_process';
import { promisify } from 'util';
import { ToolSandboxEvidence } from '../../types/tool';

const execFileAsync = promisify(execFile);

export interface DockerSandboxProfile {
  image: string;
  mountTarget: string;
  mountMode: 'ro' | 'rw';
  network: 'none' | string;
  cpus?: string;
  memory?: string;
  user?: string;
  shell: string;
}

export interface DockerSandboxRunResult {
  stdout: string;
  stderr: string;
  evidence: ToolSandboxEvidence;
}

export function isDockerToolSandboxEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return String(env.XIAOBA_TOOL_SANDBOX || '').toLowerCase() === 'docker';
}

export function getDockerSandboxProfile(env: NodeJS.ProcessEnv = process.env): DockerSandboxProfile {
  return {
    image: env.XIAOBA_TOOL_SANDBOX_IMAGE || 'node:20-bookworm-slim',
    mountTarget: env.XIAOBA_TOOL_SANDBOX_MOUNT_TARGET || '/workspace',
    mountMode: env.XIAOBA_TOOL_SANDBOX_MOUNT_MODE === 'ro' ? 'ro' : 'rw',
    network: env.XIAOBA_TOOL_SANDBOX_NETWORK || 'none',
    cpus: env.XIAOBA_TOOL_SANDBOX_CPUS || '1',
    memory: env.XIAOBA_TOOL_SANDBOX_MEMORY || '1g',
    user: env.XIAOBA_TOOL_SANDBOX_USER || undefined,
    shell: env.XIAOBA_TOOL_SANDBOX_SHELL || 'sh',
  };
}

export function buildDockerRunArgs(
  command: string,
  workingDirectory: string,
  profile: DockerSandboxProfile = getDockerSandboxProfile(),
): string[] {
  const args = [
    'run',
    '--rm',
    '--network',
    profile.network,
    '--workdir',
    profile.mountTarget,
    '--mount',
    `type=bind,source=${workingDirectory},target=${profile.mountTarget},readonly=${profile.mountMode === 'ro'}`,
  ];

  if (profile.cpus) {
    args.push('--cpus', profile.cpus);
  }
  if (profile.memory) {
    args.push('--memory', profile.memory);
  }
  if (profile.user) {
    args.push('--user', profile.user);
  }

  args.push(profile.image, profile.shell, '-lc', command);
  return args;
}

export async function runDockerSandboxCommand(options: {
  command: string;
  workingDirectory: string;
  timeoutMs: number;
  env?: NodeJS.ProcessEnv;
  runner?: (file: string, args: string[], options: { timeout: number; maxBuffer: number }) => Promise<{ stdout: string; stderr: string }>;
}): Promise<DockerSandboxRunResult> {
  const env = options.env || process.env;
  const profile = getDockerSandboxProfile(env);
  const dockerArgs = buildDockerRunArgs(options.command, options.workingDirectory, profile);
  const runner = options.runner || (async (file, args, execOptions) => {
    const result = await execFileAsync(file, args, {
      timeout: execOptions.timeout,
      maxBuffer: execOptions.maxBuffer,
      encoding: 'utf-8',
    });
    return {
      stdout: result.stdout || '',
      stderr: result.stderr || '',
    };
  });

  const evidence: ToolSandboxEvidence = {
    type: 'docker',
    enabled: true,
    image: profile.image,
    workdir: profile.mountTarget,
    mountSource: options.workingDirectory,
    mountTarget: profile.mountTarget,
    mountMode: profile.mountMode,
    network: profile.network,
    cpus: profile.cpus,
    memory: profile.memory,
    timeoutMs: options.timeoutMs,
  };

  try {
    const result = await runner('docker', dockerArgs, {
      timeout: options.timeoutMs,
      maxBuffer: 10 * 1024 * 1024,
    });
    return {
      stdout: result.stdout,
      stderr: result.stderr,
      evidence: {
        ...evidence,
        exitCode: 0,
        timedOut: false,
      },
    };
  } catch (error: any) {
    error.sandboxEvidence = {
      ...evidence,
      exitCode: typeof error?.code === 'number' ? error.code : null,
      timedOut: Boolean(error?.killed || error?.signal === 'SIGTERM'),
    };
    throw error;
  }
}
