import { afterEach, beforeEach, describe, test } from 'node:test';
import * as assert from 'node:assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { EditTool } from '../src/tools/edit-tool';
import { GrepTool } from '../src/tools/grep-tool';
import { ReadTool } from '../src/tools/read-tool';
import { ShellTool } from '../src/tools/bash-tool';
import { ToolExecutionContext } from '../src/types/tool';

describe('SWE-bench file tool hardening', () => {
  let root: string;
  let context: ToolExecutionContext;

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'xiaoba-swebench-tools-'));
    context = {
      workingDirectory: root,
      conversationHistory: [],
      surface: 'cli',
    };
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  test('edit_file matches LF tool input against a CRLF file and preserves CRLF', async () => {
    const file = path.join(root, 'models.py');
    fs.writeFileSync(file, 'before\r\nfor item in items:\r\n    run(item)\r\nafter\r\n', 'utf-8');

    const output = await new EditTool().execute({
      file_path: file,
      old_string: 'for item in items:\n    run(item)',
      new_string: 'for item in items:\n    validate(item)\n    run(item)',
    }, context);

    assert.strictEqual(output.status, 'success');
    const content = fs.readFileSync(file, 'utf-8');
    assert.ok(content.includes('validate(item)\r\n    run(item)'));
    assert.ok(!/(?<!\r)\n/.test(content));
  });

  test('edit_file rejects an identical replacement as a no-op', async () => {
    const file = path.join(root, 'module.py');
    fs.writeFileSync(file, 'value = 1\n', 'utf-8');

    const output = await new EditTool().execute({
      file_path: file,
      old_string: 'value = 1',
      new_string: 'value = 1',
    }, context);

    assert.strictEqual(output.status, 'failure');
    assert.strictEqual(output.errorCode, 'NO_CHANGES');
    assert.strictEqual(fs.readFileSync(file, 'utf-8'), 'value = 1\n');
  });

  test('grep accepts a single file path', async () => {
    const file = path.join(root, 'module.py');
    fs.writeFileSync(file, 'alpha\nneedle = 42\nomega\n', 'utf-8');

    const output = await new GrepTool().execute({
      pattern: 'needle',
      path: file,
      output_mode: 'content',
    }, context);

    assert.strictEqual(output.status, 'success');
    assert.match(String(output.content), /module\.py:2:needle = 42/);
  });

  test('grep fallback treats alternation as a regular expression', async () => {
    const file = path.join(root, 'module.py');
    fs.writeFileSync(file, 'PairGrid\nhue_order\n', 'utf-8');
    const tool = new GrepTool();

    const content = await (tool as any).executeWithNodeJS({
      pattern: 'pairplot|PairGrid|hue_order',
      path: file,
      output_mode: 'content',
    }, file, context);

    assert.match(content, /PairGrid/);
    assert.match(content, /hue_order/);
  });

  test('read_file bounds an unspecified text read and provides continuation metadata', async () => {
    const file = path.join(root, 'large.py');
    fs.writeFileSync(file, Array.from({ length: 500 }, (_, index) => `line_${index + 1}`).join('\n'), 'utf-8');

    const output = await new ReadTool().execute({ file_path: file }, context);
    const content = String(output.content);

    assert.strictEqual(output.status, 'success');
    assert.match(content, /showing: 1-300/);
    assert.match(content, /\[truncated: use offset=300 and limit=300 to continue\]/);
    assert.ok(!content.includes('line_500'));
  });

  test('SWE-bench reads are capped even when the model requests a large range', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'xiaoba-read-swebench-'));
    const file = path.join(dir, 'large.txt');
    fs.writeFileSync(file, Array.from({ length: 500 }, (_, index) => `line-${index + 1}`).join('\n'));

    const tool = new ReadTool();
    const result = await tool.execute(
      { file_path: file, limit: 500 },
      {
        workingDirectory: dir,
        conversationHistory: [],
        activeSkillName: 'swebench-solver',
      },
    );
    const content = String(result.content);

    assert.match(content, /showing: 1-160/);
    assert.match(content, /offset=160 and limit=160/);
    assert.doesNotMatch(content, /line-161/);
  });

  test('file tool descriptions expose focused usage guidance to the model', () => {
    assert.match(new ReadTool().definition.description, /default to 300 lines/);
    assert.match(new GrepTool().definition.description, /file or directory/);
  });

  test('execute_shell isolates SWE-bench Python imports to the candidate workspace', async () => {
    const output = await new ShellTool().execute({
      command: 'node -e "console.log(process.env.PYTHONPATH); console.log(process.env.PYTHONNOUSERSITE)"',
    }, {
      ...context,
      activeSkillName: 'swebench-solver',
    });
    const content = String(output.content);

    assert.strictEqual(output.status, 'success');
    assert.match(content, new RegExp(root.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'));
    assert.match(content, /\n1(?:\r?\n|$)/);
  });
});
