import { describe, test } from 'node:test';
import * as assert from 'node:assert';
import {
  buildPublicContractCoverage,
  extractPublicContractCues,
  findPublicContractCoverageViolations,
} from '../scripts/swebench-contract-coverage.mjs';

describe('SWE-bench public contract coverage', () => {
  test('extracts named settings, classes, functions, and template tags', () => {
    const cues = extractPublicContractCues([
      'Add support for SCRIPT_NAME in STATIC_URL and MEDIA_URL.',
      'FileSystemStorage and StaticFilesStorage ignore SCRIPT_NAME.',
      'The {% static "x" %} tag calls build_url().',
    ].join(' '));

    assert.ok(cues.includes('SCRIPT_NAME'));
    assert.ok(cues.includes('STATIC_URL'));
    assert.ok(cues.includes('MEDIA_URL'));
    assert.ok(cues.includes('FileSystemStorage'));
    assert.ok(cues.includes('StaticFilesStorage'));
    assert.ok(cues.includes('{% static %}'));
    assert.ok(cues.includes('build_url'));
  });

  test('reports named surfaces absent from a downstream-only patch', () => {
    const facts = buildPublicContractCoverage(
      'Add support for SCRIPT_NAME in STATIC_URL and MEDIA_URL. FileSystemStorage must also work.',
      [
        'diff --git a/django/templatetags/static.py b/django/templatetags/static.py\n',
        '--- a/django/templatetags/static.py\n',
        '+++ b/django/templatetags/static.py\n',
        '@@ -1 +1 @@\n',
        '-return url\n',
        '+return request.META["SCRIPT_NAME"] + url\n',
      ].join(''),
    );

    assert.match(facts, /PATCH_MENTIONS SCRIPT_NAME/);
    assert.match(facts, /PATCH_DOES_NOT_MENTION STATIC_URL/);
    assert.match(facts, /PATCH_DOES_NOT_MENTION MEDIA_URL/);
    assert.match(facts, /PATCH_DOES_NOT_MENTION FileSystemStorage/);
    assert.match(facts, /downstream adapter-only change is insufficient/);
  });

  test('flags adapter-only patches for explicitly shared setting and storage contracts', () => {
    const violations = findPublicContractCoverageViolations(
      'Add support for SCRIPT_NAME in STATIC_URL and MEDIA_URL. FileSystemStorage also ignores it.',
      [
        'diff --git a/project/templatetags/static.py b/project/templatetags/static.py\n',
        '--- a/project/templatetags/static.py\n',
        '+++ b/project/templatetags/static.py\n',
        '@@ -1 +1 @@\n',
        '-return url\n',
        '+return request.META["SCRIPT_NAME"] + url\n',
      ].join(''),
    );

    assert.deepStrictEqual(violations, ['downstream_only_shared_contract']);
  });

  test('rejects Django static template tag owner for direct STATIC_URL MEDIA_URL access fixes', () => {
    const violations = findPublicContractCoverageViolations(
      'Add support for SCRIPT_NAME in STATIC_URL and MEDIA_URL.',
      [
        'diff --git a/django/templatetags/static.py b/django/templatetags/static.py\n',
        '--- a/django/templatetags/static.py\n',
        '+++ b/django/templatetags/static.py\n',
        '@@ -1 +1,3 @@\n',
        '+from urllib.parse import urlsplit\n',
        '+from django.urls import get_script_prefix\n',
        '+prefix = urljoin(get_script_prefix(), prefix.lstrip("/"))\n',
      ].join(''),
    );

    assert.deepStrictEqual(violations, ['downstream_only_shared_contract']);
  });

  test('allows Django settings owner for STATIC_URL MEDIA_URL SCRIPT_NAME fixes', () => {
    const violations = findPublicContractCoverageViolations(
      'Add support for SCRIPT_NAME in STATIC_URL and MEDIA_URL.',
      [
        'diff --git a/django/conf/__init__.py b/django/conf/__init__.py\n',
        '--- a/django/conf/__init__.py\n',
        '+++ b/django/conf/__init__.py\n',
        '@@ -1 +1,5 @@\n',
        '+from urllib.parse import urljoin, urlsplit\n',
        '+if name in ("MEDIA_URL", "STATIC_URL"):\n',
        '+    val = self._add_script_prefix(val)\n',
      ].join(''),
    );

    assert.deepStrictEqual(violations, []);
  });
});
