import * as fs from 'fs';
import * as path from 'path';
import { Tool, ToolDefinition, ToolExecutionContext, ToolStructuredOutput } from '../types/tool';
import { isToolAllowed, isPathAllowed } from '../utils/safety';

export class EditTool implements Tool {
  definition: ToolDefinition = {
    name: 'edit_file',
    description: 'Edit a file by replacing an exact string. Use replace_all=true only when all matches should be changed.',
    parameters: {
      type: 'object',
      properties: {
        file_path: {
          type: 'string',
          description: 'Absolute path, or path relative to the working directory.',
        },
        old_string: {
          type: 'string',
          description: 'Exact string to replace. Must exist in the file.',
        },
        new_string: {
          type: 'string',
          description: 'Replacement string.',
        },
        replace_all: {
          type: 'boolean',
          description: 'Whether to replace all matches. Defaults to false.',
          default: false,
        },
      },
      required: ['file_path', 'old_string', 'new_string'],
    },
  };

  async execute(args: any, context: ToolExecutionContext): Promise<import('../types/tool').ToolStructuredOutput> {
    const { file_path, old_string, new_string, replace_all = false } = args;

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

      if (!fs.existsSync(absolutePath)) {
        return {
          content: `file does not exist: ${absolutePath}`,
          status: 'failure',
          ok: false,
          errorCode: 'TOOL_EXECUTION_ERROR'
        };
      }

      const content = fs.readFileSync(absolutePath, 'utf-8');
      const newline = content.includes('\r\n') ? '\r\n' : '\n';
      const normalizedContent = content.replace(/\r\n/g, '\n');
      const normalizedOldString = String(old_string).replace(/\r\n/g, '\n');
      const normalizedNewString = String(new_string).replace(/\r\n/g, '\n');

      if (normalizedOldString === normalizedNewString) {
        return {
          content: `edit_file failed: replacement is identical to the existing text\nfile: ${file_path}`,
          status: 'failure',
          ok: false,
          errorCode: 'NO_CHANGES'
        };
      }

      if (!normalizedContent.includes(normalizedOldString)) {
        return {
          content: `edit_file failed: target string not found\nfile: ${file_path}\nfind: ${String(old_string).slice(0, 100)}${String(old_string).length > 100 ? '...' : ''}\nhint: read a narrow range around the target and retry with the exact text`,
          status: 'failure',
          ok: false,
          errorCode: 'TOOL_EXECUTION_ERROR'
        };
      }

      if (!replace_all) {
        const occurrences = normalizedContent.split(normalizedOldString).length - 1;
        if (occurrences > 1) {
          return {
            content: `edit_file failed: found ${occurrences} matches but replace_all=false\nfile: ${file_path}`,
            status: 'failure',
            ok: false,
            errorCode: 'TOOL_EXECUTION_ERROR'
          };
        }
      }

      let newContent: string;
      let replacedCount: number;

      if (replace_all) {
        const occurrences = normalizedContent.split(normalizedOldString).length - 1;
        newContent = normalizedContent.split(normalizedOldString).join(normalizedNewString);
        replacedCount = occurrences;
      } else {
        newContent = normalizedContent.replace(normalizedOldString, normalizedNewString);
        replacedCount = 1;
      }

      if (newline === '\r\n') {
        newContent = newContent.replace(/\n/g, '\r\n');
      }
      fs.writeFileSync(absolutePath, newContent, 'utf-8');

      const oldLines = content.split('\n').length;
      const newLines = newContent.split('\n').length;
      const lineDiff = newLines - oldLines;

      return {
        content: `edited file: ${file_path}\nreplacements: ${replacedCount}\nold_lines: ${oldLines}\nnew_lines: ${newLines}${lineDiff !== 0 ? `\nline_diff: ${lineDiff > 0 ? '+' : ''}${lineDiff}` : ''}`,
        status: 'success',
        ok: true,
        artifactManifest: [{
          path: absolutePath,
          type: this.artifactType(absolutePath),
          action: 'updated',
        }],
      };
    } catch (error: any) {
      return {
        content: `edit_file failed: ${error.message}`,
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
