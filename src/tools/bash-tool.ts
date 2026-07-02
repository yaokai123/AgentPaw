import { exec } from 'child_process';
import * as path from 'path';
import { promisify } from 'util';
import { Tool, ToolDefinition, ToolExecutionContext, ToolStructuredOutput } from '../types/tool';
import { Logger } from '../utils/logger';
import { isToolAllowed, isBashCommandAllowed } from '../utils/safety';
import { isDockerToolSandboxEnabled, runDockerSandboxCommand } from './sandbox/docker-tool-sandbox';

const execAsync = promisify(exec);

export class ShellTool implements Tool {
  definition: ToolDefinition = {
    name: 'execute_shell',
    description: 'Run a command with the system shell. Can run git, npm, ls, and similar command-line tools.',
    parameters: {
      type: 'object',
      properties: {
        command: {
          type: 'string',
          description: 'Command to execute',
        },
        description: {
          type: 'string',
          description: 'Optional command description',
        },
        timeout: {
          type: 'number',
          description: 'Timeout in milliseconds. Defaults to 30000.',
        },
      },
      required: ['command'],
    },
  };

  async execute(args: any, context: ToolExecutionContext): Promise<ToolStructuredOutput> {
    const { command, description, timeout = 30000 } = args;

    const toolPermission = isToolAllowed(this.definition.name);
    if (!toolPermission.allowed) {
      return {
        content: `Execution blocked: ${toolPermission.reason}`,
        status: 'blocked',
        ok: false,
        errorCode: 'POLICY_DENIED',
      };
    }

    const commandPermission = isBashCommandAllowed(command);
    if (!commandPermission.allowed) {
      return {
        content: `Execution blocked: ${commandPermission.reason}`,
        status: 'blocked',
        ok: false,
        errorCode: 'POLICY_DENIED',
      };
    }

    if (description) {
      Logger.info(`Executing command: ${description}`);
    }
    Logger.info(`$ ${command}`);
    Logger.info(`Working directory: ${context.workingDirectory}`);

    const startTime = Date.now();
    const sandboxEnabled = isDockerToolSandboxEnabled();

    try {
      const sandboxResult = sandboxEnabled
        ? await runDockerSandboxCommand({
          command,
          workingDirectory: context.workingDirectory,
          timeoutMs: timeout,
        })
        : undefined;
      const { stdout, stderr } = sandboxResult ?? await execAsync(command, {
        cwd: context.workingDirectory,
        env: context.activeSkillName?.startsWith('swebench-')
          ? {
            ...process.env,
            PYTHONPATH: [
              context.workingDirectory,
              process.env.PYTHONPATH,
            ].filter(Boolean).join(path.delimiter),
            PYTHONNOUSERSITE: '1',
          }
          : process.env,
        encoding: 'utf-8',
        timeout,
        maxBuffer: 10 * 1024 * 1024,
      });

      const output = stdout || '';
      if (stderr) {
        Logger.warning(`stderr: ${stderr.substring(0, 200)}`);
      }

      const executionTime = Date.now() - startTime;
      const outputLines = output.split('\n').length;
      const outputSize = Buffer.byteLength(output, 'utf-8');

      Logger.success(`Command succeeded (${executionTime}ms)`);
      Logger.info(`  Output: ${outputLines} lines | ${(outputSize / 1024).toFixed(2)} KB`);

      if (outputLines > 20) {
        const previewLines = output.split('\n').slice(0, 10);
        Logger.info('  Output preview (first 10 lines):');
        previewLines.forEach(line => {
          const displayLine = line.length > 100 ? line.substring(0, 97) + '...' : line;
          Logger.info(`    ${displayLine}`);
        });
        Logger.info(`    ... (${outputLines - 10} more lines)`);
      }

      return {
        content: [
          'Command succeeded:',
          `$ ${command}`,
          '',
          `sandbox: ${sandboxEnabled ? 'docker' : 'local'}`,
          `duration_ms: ${executionTime}`,
          `output_lines: ${outputLines}`,
          '',
          output,
        ].join('\n'),
        status: 'success',
        ok: true,
        sandboxEvidence: sandboxResult?.evidence,
      };
    } catch (error: any) {
      const executionTime = Date.now() - startTime;
      const errorOutput = error.stderr || error.stdout || error.message;

      Logger.error(`Command failed (${executionTime}ms)`);
      Logger.error(`  Error: ${error.message}`);

      return {
        content: [
          'Command failed:',
          `$ ${command}`,
          '',
          `sandbox: ${sandboxEnabled ? 'docker' : 'local'}`,
          `duration_ms: ${executionTime}`,
          'error:',
          errorOutput,
        ].join('\n'),
        status: 'failure',
        ok: false,
        errorCode: 'TOOL_EXECUTION_ERROR',
        sandboxEvidence: error.sandboxEvidence,
      };
    }
  }
}
