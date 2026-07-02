import * as fs from 'fs';
import * as path from 'path';
import { Tool, ToolDefinition, ToolExecutionContext, ToolStructuredOutput } from '../types/tool';
import { Logger } from '../utils/logger';
import { isReadPathAllowed } from '../utils/safety';

export class SendFileTool implements Tool {
  definition: ToolDefinition = {
    name: 'send_file',
    description: 'Send a file to the user through the current channel. Use for long reports, generated artifacts, or detailed outputs.',
    transcriptMode: 'outbound_file',
    parameters: {
      type: 'object',
      properties: {
        file_path: {
          type: 'string',
          description: 'Absolute path, or path relative to the working directory, for the file to send.',
        },
        file_name: {
          type: 'string',
          description: 'User-visible file name, including extension.',
        },
      },
      required: ['file_path', 'file_name'],
    },
  };

  async execute(args: any, context: ToolExecutionContext): Promise<string | ToolStructuredOutput> {
    const { file_path, file_name } = args;
    const channel = context.channel;

    if (!channel) {
      return 'current session has no channel; cannot send file';
    }

    if (!file_path || typeof file_path !== 'string') {
      return 'file_path cannot be empty';
    }

    if (!file_name || typeof file_name !== 'string') {
      return 'file_name cannot be empty';
    }

    const absolutePath = path.isAbsolute(file_path)
      ? file_path
      : path.join(context.workingDirectory, file_path);
    const pathPermission = isReadPathAllowed(absolutePath, context.workingDirectory);

    if (!pathPermission.allowed) {
      return `执行被阻止: ${pathPermission.reason}`;
    }

    if (!fs.existsSync(absolutePath)) {
      return `file does not exist: ${file_path}`;
    }

    try {
      await channel.sendFile(channel.chatId, absolutePath, file_name);
      Logger.info(`[send_file] sent ${file_name}`);
      return {
        content: `sent file "${file_name}"`,
        status: 'success',
        ok: true,
        artifactManifest: [{
          path: absolutePath,
          type: this.artifactType(absolutePath),
          action: 'sent',
        }],
        deliveryEvidence: [{
          type: 'file',
          status: 'sent',
          surface: context.surface,
          chatId: channel.chatId,
          filePath: absolutePath,
          fileName: file_name,
        }],
      };
    } catch (err: any) {
      const message = `file delivery failed: ${err.message}`;
      Logger.error(`[send_file] ${message}`);
      return {
        content: message,
        status: 'failure',
        ok: false,
        errorCode: 'DELIVERY_FAILED',
        retryable: false,
        deliveryEvidence: [{
          type: 'file',
          status: 'failed',
          surface: context.surface,
          chatId: channel.chatId,
          filePath: absolutePath,
          fileName: file_name,
        }],
      };
    }
  }

  private artifactType(filePath: string): string {
    return path.extname(filePath).replace(/^\./, '').toLowerCase() || 'file';
  }
}
