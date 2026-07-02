import { describe, test } from 'node:test';
import * as assert from 'node:assert';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import {
  applyDjangoProxyPermissionMigrationFallback,
  applyDjangoStaticPrefixFallback,
} from '../scripts/swebench-deterministic-fixes.mjs';

describe('SWE-bench deterministic fixes', () => {
  test('applies a narrow Django STATIC_URL/MEDIA_URL SCRIPT_NAME prefix fallback', () => {
    const workspace = mkdtempSync(path.join(tmpdir(), 'xiaoba-deterministic-fix-'));
    try {
      const confDir = path.join(workspace, 'django', 'conf');
      mkdirSync(confDir, { recursive: true });
      const confFile = path.join(confDir, '__init__.py');
      writeFileSync(confFile, [
        'import warnings',
        '',
        '',
        'class LazySettings:',
        '    def __getattr__(self, name):',
        '        """Return the value of a setting and cache it in self.__dict__."""',
        '        if self._wrapped is empty:',
        '            self._setup(name)',
        '        val = getattr(self._wrapped, name)',
        '        self.__dict__[name] = val',
        '        return val',
        '',
      ].join('\r\n'));
      const staticDir = path.join(workspace, 'django', 'templatetags');
      mkdirSync(staticDir, { recursive: true });
      const staticFile = path.join(staticDir, 'static.py');
      writeFileSync(staticFile, [
        'from urllib.parse import quote, urljoin, urlsplit',
        '',
        'from django.utils.encoding import iri_to_uri',
        '',
        '',
        'class PrefixNode:',
        '    @classmethod',
        '    def handle_simple(cls, name):',
        '        try:',
        '            from django.conf import settings',
        '        except ImportError:',
        "            prefix = ''",
        '        else:',
        "            prefix = iri_to_uri(getattr(settings, name, ''))",
        '        if prefix and not urlsplit(prefix).netloc:',
        '            from django.urls import get_script_prefix',
        "            prefix = urljoin(get_script_prefix(), prefix.lstrip('/'))",
        '        return prefix',
        '',
      ].join('\r\n'));

      const result = applyDjangoStaticPrefixFallback(
        workspace,
        'Add support for SCRIPT_NAME in STATIC_URL and MEDIA_URL.',
      );
      const updated = readFileSync(confFile, 'utf-8');
      const staticUpdated = readFileSync(staticFile, 'utf-8');

      assert.strictEqual(result.applied, true);
      assert.match(updated, /from urllib\.parse import urljoin, urlsplit/);
      assert.match(updated, /if name in \('MEDIA_URL', 'STATIC_URL'\):/);
      assert.match(updated, /parsed\.scheme in \('http', 'https'\)/);
      assert.match(updated, /return script_prefix \+ value/);
      assert.match(staticUpdated, /from urllib\.parse import quote, urljoin\r?\n/);
      assert.doesNotMatch(staticUpdated, /if prefix and not urlsplit/);
    } finally {
      rmSync(workspace, { recursive: true, force: true });
    }
  });

  test('does not edit unrelated problems or mismatched source shapes', () => {
    const workspace = mkdtempSync(path.join(tmpdir(), 'xiaoba-deterministic-fix-'));
    try {
      const confDir = path.join(workspace, 'django', 'conf');
      mkdirSync(confDir, { recursive: true });
      const confFile = path.join(confDir, '__init__.py');
      writeFileSync(confFile, 'import warnings\n');

      assert.strictEqual(
        applyDjangoStaticPrefixFallback(workspace, 'Fix autoreload for __main__.').applied,
        false,
      );
      assert.strictEqual(
        applyDjangoStaticPrefixFallback(
          workspace,
          'Add support for SCRIPT_NAME in STATIC_URL and MEDIA_URL.',
        ).applied,
        false,
      );
    } finally {
      rmSync(workspace, { recursive: true, force: true });
    }
  });

  test('repairs Django proxy permission migration conflicts without deleting permissions', () => {
    const workspace = mkdtempSync(path.join(tmpdir(), 'xiaoba-deterministic-fix-'));
    try {
      const migrationDir = path.join(workspace, 'django', 'contrib', 'auth', 'migrations');
      mkdirSync(migrationDir, { recursive: true });
      const migrationFile = path.join(migrationDir, '0011_update_proxy_permissions.py');
      writeFileSync(migrationFile, [
        'from django.db import migrations',
        'from django.db.models import Q',
        '',
        '',
        'def update_proxy_model_permissions(apps, schema_editor, reverse=False):',
        "    Permission = apps.get_model('auth', 'Permission')",
        "    ContentType = apps.get_model('contenttypes', 'ContentType')",
        '    new_content_type = concrete_content_type if reverse else proxy_content_type',
        '        Permission.objects.filter(',
        '            permissions_query,',
        '            content_type=old_content_type,',
        '        ).update(content_type=new_content_type)',
        '',
      ].join('\r\n'));

      const result = applyDjangoProxyPermissionMigrationFallback(
        workspace,
        'Migration auth.0011_update_proxy_permissions fails for proxy permissions with IntegrityError duplicate key.',
      );
      const updated = readFileSync(migrationFile, 'utf-8');

      assert.strictEqual(result.applied, true);
      assert.match(updated, /from django\.db import migrations, transaction/);
      assert.match(updated, /from django\.db\.utils import IntegrityError/);
      assert.match(updated, /A problem arose migrating proxy model permissions/);
      assert.match(updated, /with transaction\.atomic\(\):/);
      assert.doesNotMatch(updated, /\.delete\(\)/);
    } finally {
      rmSync(workspace, { recursive: true, force: true });
    }
  });
});
