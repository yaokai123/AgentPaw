import fs from 'node:fs';
import path from 'node:path';

export function deriveDjangoTestLabel(workspace, passEvidence = []) {
  if (!fs.existsSync(path.join(workspace, 'django'))) return '';
  if (!fs.existsSync(path.join(workspace, 'tests', 'runtests.py'))) return '';
  const inspectedTestCandidates = passEvidence
    .flatMap(pass => pass.toolCalls || [])
    .flatMap(call => {
      const input = call.input && typeof call.input === 'object' ? call.input : {};
      return [input.file_path, input.path]
        .filter(value => typeof value === 'string');
    })
    .map(value => path.resolve(value))
    .filter(value => {
      const relative = path.relative(path.join(workspace, 'tests'), value);
      return relative
        && !relative.startsWith('..')
        && !path.isAbsolute(relative)
        && relative.endsWith('.py')
        && !relative.endsWith('__init__.py')
        && !relative.endsWith('runtests.py');
    });
  const selected = inspectedTestCandidates.at(-1)
    || deriveLabelFromInspectedSource(workspace, passEvidence);
  if (!selected) return '';
  return path.relative(path.join(workspace, 'tests'), selected)
    .replace(/\.py$/i, '')
    .split(path.sep)
    .join('.');
}

function deriveLabelFromInspectedSource(workspace, passEvidence) {
  const sourcePaths = passEvidence
    .flatMap(pass => pass.toolCalls || [])
    .flatMap(call => {
      const input = call.input && typeof call.input === 'object' ? call.input : {};
      return [input.file_path, input.path]
        .filter(value => typeof value === 'string');
    })
    .map(value => path.resolve(value))
    .filter(value => {
      const relative = path.relative(path.join(workspace, 'django'), value);
      return relative
        && !relative.startsWith('..')
        && !path.isAbsolute(relative)
        && relative.endsWith('.py');
    });
  for (const sourcePath of sourcePaths.toReversed()) {
    const testPath = sourcePathToDjangoTestPath(workspace, sourcePath);
    if (testPath) return testPath;
  }
  return '';
}

function sourcePathToDjangoTestPath(workspace, sourcePath) {
  const rel = path.relative(path.join(workspace, 'django'), sourcePath).split(path.sep).join('/');
  const stem = path.basename(rel, '.py');
  const candidates = [];
  if (rel.startsWith('utils/')) {
    candidates.push(path.join(workspace, 'tests', 'utils_tests', `test_${stem}.py`));
  }
  if (rel.startsWith('contrib/auth/migrations/')) {
    candidates.push(path.join(workspace, 'tests', 'auth_tests', 'test_migrations.py'));
  }
  if (rel.startsWith('contrib/staticfiles/')) {
    candidates.push(path.join(workspace, 'tests', 'staticfiles_tests', `test_${stem}.py`));
    candidates.push(path.join(workspace, 'tests', 'staticfiles_tests'));
  }
  if (rel === 'templatetags/static.py') {
    candidates.push(path.join(workspace, 'tests', 'settings_tests', 'tests.py'));
    candidates.push(path.join(workspace, 'tests', 'staticfiles_tests'));
  }
  if (rel === 'core/files/storage.py') {
    candidates.push(path.join(workspace, 'tests', 'file_storage', 'tests.py'));
    candidates.push(path.join(workspace, 'tests', 'staticfiles_tests', 'test_storage.py'));
  }
  return candidates.find(candidate => fs.existsSync(candidate)) || '';
}
