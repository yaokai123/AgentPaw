import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const SWEBENCH_RUNTIME_INPUTS = [
  'package-lock.json',
  'scripts/swebench-agent-case.ts',
  'scripts/swebench-candidate.mjs',
  'scripts/swebench-derived-validation.mjs',
  'scripts/swebench-pilot.mjs',
  'scripts/swebench-repo-context.mjs',
  'src/core/conversation-runner.ts',
  'skills/swebench-corrector/SKILL.md',
  'skills/swebench-recovery/SKILL.md',
  'skills/swebench-reviewer/SKILL.md',
  'skills/swebench-solver/SKILL.md',
];

export function captureSwebenchRunFingerprint(root, inputs = SWEBENCH_RUNTIME_INPUTS) {
  const files = inputs.map(relativePath => {
    const absolutePath = path.join(root, relativePath);
    const content = fs.readFileSync(absolutePath);
    return {
      path: relativePath.replace(/\\/g, '/'),
      sha256: createHash('sha256').update(content).digest('hex'),
      bytes: content.length,
    };
  });
  const fingerprint = createHash('sha256')
    .update(files.map(file => `${file.path}:${file.sha256}`).join('\n'))
    .digest('hex');
  return { fingerprint, files };
}

export function assertSwebenchRunFingerprint(root, expected, inputs = SWEBENCH_RUNTIME_INPUTS) {
  const current = captureSwebenchRunFingerprint(root, inputs);
  if (current.fingerprint !== expected.fingerprint) {
    const previous = new Map(expected.files.map(file => [file.path, file.sha256]));
    const changed = current.files
      .filter(file => previous.get(file.path) !== file.sha256)
      .map(file => file.path);
    const error = new Error(
      `swebench_runtime_changed_during_run: ${changed.join(', ') || 'fingerprint mismatch'}`,
    );
    error.code = 'SWEBENCH_RUNTIME_CHANGED';
    error.changedFiles = changed;
    throw error;
  }
  return current;
}
