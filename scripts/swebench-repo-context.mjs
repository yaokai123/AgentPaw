import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export function buildSwebenchRepoMap(workspace, problemFile, options = {}) {
  const normalizedScript = path.join(path.dirname(fileURLToPath(import.meta.url)), 'swebench-repo-map.py');
  const commands = process.platform === 'win32'
    ? [['python', []], ['py', ['-3']]]
    : [['python3', []], ['python', []]];
  for (const [command, prefix] of commands) {
    const result = spawnSync(command, [
      ...prefix,
      normalizedScript,
      '--workspace', workspace,
      '--problem-file', problemFile,
      '--max-files', String(options.maxFiles || 300),
      '--max-symbols', String(options.maxSymbols || 500),
      '--max-chars', String(options.maxChars || 18_000),
    ], {
      cwd: workspace,
      encoding: 'utf-8',
      timeout: options.timeoutMs || 20_000,
      maxBuffer: 2 * 1024 * 1024,
      shell: false,
    });
    if (!result.error && result.status === 0 && result.stdout.trim()) {
      return result.stdout.trim();
    }
  }
  return 'AST repository map unavailable; use bounded repository inspection.';
}

export function buildFrameworkValidationGuide(workspace) {
  const exists = value => fs.existsSync(path.join(workspace, value));
  const lines = ['FRAMEWORK-AWARE VALIDATION GUIDE'];
  if (exists('django') && (exists('tests/runtests.py') || exists('tests'))) {
    lines.push(
      '- Django source checkout detected.',
      '- Use the repository test runner: python tests/runtests.py <app_or_test_label>. Generic pytest is not accepted because it can bypass Django test settings and import-path setup.',
      '- Run from the repository root and let the harness set the working directory; do not use quoted cmd.exe-style set PYTHONPATH assignments.',
      '- For a focused reproduction, use the nearest existing Django test module before inventing a standalone environment.',
      '- If manage.py exists, a focused manage.py test label is acceptable; do not assume manage.py exists.',
      '- For data migrations or uniqueness conflicts, reproduce an already-existing target row, assert the documented warning/output contract, and cover forward plus reverse behavior. A silent skip is not equivalent to a warning.',
    );
  } else if (exists('manage.py')) {
    lines.push(
      '- Django application detected.',
      '- Prefer: python manage.py test <focused.test.label>.',
    );
  }
  if (
    !(exists('django') && exists('tests/runtests.py'))
    && (exists('pytest.ini') || exists('pyproject.toml') || exists('tox.ini'))
  ) {
    lines.push(
      '- Pytest-compatible project markers detected.',
      '- Prefer a focused node id: python -m pytest path/to/test_file.py::test_name -q.',
    );
  }
  if (exists('package.json')) {
    lines.push('- Node project detected; inspect package.json scripts before choosing npm test or a narrower script.');
  }
  if (lines.length === 1) {
    lines.push('- No known framework marker was detected. Inspect existing test entrypoints before running broad commands.');
  }
  lines.push(
    '- First reproduce the public failure with the narrowest existing test or minimal script, then edit source, then rerun the same check.',
    '- A self-authored reproduction is supporting evidence, not a substitute for nearby regression tests when those tests can run.',
  );
  return lines.join('\n');
}
