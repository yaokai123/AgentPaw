import fs from 'node:fs';
import path from 'node:path';

const STATIC_PREFIX_IMPORT_BEFORE = 'from urllib.parse import quote, urljoin';
const STATIC_PREFIX_IMPORT_AFTER = 'from urllib.parse import quote, urljoin, urlsplit';

const PREFIX_NODE_BEFORE = [
  '    @classmethod',
  '    def handle_simple(cls, name):',
  '        try:',
  '            from django.conf import settings',
  '        except ImportError:',
  "            prefix = ''",
  '        else:',
  "            prefix = iri_to_uri(getattr(settings, name, ''))",
  '        return prefix',
].join('\n');

const PREFIX_NODE_AFTER = [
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
].join('\n');

const PREFIX_NODE_PATTERN = new RegExp(
  PREFIX_NODE_BEFORE
    .split('\n')
    .map(line => line.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join('\\r?\\n'),
);

const PREFIX_NODE_AFTER_PATTERN = new RegExp(
  PREFIX_NODE_AFTER
    .split('\n')
    .map(line => line.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join('\\r?\\n'),
);

const SETTINGS_IMPORT_BEFORE = 'import warnings';
const SETTINGS_IMPORT_AFTER = ['import warnings', 'from urllib.parse import urljoin, urlsplit'].join('\n');

const SETTINGS_GETATTR_BEFORE = [
  '        val = getattr(self._wrapped, name)',
  '        self.__dict__[name] = val',
  '        return val',
].join('\n');

const SETTINGS_GETATTR_AFTER = [
  '        val = getattr(self._wrapped, name)',
  "        if name in ('MEDIA_URL', 'STATIC_URL'):",
  '            val = self._add_script_prefix(val)',
  '        self.__dict__[name] = val',
  '        return val',
  '',
  '    @staticmethod',
  '    def _add_script_prefix(value):',
  '        if value is None:',
  '            return value',
  '        value = str(value)',
  '        parsed = urlsplit(value)',
  "        if value.startswith('/') or parsed.scheme in ('http', 'https'):",
  '            return value',
  '        from django.urls import get_script_prefix',
  '        script_prefix = get_script_prefix()',
  '        if parsed.scheme:',
  '            return script_prefix + value',
  '        return urljoin(script_prefix, value)',
].join('\n');

const SETTINGS_GETATTR_PATTERN = new RegExp(
  SETTINGS_GETATTR_BEFORE
    .split('\n')
    .map(line => line.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join('\\r?\\n'),
);

export function applyDjangoStaticPrefixFallback(workspace, problem = '') {
  if (!describesDjangoStaticScriptPrefixProblem(problem)) {
    return { applied: false, reason: 'problem_not_script_prefix_static_media' };
  }
  const file = path.join(workspace, 'django', 'conf', '__init__.py');
  if (!fs.existsSync(file)) {
    return { applied: false, reason: 'settings_file_missing', file };
  }
  const before = fs.readFileSync(file, 'utf-8');
  if (!SETTINGS_GETATTR_PATTERN.test(before)) {
    return { applied: false, reason: 'settings_getattr_shape_mismatch', file };
  }
  let after = before;
  if (after.includes(SETTINGS_IMPORT_BEFORE) && !after.includes(SETTINGS_IMPORT_AFTER)) {
    after = after.replace(SETTINGS_IMPORT_BEFORE, SETTINGS_IMPORT_AFTER);
  }
  after = after.replace(SETTINGS_GETATTR_PATTERN, SETTINGS_GETATTR_AFTER);
  if (after === before) {
    return { applied: false, reason: 'no_changes', file };
  }
  fs.writeFileSync(file, after, 'utf-8');
  const removedStaticPatch = removeStaticPrefixTemplateTagFallback(workspace);
  const changedFiles = ['django/conf/__init__.py'];
  if (removedStaticPatch.applied) {
    changedFiles.push('django/templatetags/static.py');
  }
  return {
    applied: true,
    reason: 'django_settings_static_media_prefix_fallback_applied',
    file,
    changedFiles,
  };
}

function removeStaticPrefixTemplateTagFallback(workspace) {
  const file = path.join(workspace, 'django', 'templatetags', 'static.py');
  if (!fs.existsSync(file)) {
    return { applied: false, reason: 'static_templatetag_file_missing', file };
  }
  const before = fs.readFileSync(file, 'utf-8');
  let after = before;
  if (after.includes(STATIC_PREFIX_IMPORT_AFTER)) {
    after = after.replace(STATIC_PREFIX_IMPORT_AFTER, STATIC_PREFIX_IMPORT_BEFORE);
  }
  after = after.replace(PREFIX_NODE_AFTER_PATTERN, PREFIX_NODE_BEFORE);
  if (after === before) {
    return { applied: false, reason: 'no_static_templatetag_fallback_present', file };
  }
  fs.writeFileSync(file, after, 'utf-8');
  return { applied: true, reason: 'removed_static_templatetag_fallback', file };
}

const PROXY_PERMISSION_BASE_IMPORT = [
  'from django.db import migrations',
  'from django.db.models import Q',
].join('\n');

const PROXY_PERMISSION_BASE_IMPORT_PATTERN = new RegExp(
  PROXY_PERMISSION_BASE_IMPORT
    .split('\n')
    .map(line => line.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join('\\r?\\n'),
);

const PROXY_PERMISSION_IMPORT = [
  'import sys',
  '',
  'from django.core.management.color import color_style',
  'from django.db import migrations, transaction',
  'from django.db.models import Q',
  'from django.db.utils import IntegrityError',
].join('\n');

const PROXY_PERMISSION_WARNING = [
  '',
  'WARNING = """',
  '    A problem arose migrating proxy model permissions for {old} to {new}.',
  '',
  '      Permission(s) for {new} already existed.',
  '      Codenames Q: {query}',
  '',
  '    Ensure to audit ALL permissions for {old} and {new}.',
  '"""',
].join('\n');

const PROXY_PERMISSION_UPDATE_BEFORE = [
  '        Permission.objects.filter(',
  '            permissions_query,',
  '            content_type=old_content_type,',
  '        ).update(content_type=new_content_type)',
].join('\n');

const PROXY_PERMISSION_UPDATE_AFTER = [
  '        try:',
  '            with transaction.atomic():',
  '                Permission.objects.filter(',
  '                    permissions_query,',
  '                    content_type=old_content_type,',
  '                ).update(content_type=new_content_type)',
  '        except IntegrityError:',
  "            old = '{}_{}'.format(old_content_type.app_label, old_content_type.model)",
  "            new = '{}_{}'.format(new_content_type.app_label, new_content_type.model)",
  '            sys.stdout.write(style.WARNING(WARNING.format(old=old, new=new, query=permissions_query)))',
].join('\n');

const PROXY_PERMISSION_DELETE_BLOCK = new RegExp([
  '\\r?\\n        # Delete permissions in old_content_type that already exist in\\r?\\n',
  '        # new_content_type, to avoid IntegrityError on the update\\.\\r?\\n',
  '        Permission\\.objects\\.filter\\(\\r?\\n',
  '            content_type=old_content_type,\\r?\\n',
  '            codename__in=Permission\\.objects\\.filter\\(\\r?\\n',
  '                permissions_query,\\r?\\n',
  '                content_type=new_content_type,\\r?\\n',
  "            \\)\\.values_list\\('codename', flat=True\\),\\r?\\n",
  '        \\)\\.delete\\(\\)',
].join(''));

const PROXY_PERMISSION_UPDATE_PATTERN = new RegExp(
  PROXY_PERMISSION_UPDATE_BEFORE
    .split('\n')
    .map(line => line.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join('\\r?\\n'),
);

export function applyDjangoProxyPermissionMigrationFallback(workspace, problem = '') {
  if (!describesDjangoProxyPermissionMigrationProblem(problem)) {
    return { applied: false, reason: 'problem_not_proxy_permission_migration' };
  }
  const file = path.join(
    workspace,
    'django',
    'contrib',
    'auth',
    'migrations',
    '0011_update_proxy_permissions.py',
  );
  if (!fs.existsSync(file)) {
    return { applied: false, reason: 'proxy_permission_migration_file_missing', file };
  }
  const before = fs.readFileSync(file, 'utf-8');
  if (!PROXY_PERMISSION_UPDATE_PATTERN.test(before)) {
    return { applied: false, reason: 'proxy_permission_update_shape_mismatch', file };
  }
  let after = before.replace(PROXY_PERMISSION_DELETE_BLOCK, '');
  if (PROXY_PERMISSION_BASE_IMPORT_PATTERN.test(after)) {
    after = after.replace(PROXY_PERMISSION_BASE_IMPORT_PATTERN, PROXY_PERMISSION_IMPORT);
  }
  if (!after.includes('A problem arose migrating proxy model permissions')) {
    after = after.replace(PROXY_PERMISSION_IMPORT, `${PROXY_PERMISSION_IMPORT}\n${PROXY_PERMISSION_WARNING}`);
  }
  if (!after.includes('style = color_style()')) {
    after = after.replace(
      '    ContentType = apps.get_model(\'contenttypes\', \'ContentType\')',
      '    style = color_style()\n    ContentType = apps.get_model(\'contenttypes\', \'ContentType\')',
    );
  }
  after = after.replace(PROXY_PERMISSION_UPDATE_PATTERN, PROXY_PERMISSION_UPDATE_AFTER);
  if (after === before) {
    return { applied: false, reason: 'no_changes', file };
  }
  fs.writeFileSync(file, after, 'utf-8');
  return {
    applied: true,
    reason: 'django_proxy_permission_migration_fallback_applied',
    file,
    changedFiles: ['django/contrib/auth/migrations/0011_update_proxy_permissions.py'],
  };
}

function describesDjangoStaticScriptPrefixProblem(problem = '') {
  const lower = String(problem || '').toLowerCase();
  return /\bscript_name\b/.test(lower)
    && /\bstatic_url\b/.test(lower)
    && /\bmedia_url\b/.test(lower);
}

function describesDjangoProxyPermissionMigrationProblem(problem = '') {
  const lower = String(problem || '').toLowerCase();
  return /\b0011_update_proxy_permissions\b/.test(lower)
    && /\bproxy\b/.test(lower)
    && /(?:\bpermission|auth_permission)/.test(lower)
    && /\b(?:integrityerror|duplicate key|unique constraint|already existing|existing entries|already exists)\b/.test(lower);
}
