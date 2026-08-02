import * as fs from 'fs';
import * as path from 'path';
import { Tool, ToolDefinition, ToolExecutionContext } from '../types/tool';
import { isReadPathAllowed } from '../utils/safety';
import { createImageBlock } from '../utils/image-utils';

export class ReadTool implements Tool {
  private static readonly DEFAULT_TEXT_LIMIT = 300;

  definition: ToolDefinition = {
    name: 'read_file',
    description: 'Read a file. Text reads default to 300 lines; use offset and limit for focused code inspection.',
    parameters: {
      type: 'object',
      properties: {
        file_path: {
          type: 'string',
          description: 'Absolute path, or path relative to the working directory.',
        },
        offset: {
          type: 'number',
          description: 'Zero-based line offset. Defaults to 0.',
        },
        limit: {
          type: 'number',
          description: 'Maximum lines to return. Defaults to 300 for text files.',
        },
        pages: {
          type: 'string',
          description: 'Optional PDF page range such as "1-5".',
        },
      },
      required: ['file_path'],
    },
    workflow: { eligible: true, sideEffect: 'workspace_read', idempotency: 'idempotent', defaultTimeoutMs: 15_000, retryLimit: 1 },
  };

  async execute(args: any, context: ToolExecutionContext): Promise<import('../types/tool').ToolStructuredOutput> {
    const { file_path, offset = 0, limit, pages } = args;

    try {
      const absolutePath = path.isAbsolute(file_path)
        ? file_path
        : path.join(context.workingDirectory, file_path);
      const pathPermission = isReadPathAllowed(absolutePath, context.workingDirectory);
      if (!pathPermission.allowed) {
        return {
          content: `read blocked: ${pathPermission.reason}`,
          status: 'blocked',
          ok: false,
          errorCode: 'POLICY_DENIED',
        };
      }
      if (!fs.existsSync(absolutePath)) {
        return {
          content: `file does not exist: ${absolutePath}`,
          status: 'failure',
          ok: false,
          errorCode: 'TOOL_EXECUTION_ERROR',
        };
      }

      const ext = path.extname(absolutePath).toLowerCase();
      let resultContent: any;
      if (ext === '.pdf') {
        resultContent = this.readPDF(absolutePath, file_path, pages);
      } else if (['.png', '.jpg', '.jpeg', '.gif', '.bmp', '.webp'].includes(ext)) {
        resultContent = await this.readImage(absolutePath, file_path);
      } else if (ext === '.ipynb') {
        resultContent = this.readNotebook(absolutePath, file_path);
      } else {
        const requestedLimit = Number.isFinite(limit) ? Math.max(1, Number(limit)) : undefined;
        const effectiveLimit = context.activeSkillName?.startsWith('swebench-')
          ? Math.min(requestedLimit ?? 160, 160)
          : requestedLimit;
        resultContent = this.readTextFile(absolutePath, file_path, offset, effectiveLimit);
      }

      return { content: resultContent, status: 'success', ok: true };
    } catch (error: any) {
      return {
        content: `read_file failed: ${error.message}`,
        status: 'failure',
        ok: false,
        errorCode: 'TOOL_EXECUTION_ERROR',
      };
    }
  }

  private readTextFile(absolutePath: string, filePath: string, offset: number, limit?: number): string {
    const lines = fs.readFileSync(absolutePath, 'utf-8').split(/\r?\n/);
    const startLine = Math.max(0, offset);
    const effectiveLimit = limit ?? ReadTool.DEFAULT_TEXT_LIMIT;
    const endLine = Math.min(startLine + effectiveLimit, lines.length);
    const formattedLines = lines.slice(startLine, endLine).map((line, index) => {
      const lineNumber = startLine + index + 1;
      return `${lineNumber.toString().padStart(5, ' ')} -> ${line}`;
    });
    const truncated = endLine < lines.length
      ? `\n\n[truncated: use offset=${endLine} and limit=${effectiveLimit} to continue]`
      : '';
    return `file: ${filePath}\ntotal_lines: ${lines.length}\nshowing: ${startLine + 1}-${endLine}\n\n${formattedLines.join('\n')}${truncated}`;
  }

  private readPDF(absolutePath: string, filePath: string, pages?: string): string {
    const sizeMB = (fs.statSync(absolutePath).size / 1024 / 1024).toFixed(2);
    return [
      `file: ${filePath}`,
      'type: PDF',
      `size: ${sizeMB} MB`,
      '',
      'read_file does not extract complete PDF text.',
      'Use the paper parser or document analysis workflow for structured extraction.',
      pages ? `requested_pages: ${pages}` : '',
    ].filter(Boolean).join('\n');
  }

  private async readImage(absolutePath: string, filePath: string): Promise<any> {
    const imageBlock = await createImageBlock(absolutePath);
    if (imageBlock) {
      return {
        _imageForNewMessage: true,
        imageBlock,
        filePath,
      };
    }
    const sizeKB = (fs.statSync(absolutePath).size / 1024).toFixed(2);
    return `file: ${filePath}\ntype: image\nsize: ${sizeKB} KB\nimage could not be decoded`;
  }

  private readNotebook(absolutePath: string, filePath: string): string {
    const notebook = JSON.parse(fs.readFileSync(absolutePath, 'utf-8'));
    const cells = Array.isArray(notebook.cells) ? notebook.cells : [];
    let result = `file: ${filePath}\ntype: Jupyter Notebook\ncells: ${cells.length}\n`;
    cells.forEach((cell: any, index: number) => {
      result += `\n=== Cell ${index + 1} (${cell.cell_type}) ===\n`;
      if (cell.source) {
        result += `${Array.isArray(cell.source) ? cell.source.join('') : cell.source}\n`;
      }
      for (const output of Array.isArray(cell.outputs) ? cell.outputs : []) {
        if (output.text) {
          result += `${Array.isArray(output.text) ? output.text.join('') : output.text}\n`;
        } else if (output.data?.['text/plain']) {
          const text = output.data['text/plain'];
          result += `${Array.isArray(text) ? text.join('') : text}\n`;
        }
      }
    });
    return result;
  }
}
