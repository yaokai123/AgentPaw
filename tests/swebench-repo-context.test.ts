import { describe, test } from 'node:test';
import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import {
  buildFrameworkValidationGuide,
  buildSwebenchRepoMap,
} from '../scripts/swebench-repo-context.mjs';

describe('SWE-bench repository context', () => {
  test('builds a ranked source-only AST map within the output budget', () => {
    const workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'xiaoba-repo-map-'));
    fs.mkdirSync(path.join(workspace, 'django', 'core'), { recursive: true });
    fs.mkdirSync(path.join(workspace, 'django', 'templatetags'), { recursive: true });
    fs.mkdirSync(path.join(workspace, 'tests'), { recursive: true });
    fs.writeFileSync(path.join(workspace, 'django', 'core', 'files.py'), [
      'class FileSystemStorage:',
      '    """Owns STATIC_URL and MEDIA_URL behavior."""',
      '    def url(self, name, script_name=None):',
      '        return name',
      '',
    ].join('\n'));
    fs.writeFileSync(path.join(workspace, 'tests', 'test_files.py'), 'def test_static_url(): pass\n');
    fs.writeFileSync(
      path.join(workspace, 'django', 'templatetags', 'static.py'),
      'def static(path):\n    return path\n',
    );
    const problemFile = path.join(workspace, 'problem.txt');
    fs.writeFileSync(problemFile, 'FileSystemStorage must apply SCRIPT_NAME to STATIC_URL and MEDIA_URL.');

    const map = buildSwebenchRepoMap(workspace, problemFile, { maxChars: 4_000 });

    assert.match(map, /django\/core\/files\.py/);
    assert.match(map, /class FileSystemStorage/);
    assert.match(map, /def url\(self, name, script_name=None\)/);
    assert.doesNotMatch(map, /tests\/test_files\.py/);
    assert.ok(
      map.indexOf('[django/core/files.py]') < map.indexOf('[django/templatetags/static.py]'),
    );
    assert.ok(map.length <= 4_000);
  });

  test('detects Django and pytest validation entrypoints conservatively', () => {
    const workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'xiaoba-test-guide-'));
    fs.mkdirSync(path.join(workspace, 'django'));
    fs.mkdirSync(path.join(workspace, 'tests'));
    fs.writeFileSync(path.join(workspace, 'tests', 'runtests.py'), '');
    fs.writeFileSync(path.join(workspace, 'pytest.ini'), '[pytest]\n');

    const guide = buildFrameworkValidationGuide(workspace);

    assert.match(guide, /python tests\/runtests\.py/);
    assert.doesNotMatch(guide, /Prefer a focused node id: python -m pytest/);
    assert.match(guide, /Generic pytest is not accepted/);
    assert.match(guide, /already-existing target row/);
    assert.match(guide, /silent skip is not equivalent to a warning/);
    assert.doesNotMatch(guide, /python manage\.py test/);
  });
});
