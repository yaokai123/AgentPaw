import { findPublicContractCoverageViolations } from './swebench-contract-coverage.mjs';
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';

const TEST_PATH_PATTERNS = [
  /(^|\/)tests?(\/|$)/i,
  /(^|\/)__tests__(\/|$)/i,
  /(^|\/)testing(\/|$)/i,
  /(^|\/)test_[^/]+\.py$/i,
  /(^|\/)[^/]+_test\.py$/i,
  /\.(test|spec)\.[cm]?[jt]sx?$/i,
];

export function analyzeCandidate(fullPatch, passEvidence = [], options = {}) {
  const sections = splitPatch(fullPatch);
  const changedFiles = sections.map(section => section.path).filter(Boolean);
  const testFiles = changedFiles.filter(isTestPath);
  const sourceFiles = changedFiles.filter(file => !isTestPath(file));
  const sourcePatch = sections
    .filter(section => section.path && !isTestPath(section.path))
    .map(section => section.content)
    .join('');
  const validation = collectPostPatchValidation(passEvidence, options);
  const review = [...passEvidence]
    .reverse()
    .find(pass => pass.name === 'review' || pass.name === 'review-final');
  const blockingReasons = [];
  if (!fullPatch.trim()) blockingReasons.push('empty_full_patch');
  if (sourceFiles.length === 0 || !sourcePatch.trim()) blockingReasons.push('empty_source_patch');
  if (!review?.completed) blockingReasons.push('review_not_completed');
  if (
    review?.reviewDecision === 'REVISE'
    && review?.decisionSource !== 'deterministic_candidate_gate'
  ) {
    blockingReasons.push('review_rejected_candidate');
  }
  const invariantViolations = findPatchInvariantViolations(fullPatch, {
    problem: options.problem,
    passEvidence,
    workspace: options.workspace,
  });
  blockingReasons.push(...invariantViolations);
  blockingReasons.push(...findValidationEvidenceViolations(passEvidence, {
    ...options,
    requirePassingValidation: options.requirePassingValidation,
  }));
  if (sections.some(section => !section.path)) blockingReasons.push('malformed_diff_section');

  return {
    schema_version: 1,
    changed_files: changedFiles,
    source_files: sourceFiles,
    test_files: testFiles,
    full_patch_bytes: Buffer.byteLength(fullPatch),
    exported_patch_bytes: Buffer.byteLength(sourcePatch),
    source_patch: sourcePatch,
    passes: passEvidence.map(pass => ({
      name: pass.name,
      completed: Boolean(pass.completed),
      changed_patch: Boolean(pass.changedPatch),
      review_decision: pass.reviewDecision || null,
      decision_source: pass.decisionSource || null,
      error: pass.error || null,
      tool_calls: pass.toolCalls?.length || 0,
    })),
    validation: {
      commands: validation,
      supporting_probes: collectPostPatchSupportingProbes(passEvidence, options),
      attempted: validation.length > 0,
      passed: Boolean(fullPatch.trim()) && validation.some(item => item.passed),
      baseline_only: !fullPatch.trim() && validation.some(item => item.passed),
    },
    submission_gate: {
      status: blockingReasons.length === 0 ? 'pass' : 'blocked',
      blocking_reasons: blockingReasons,
    },
  };
}

export function findPatchInvariantViolations(patch, options = {}) {
  const violations = splitPatch(patch).flatMap(section => {
    const sectionViolations = [];
    if (/\bdef deconstruct\s*\(/.test(section.content)) {
      const addedLines = section.content
        .split(/\r?\n/)
        .filter(line => line.startsWith('+') && !line.startsWith('+++'));
      if (addedLines.some(line => /\bnot\s+callable\s*\(/.test(line))) {
        sectionViolations.push('deconstruction_drops_callable');
      }
    }

    const removedLines = section.content
      .split(/\r?\n/)
      .filter(line => line.startsWith('-') && !line.startsWith('---'));
    const addedLines = section.content
      .split(/\r?\n/)
      .filter(line => line.startsWith('+') && !line.startsWith('+++'));
    const removedOptionalAttributes = removedLines.flatMap(line => {
      const match = line.match(
        /\bgetattr\s*\(\s*([A-Za-z_][\w.]*)\s*,\s*['"]([^'"]+)['"]\s*,\s*None\s*\)/,
      );
      return match ? [{ object: match[1], attribute: match[2] }] : [];
    });
    const resultingLines = section.content
      .split(/\r?\n/)
      .filter(line =>
        !line.startsWith('-')
        && !line.startsWith('diff --git ')
        && !line.startsWith('---')
        && !line.startsWith('+++')
        && !line.startsWith('@@')
      );
    const directlyAccessedAttributes = resultingLines.flatMap(line =>
      [...line.matchAll(/\b([A-Za-z_][\w.]*)\.([A-Za-z_][\w]*)\b/g)]
        .map(match => ({ object: match[1], attribute: match[2] }))
    );
    const replacementGuards = addedLines.flatMap(line => {
      const guarded = [];
      for (const match of line.matchAll(
        /\bgetattr\s*\(\s*([A-Za-z_][\w.]*)\s*,\s*['"]([^'"]+)['"]/g,
      )) {
        guarded.push({ object: match[1], attribute: match[2] });
      }
      for (const match of line.matchAll(
        /\bhasattr\s*\(\s*([A-Za-z_][\w.]*)\s*,\s*['"]([^'"]+)['"]\s*\)/g,
      )) {
        guarded.push({ object: match[1], attribute: match[2] });
      }
      return guarded;
    });
    if (removedOptionalAttributes.some(removed =>
      directlyAccessedAttributes.some(added =>
        added.object === removed.object && added.attribute === removed.attribute
      )
      && !replacementGuards.some(guard =>
        guard.object === removed.object && guard.attribute === removed.attribute
      )
    )) {
      sectionViolations.push('optional_attribute_guard_removed');
    }

    const normalizedPath = String(section.path || '').replace(/\\/g, '/');
    const addsDestructiveDelete = addedLines.some(line =>
      /\.(?:delete|remove|unlink)\s*\(/.test(line)
    );
    if (
      /(^|\/)migrations?(\/|$)/i.test(normalizedPath)
      && addsDestructiveDelete
      && !hasSuccessfulFocusedTest(options.passEvidence || [], options)
    ) {
      sectionViolations.push('destructive_migration_without_passing_test');
    }
    return sectionViolations;
  });
  violations.push(
    ...findPublicContractCoverageViolations(options.problem || '', patch),
  );
  if (
    patchTouchesMigration(patch)
    && describesExistingMigrationConflict(options.problem)
    && !hasSuccessfulMigrationConflictTest(options.passEvidence || [], options)
  ) {
    violations.push('migration_conflict_scenario_not_validated');
  }
  if (
    patchTouchesMigration(patch)
    && describesExistingMigrationConflict(options.problem)
    && silentlySkipsMigrationConflict(patch)
  ) {
    violations.push('migration_conflict_silently_skipped');
  }
  if (
    patchTouchesMigration(patch)
    && describesExistingMigrationConflict(options.problem)
    && deletesMigrationPermissions(patch)
  ) {
    violations.push('migration_conflict_deletes_permissions');
  }
  if (
    patchTouchesMigration(patch)
    && describesExistingMigrationConflict(options.problem)
    && skipsEntireMigrationPermissionSet(patch)
  ) {
    violations.push('migration_conflict_skips_entire_permission_set');
  }
  if (hasStorageTopLevelUrlImportForScriptPrefix(patch, options.problem)) {
    violations.push('storage_top_level_django_urls_import');
  }
  if (hasBroadStorageRewriteForScriptPrefix(patch, options.problem)) {
    violations.push('storage_script_name_broad_unrelated_rewrite');
  }
  if (missesScriptPrefixAccessOwner(patch, options.problem)) {
    violations.push('script_name_prefix_access_not_covered');
  }
  return [...new Set(violations)];
}

function hasSuccessfulFocusedTest(passEvidence, options = {}) {
  return passEvidence.some(pass =>
    (pass.toolCalls || []).some(call => {
      if (call.name !== 'execute_shell') return false;
      const result = assessValidationCall(call, options);
      return result.kind === 'test' && result.passed;
    })
  );
}

function deletesMigrationPermissions(patch) {
  return splitPatch(patch).some(section => {
    const normalizedPath = String(section.path || '').replace(/\\/g, '/');
    if (!/(^|\/)django\/contrib\/auth\/migrations\/0011_update_proxy_permissions\.py$/i.test(normalizedPath)
      && !/(^|\/)migrations?\/[^/]+\.py$/i.test(normalizedPath)) {
      return false;
    }
    const addedLines = section.content
      .split(/\r?\n/)
      .filter(line => line.startsWith('+') && !line.startsWith('+++'));
    const mentionsPermission = /Permission\b|permission|auth_permission|codename|content_type/i.test(
      section.content,
    );
    return mentionsPermission && addedLines.some(line => /\.delete\s*\(/.test(line));
  });
}

function skipsEntireMigrationPermissionSet(patch) {
  return splitPatch(patch).some(section => {
    const normalizedPath = String(section.path || '').replace(/\\/g, '/');
    if (!/(^|\/)django\/contrib\/auth\/migrations\/0011_update_proxy_permissions\.py$/i.test(normalizedPath)
      && !/(^|\/)migrations?\/[^/]+\.py$/i.test(normalizedPath)) {
      return false;
    }
    const addedCode = section.content
      .split(/\r?\n/)
      .filter(line => line.startsWith('+') && !line.startsWith('+++'))
      .map(line => line.slice(1))
      .filter(line => !line.trimStart().startsWith('#'))
      .join('\n');
    const checksTargetExists = /Permission\.objects\.filter\s*\([\s\S]{0,400}content_type\s*=\s*new_content_type[\s\S]{0,240}\)\.exists\s*\(\s*\)/.test(addedCode)
      || /content_type\s*=\s*(?:target|new)_content_type[\s\S]{0,240}\.exists\s*\(\s*\)/.test(addedCode);
    const hasWholeUpdateElse = /\belse\s*:\s*[\s\S]{0,400}Permission\.objects\.filter\s*\([\s\S]{0,400}\)\.update\s*\(\s*content_type\s*=\s*new_content_type\s*\)/.test(addedCode)
      || /Skipping permission update for this model/i.test(addedCode);
    const conflictIsNotPerCodename = !/\b(?:exclude|filter)\s*\([\s\S]{0,220}codename__(?:in|exact)\b/.test(addedCode)
      && !/\bfor\s+\w+\s+in\s+.*codename/i.test(addedCode);
    return checksTargetExists && hasWholeUpdateElse && conflictIsNotPerCodename;
  });
}

function hasStorageTopLevelUrlImportForScriptPrefix(patch, problem = '') {
  if (!describesScriptPrefixStorageIssue(problem)) return false;
  return splitPatch(patch).some(section => {
    const normalizedPath = String(section.path || '').replace(/\\/g, '/');
    if (normalizedPath !== 'django/core/files/storage.py') return false;
    return section.content
      .split(/\r?\n/)
      .some(line =>
        line.startsWith('+')
        && !line.startsWith('+++')
        && /^(\+from\s+django\.urls\s+import|\+import\s+django\.urls\b)/.test(line)
      );
  });
}

function hasBroadStorageRewriteForScriptPrefix(patch, problem = '') {
  if (!describesScriptPrefixStorageIssue(problem)) return false;
  return splitPatch(patch).some(section => {
    const normalizedPath = String(section.path || '').replace(/\\/g, '/');
    if (normalizedPath !== 'django/core/files/storage.py') return false;
    const changedLines = section.content
      .split(/\r?\n/)
      .filter(line =>
        /^[+-]/.test(line)
        && !line.startsWith('+++')
        && !line.startsWith('---')
      );
    const removedStableStorageInternals = changedLines.some(line =>
      line.startsWith('-')
      && /(_datetime_from_timestamp|def\s+(?:exists|_save|get_accessed_time|get_created_time|get_modified_time)\b|FileExistsError)/.test(line)
    );
    return removedStableStorageInternals || changedLines.length > 70;
  });
}

function describesScriptPrefixStorageIssue(problem = '') {
  const lower = String(problem || '').toLowerCase();
  return /\b(script_name|static_url|media_url|filesystemstorage|staticfilesstorage)\b/.test(lower)
    && /\b(static_url|media_url|filesystemstorage|staticfilesstorage|storage)\b/.test(lower);
}

function missesScriptPrefixAccessOwner(patch, problem = '') {
  const lower = String(problem || '').toLowerCase();
  if (
    !/\bscript_name\b/.test(lower)
    || !/\bstatic_url\b/.test(lower)
    || !/\bmedia_url\b/.test(lower)
  ) {
    return false;
  }
  const changedFiles = splitPatch(patch)
    .map(section => String(section.path || '').replace(/\\/g, '/'))
    .filter(Boolean);
  if (changedFiles.length === 0) return false;
  const touchesUrlGenerationOnly = changedFiles.some(file =>
    file === 'django/core/files/storage.py'
    || file === 'django/contrib/staticfiles/storage.py'
  );
  const touchesPrefixAccessOwner = changedFiles.some(file =>
    file === 'django/templatetags/static.py'
    || file.startsWith('django/conf/')
  );
  return touchesUrlGenerationOnly && !touchesPrefixAccessOwner;
}

export function splitPatch(patch) {
  if (!patch.trim()) return [];
  const starts = [...patch.matchAll(/^diff --git /gm)].map(match => match.index);
  if (starts.length === 0) return [{ path: null, content: patch }];
  return starts.map((start, index) => {
    const content = patch.slice(start, starts[index + 1] ?? patch.length);
    const header = content.split(/\r?\n/, 1)[0];
    const match = header.match(/^diff --git a\/(.+?) b\/(.+)$/);
    return {
      path: match?.[2] || match?.[1] || null,
      content,
    };
  });
}

export function isTestPath(file) {
  const normalized = String(file || '').replace(/\\/g, '/');
  return TEST_PATH_PATTERNS.some(pattern => pattern.test(normalized));
}

export function isValidationCommand(input, options = {}) {
  return classifyValidationCommand(input, options).trusted;
}

export function classifyValidationCommand(input, options = {}) {
  const rawCommand = String(input?.command || input?.shell_command || '');
  const command = rawCommand.toLowerCase();
  if (hasSwebenchEnvironmentMutation(rawCommand)) {
    return { kind: 'environment_mutation', trusted: false };
  }
  const directScript = extractDirectPythonScript(rawCommand);
  if (directScript && looksLikeTestScript(directScript)) {
    const tracked = isTrackedRepositoryFile(directScript, options.workspace);
    if (tracked === false) return { kind: 'agent_test', trusted: false };
  }
  if (isDjangoSourceWorkspace(options.workspace) && isGenericPytestCommand(command)) {
    return { kind: 'wrong_test_runner', trusted: false };
  }
  if ([
    /\bpytest\b/,
    /\bpython(?:\.exe)?\s+-m\s+(?:unittest|pytest)\b/,
    /\bmanage\.py\s+test\b/,
    /\bruntests\.py\b/,
    /\bpython(?:\.exe)?\s+(?:"[^"]*(?:test|spec)[^"]*\.py"|'[^']*(?:test|spec)[^']*\.py'|[^\s;&|]*(?:test|spec)[^\s;&|]*\.py)\b/,
    /\bnpm(?:\.cmd)?\s+(?:test|run\s+test)\b/,
    /\bpnpm\s+(?:test|run\s+test)\b/,
    /\byarn\s+test\b/,
    /\bcargo\s+test\b/,
    /\bgo\s+test\b/,
    /\bdotnet\s+test\b/,
    /\b(mvn|mvnw|gradle|gradlew)\b.*\btest\b/,
    /\b(tox|nox)\b/,
    /\bmake\s+(?:test|check)\b/,
  ].some(pattern => pattern.test(command))) {
    if (hasMaskedValidationOutput(rawCommand)) {
      return { kind: 'masked_validation', trusted: false };
    }
    return { kind: 'test', trusted: true };
  }
  if ([
    /\bpython(?:\.exe)?\s+-m\s+compileall\b/,
    /\bpython(?:\.exe)?\s+-m\s+py_compile\b/,
    /\bnpm(?:\.cmd)?\s+run\s+(?:lint|build|typecheck)\b/,
    /\bpnpm\s+run\s+(?:lint|build|typecheck)\b/,
    /\byarn\s+(?:lint|build|typecheck)\b/,
    /\bmake\s+lint\b/,
    /\b(tsc|eslint)\b/,
  ].some(pattern => pattern.test(command))) {
    if (hasMaskedValidationOutput(rawCommand)) {
      return { kind: 'masked_validation', trusted: false };
    }
    return { kind: 'static_check', trusted: true };
  }
  if (
    /\bpython(?:\.exe)?\s+-c\b/.test(command)
    || /\bpython(?:\.exe)?\s+(?:"[^"]+\.py"|'[^']+\.py'|[^\s;&|]+\.py)\b/.test(command)
  ) {
    return { kind: 'probe', trusted: false };
  }
  return { kind: 'inspection', trusted: false };
}

export function assessValidationCall(call, options = {}) {
  const command = String(call?.input?.command || call?.input?.shell_command || '');
  const classification = classifyValidationCommand(call?.input, options);
  const output = String(call?.resultPreview || call?.content || '');
  const semanticFailure = hasExplicitFailureOutput(output);
  const provenance = assessWorkspaceProvenance(output, options.workspace);
  const executed = call?.status !== 'blocked' && ![
    'REFLECTION_REQUIRED',
    'VALIDATION_COMMAND_REQUIRED',
    'TOOL_NOT_AVAILABLE',
    'EDIT_REQUIRED',
    'AUXILIARY_FILE_NOT_ALLOWED',
    'SWEBENCH_ENV_MUTATION_NOT_ALLOWED',
    'DJANGO_REPOSITORY_RUNNER_REQUIRED',
    'VALIDATION_OUTPUT_MASKING_NOT_ALLOWED',
  ].includes(String(call?.errorCode || ''));
  return {
    command,
    kind: classification.kind,
    trusted: classification.trusted,
    executed,
    passed: classification.trusted
      && executed
      && call?.ok === true
      && !semanticFailure
      && provenance.ok,
    tool_ok: call?.ok === true,
    semantic_failure: semanticFailure,
    workspace_provenance_ok: provenance.ok,
    observed_workspaces: provenance.observed,
    status: call?.status || (call?.ok === true ? 'success' : 'failure'),
    error_code: call?.errorCode || null,
    result_preview: output.slice(0, 1_500),
  };
}

export function findValidationEvidenceViolations(passEvidence = [], options = {}) {
  const events = collectPostPatchEvents(passEvidence, options);
  const latestGeneration = events.reduce((max, event) => Math.max(max, event.generation), 0);
  const latest = events.filter(event => event.generation === latestGeneration);
  const validations = latest.filter(event => event.type === 'validation');
  const lastPassingValidation = latest.reduce(
    (last, event, index) => event.type === 'validation' && event.assessment.passed ? index : last,
    -1,
  );
  const lastFatalFailure = latest.reduce(
    (last, event, index) => event.type === 'fatal_failure' ? index : last,
    -1,
  );
  const lastCrossWorkspaceFailure = latest.reduce(
    (last, event, index) =>
      event.type === 'validation' && event.assessment.workspace_provenance_ok === false
        ? index
        : last,
    -1,
  );
  const violations = [];
  if (
    options.requirePassingValidation
    && !validations.some(event =>
      event.assessment.passed && event.assessment.kind === 'test'
    )
  ) {
    violations.push('no_passing_post_patch_test');
  }
  if (validations.length > 0 && !validations.some(event => event.assessment.passed)) {
    violations.push('all_post_patch_validations_failed');
  }
  if (lastFatalFailure >= 0 && lastPassingValidation < lastFatalFailure) {
    violations.push('explicit_post_patch_import_or_collection_failure');
  }
  if (lastCrossWorkspaceFailure >= 0 && lastPassingValidation < lastCrossWorkspaceFailure) {
    violations.push('cross_workspace_validation_import');
  }
  if (latest.some(event => event.type === 'masked_validation')) {
    violations.push('masked_validation_command');
  }
  const lastWrongTestRunner = latest.reduce(
    (last, event, index) => event.type === 'wrong_test_runner' ? index : last,
    -1,
  );
  if (lastWrongTestRunner >= 0 && lastPassingValidation < lastWrongTestRunner) {
    violations.push('django_repository_runner_required');
  }
  if (latest.some(event => event.type === 'environment_mutation')) {
    violations.push('swebench_environment_mutation');
  }
  return violations;
}

function collectPostPatchValidation(passEvidence, options = {}) {
  return collectPostPatchEvents(passEvidence, options)
    .filter(event => event.type === 'validation')
    .map(event => ({
      pass: event.pass,
      ...event.assessment,
    }));
}

function collectPostPatchSupportingProbes(passEvidence, options = {}) {
  return collectPostPatchEvents(passEvidence, options)
    .filter(event => event.type === 'supporting_probe')
    .map(event => ({
      pass: event.pass,
      ...event.assessment,
    }));
}

function collectPostPatchEvents(passEvidence, options = {}) {
  let generation = 0;
  let patchActive = false;
  const events = [];
  for (const pass of passEvidence) {
    if (['review', 'correction', 'review-final'].includes(pass.name)) {
      patchActive = true;
    }
    for (const call of pass.toolCalls || []) {
      if (
        (call.name === 'edit_file' || call.name === 'write_file')
        && call.ok === true
      ) {
        generation += 1;
        patchActive = true;
        continue;
      }
      if (call.name !== 'execute_shell' || !patchActive) continue;
      const assessment = assessValidationCall(call, options);
      if (assessment.trusted && assessment.executed) {
        events.push({ type: 'validation', pass: pass.name, generation, assessment });
      }
      if (assessment.executed && assessment.kind === 'masked_validation') {
        events.push({ type: 'masked_validation', pass: pass.name, generation, assessment });
      }
      if (assessment.executed && assessment.kind === 'agent_test') {
        events.push({ type: 'supporting_probe', pass: pass.name, generation, assessment });
      }
      if (assessment.executed && assessment.kind === 'wrong_test_runner') {
        events.push({ type: 'wrong_test_runner', pass: pass.name, generation, assessment });
      }
      if (assessment.executed && assessment.kind === 'environment_mutation') {
        events.push({ type: 'environment_mutation', pass: pass.name, generation, assessment });
      }
      if (assessment.executed && hasFatalImportOrCollectionFailure(assessment.result_preview)) {
        events.push({ type: 'fatal_failure', pass: pass.name, generation, assessment });
      }
    }
  }
  return events;
}

function patchTouchesMigration(patch) {
  return splitPatch(patch).some(section =>
    /(^|\/)migrations?(\/|$)/i.test(String(section.path || '').replace(/\\/g, '/'))
  );
}

function describesExistingMigrationConflict(problem) {
  return /\b(?:integrityerror|duplicate key|unique constraint|already exists|existing (?:target|permission|row))\b/i
    .test(String(problem || ''));
}

function hasSuccessfulMigrationConflictTest(passEvidence, options = {}) {
  return passEvidence.some(pass =>
    (pass.toolCalls || []).some(call => {
      if (call.name !== 'execute_shell') return false;
      const assessment = assessValidationCall(call, options);
      if (assessment.kind !== 'test' || !assessment.passed) return false;
      const evidence = `${assessment.command}\n${assessment.result_preview}`;
      return /(?:existing[_ -]?(?:target[_ -]?permission|target|permission|row)|duplicate|conflict|unique)/i
        .test(evidence);
    })
  );
}

function silentlySkipsMigrationConflict(patch) {
  const addedCode = splitPatch(patch)
    .flatMap(section => section.content.split(/\r?\n/))
    .filter(line => line.startsWith('+') && !line.startsWith('+++'))
    .map(line => line.slice(1))
    .filter(line => !line.trimStart().startsWith('#'))
    .join('\n');
  const skipsConflict = /\.(?:exclude|exists)\s*\(/.test(addedCode)
    || /\bexcept\s+(?:[\w.]*IntegrityError|[\w.]*DatabaseError)[\s\S]{0,240}\bcontinue\b/
      .test(addedCode);
  const emitsOperatorWarning = /\b(?:print|warnings\.warn|logger\.warning)\s*\(/.test(addedCode);
  return skipsConflict && !emitsOperatorWarning;
}

function hasMaskedValidationOutput(command) {
  const withoutCombinedStderr = stripQuotedShellText(String(command || '').replace(/2\s*>\s*&1/g, ''));
  return /(^|[^|])\|([^|]|$)/.test(withoutCombinedStderr)
    || /(^|[^>])>(?!>)/.test(withoutCombinedStderr)
    || />>/.test(withoutCombinedStderr)
    || /(^|[^<])<(?!<)/.test(withoutCombinedStderr);
}

function stripQuotedShellText(command) {
  return String(command || '').replace(/"([^"\\]|\\.)*"|'([^'\\]|\\.)*'/g, '""');
}

function hasSwebenchEnvironmentMutation(command) {
  return /\b(?:python(?:\.exe)?\s+-m\s+pip|pip(?:3|\.exe)?)\s+install\b[\s\S]*?(?:^|\s)-e(?:\s|=|$)/i
    .test(String(command || ''));
}

function extractDirectPythonScript(command) {
  const match = String(command || '').match(
    /\bpython(?:\.exe)?\s+(?:"([^"]+\.py)"|'([^']+\.py)'|([^\s;&|]+\.py))\b/i,
  );
  return match?.[1] || match?.[2] || match?.[3] || '';
}

function looksLikeTestScript(file) {
  return /(^|[\\/])tests?([\\/]|$)|(?:^|[\\/])test[^\\/]*\.py$|(?:test|spec)[^\\/]*\.py$/i
    .test(String(file || ''));
}

function isTrackedRepositoryFile(file, workspace) {
  if (!workspace) return null;
  const root = path.resolve(workspace);
  const resolved = path.resolve(root, file);
  const relative = path.relative(root, resolved);
  if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) return false;
  const result = spawnSync('git', ['ls-files', '--error-unmatch', '--', relative], {
    cwd: root,
    encoding: 'utf-8',
    windowsHide: true,
  });
  return result.status === 0;
}

function isDjangoSourceWorkspace(workspace) {
  if (!workspace) return false;
  const root = path.resolve(workspace);
  return existsSync(path.join(root, 'django'))
    && existsSync(path.join(root, 'tests', 'runtests.py'));
}

function isGenericPytestCommand(command) {
  return /\bpytest\b/.test(String(command || ''))
    && !/\bruntests\.py\b/.test(String(command || ''));
}

function assessWorkspaceProvenance(output, workspace) {
  if (!workspace) return { ok: true, observed: [] };
  const expected = workspaceIdentity(workspace);
  const normalized = String(output || '').replace(/\//g, '\\');
  const observed = new Set();
  for (const match of normalized.matchAll(
    /(?:[A-Za-z]:)?[^"'`\r\n]*?data\\swebench\\workspaces\\([^\\\s"'`]+)(?:\\|$)/gi,
  )) {
    if (match[1]) observed.add(match[1].toLowerCase());
  }
  const values = [...observed];
  return {
    ok: values.every(value => value === expected),
    observed: values,
  };
}

function workspaceIdentity(workspace) {
  return path.basename(path.resolve(workspace)).toLowerCase();
}

function hasExplicitFailureOutput(output) {
  const value = String(output || '');
  return [
    /\btraceback \(most recent call last\)/i,
    /\b(?:module)?notfounderror\s*:/i,
    /\bimporterror\s*:/i,
    /\bsyntaxerror\s*:/i,
    /\bassertionerror\b/i,
    /\berrors? during collection\b/i,
    /(?:^|\s)FAIL(?:\s|:|$)/i,
    /\btest\s+\d+\s+FAIL\b/i,
    /\b[1-9]\d*\s+failed\b/i,
    /\bstatus\s*=\s*fail\b/i,
  ].some(pattern => pattern.test(value));
}

function hasFatalImportOrCollectionFailure(output) {
  const value = String(output || '');
  return [
    /\btraceback \(most recent call last\)[\s\S]*(?:importerror|syntaxerror)\s*:/i,
    /\bimporterror\s*:/i,
    /\bsyntaxerror\s*:/i,
    /\berrors? during collection\b/i,
  ].some(pattern => pattern.test(value));
}
