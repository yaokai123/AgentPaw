import { ContentBlock } from '../types';
import { ToolResult } from '../types/tool';
import { formatEvidenceReferenceForTranscript } from '../utils/task-evidence-recorder';

const DEFAULT_THRESHOLD = 5000;
const DEFAULT_MAX_CHARS = 3200;
const READ_THRESHOLD = 9000;
const READ_MAX_CHARS = 6000;
const KEY_LINE_LIMIT = 14;
const HEAD_LINES = 5;
const TAIL_LINES = 5;
const KEY_LINE_PATTERN = /\b(error|failed|failure|exception|traceback|warning|assert|expected|actual|pass|resolved|blocked|timeout)\b/i;

function uniqueLines(lines: string[]): string[] {
  const seen = new Set<string>();
  return lines.filter(line => {
    const normalized = line.trim();
    if (!normalized || seen.has(normalized)) return false;
    seen.add(normalized);
    return true;
  });
}

function limitsForTool(name: string): { threshold: number; maxChars: number } {
  if (name === 'read_file') {
    return { threshold: READ_THRESHOLD, maxChars: READ_MAX_CHARS };
  }
  if (name === 'grep' || name === 'glob') {
    return { threshold: 6000, maxChars: 4000 };
  }
  return { threshold: DEFAULT_THRESHOLD, maxChars: DEFAULT_MAX_CHARS };
}

export function compactToolResultForTranscript(
  result: ToolResult,
  options?: { profile?: 'default' | 'swebench' },
): string | ContentBlock[] {
  if (typeof result.content !== 'string') return result.content;
  if (result.evidenceReference) {
    return formatEvidenceReferenceForTranscript(result.evidenceReference);
  }

  const { threshold, maxChars } = options?.profile === 'swebench'
    ? swebenchLimitsForTool(result.name)
    : limitsForTool(result.name);
  if (result.content.length <= threshold) return result.content;

  const lines = result.content.replace(/\r\n/g, '\n').split('\n');
  const keyLines = uniqueLines(lines.filter(line => KEY_LINE_PATTERN.test(line)))
    .slice(0, KEY_LINE_LIMIT);
  const previewLines = uniqueLines([
    ...lines.slice(0, HEAD_LINES),
    ...keyLines,
    ...lines.slice(-TAIL_LINES),
  ]);
  const artifacts = (result.artifactManifest || [])
    .map(item => `${item.action}:${item.path}`)
    .slice(0, 8);
  const header = [
    `[tool_result_compacted name=${result.name} original_chars=${result.content.length} lines=${lines.length}]`,
    `status=${result.status || (result.ok === false ? 'failure' : 'success')}`,
    result.errorCode ? `error_code=${result.errorCode}` : '',
    artifacts.length ? `artifacts=${artifacts.join(', ')}` : '',
  ].filter(Boolean);
  const marker = previewLines.length < lines.length
    ? `... omitted ${Math.max(0, lines.length - previewLines.length)} lines ...`
    : '';
  const compacted = [...header, ...previewLines.slice(0, -TAIL_LINES), marker, ...previewLines.slice(-TAIL_LINES)]
    .filter(Boolean)
    .join('\n');

  if (compacted.length <= maxChars) return compacted;
  const headChars = Math.floor(maxChars * 0.7);
  const tailChars = maxChars - headChars - 80;
  return `${compacted.slice(0, headChars)}\n... compacted preview truncated ...\n${compacted.slice(-tailChars)}`;
}

function swebenchLimitsForTool(name: string): { threshold: number; maxChars: number } {
  if (name === 'read_file') {
    return { threshold: 2400, maxChars: 2400 };
  }
  if (name === 'grep' || name === 'glob') {
    return { threshold: 1800, maxChars: 1800 };
  }
  if (name === 'execute_shell') {
    return { threshold: 2200, maxChars: 2200 };
  }
  return { threshold: 1800, maxChars: 1800 };
}
