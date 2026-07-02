import * as fs from 'fs';
import * as path from 'path';
import {
  Tool,
  ToolArtifactAction,
  ToolDefinition,
  ToolExecutionContext,
  ToolStructuredOutput,
} from '../types/tool';
import { Logger } from '../utils/logger';
import { isToolAllowed, isPathAllowed } from '../utils/safety';

export class WriteTool implements Tool {
  definition: ToolDefinition = {
    name: 'write_file',
    description: 'Write file content. Creates a new file or overwrites an existing file.',
    parameters: {
      type: 'object',
      properties: {
        file_path: {
          type: 'string',
          description: 'Absolute path, or path relative to the working directory.',
        },
        content: {
          type: 'string',
          description: 'Content to write.',
        },
      },
      required: ['file_path', 'content'],
    },
  };

  async execute(args: any, context: ToolExecutionContext): Promise<string | ToolStructuredOutput> {
    const { file_path, content } = args;

    try {
      const toolPermission = isToolAllowed(this.definition.name);
      if (!toolPermission.allowed) {
        return {
          content: `执行被阻止: ${toolPermission.reason}`,
          status: 'blocked',
          ok: false,
          errorCode: 'POLICY_DENIED'
        };
      }

      const absolutePath = path.isAbsolute(file_path)
        ? file_path
        : path.join(context.workingDirectory, file_path);

      const pathPermission = isPathAllowed(absolutePath, context.workingDirectory);
      if (!pathPermission.allowed) {
        return {
          content: `执行被阻止: ${pathPermission.reason}`,
          status: 'blocked',
          ok: false,
          errorCode: 'POLICY_DENIED'
        };
      }

      const relativePath = path.relative(context.workingDirectory, absolutePath);
      const displayPath = relativePath.startsWith('..') ? absolutePath : relativePath;
      const fileExists = fs.existsSync(absolutePath);
      const action: ToolArtifactAction = fileExists ? 'updated' : 'created';

      Logger.info(`${fileExists ? 'overwrite' : 'create'} file: ${displayPath}`);

      const dir = path.dirname(absolutePath);
      if (!fs.existsSync(dir)) {
        Logger.info(`create directory: ${path.relative(context.workingDirectory, dir)}`);
        fs.mkdirSync(dir, { recursive: true });
      }

      const text = String(content ?? '');
      const lines = text.split('\n').length;
      const bytes = Buffer.byteLength(text, 'utf-8');
      const sizeKB = (bytes / 1024).toFixed(2);

      fs.writeFileSync(absolutePath, text, 'utf-8');

      Logger.success(`wrote file: ${displayPath}`);
      Logger.info(`  lines: ${lines} | size: ${sizeKB} KB (${bytes} bytes)`);

      return {
        content: `wrote file: ${file_path}\nlines: ${lines}\nsize: ${sizeKB} KB (${bytes} bytes)`,
        status: 'success',
        ok: true,
        artifactManifest: [{
          path: absolutePath,
          type: this.artifactType(absolutePath),
          action,
        }],
      };
    } catch (error: any) {
      Logger.error(`write_file failed: ${file_path} - ${error.message}`);
      return {
        content: `write_file failed: ${error.message}`,
        status: 'failure',
        ok: false,
        errorCode: 'TOOL_EXECUTION_ERROR'
      };
    }
  }

  private artifactType(filePath: string): string {
    return path.extname(filePath).replace(/^\./, '').toLowerCase() || 'file';
  }
}
