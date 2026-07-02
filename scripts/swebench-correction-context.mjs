import fs from 'node:fs/promises';
import path from 'node:path';

const SOURCE_EXTENSION = /\.(?:py|js|jsx|ts|tsx|mjs|cjs|java|go|rs|rb|php|c|cc|cpp|h|hpp)$/i;
const TEST_PATH = /(^|\/)(?:tests?|testing|__tests__)(\/|$)|(?:^|\/)test_[^/]+\.py$|\.(?:test|spec)\.[cm]?[jt]sx?$/i;

export function extractCorrectionSourcePaths(text) {
  const paths = new Set();
  const normalized = String(text || '').replace(/\\/g, '/');
  for (const match of normalized.matchAll(
    /(?:^|[\s`"'(:])((?:[A-Za-z0-9_.-]+\/)+[A-Za-z0-9_.-]+\.[A-Za-z0-9]+)(?=$|[\s`"'),:;\]])/gm,
  )) {
    const candidate = String(match[1] || '')
      .replace(/^\.\/+/, '')
      .replace(/^[ab]\//, '');
    if (SOURCE_EXTENSION.test(candidate) && !TEST_PATH.test(candidate)) {
      paths.add(candidate);
    }
  }
  return [...paths];
}

export function correctionPlanNeedsReplanning(plan, currentDiff, guidance) {
  const changedFiles = new Set(
    [...String(currentDiff || '').matchAll(/^diff --git a\/(.+?) b\/(.+)$/gm)]
      .map(match => String(match[2] || match[1] || '').replace(/\\/g, '/')),
  );
  const plannedFiles = extractCorrectionSourcePaths(plan);
  if (
    String(guidance || '').includes('downstream_only_shared_contract')
    && !plannedFiles.some(file => !changedFiles.has(file))
  ) {
    return true;
  }
  if (
    String(guidance || '').includes('migration_conflict_silently_skipped')
    && /(?:exclude|skip|filter)/i.test(String(plan || ''))
    && !/(?:print\s*\(|warnings\.warn|logger\.warning|(?:emit|print|log)\b[^\n]{0,80}\bwarning)/i
      .test(String(plan || ''))
  ) {
    return true;
  }
  return false;
}

export async function collectCorrectionSourceContext(
  workspace,
  { diff = '', plan = '', guidance = '', maxFiles = 6, maxChars = 30_000 } = {},
) {
  const root = path.resolve(workspace);
  const changedPaths = [...String(diff).matchAll(/^diff --git a\/(.+?) b\/(.+)$/gm)]
    .map(match => String(match[2] || match[1] || '').replace(/\\/g, '/'))
    .filter(file => file && !TEST_PATH.test(file));
  const plannedPaths = extractCorrectionSourcePaths(`${plan}\n${guidance}`);
  const targetPaths = [...new Set([...plannedPaths, ...changedPaths])].slice(0, maxFiles);
  const missingTargetPaths = [];
  const excerpts = [];

  for (const relative of targetPaths) {
    const absolute = path.resolve(root, relative);
    const relation = path.relative(root, absolute);
    if (!relation || relation.startsWith('..') || path.isAbsolute(relation)) {
      missingTargetPaths.push(relative);
      continue;
    }
    try {
      const content = await fs.readFile(absolute, 'utf-8');
      excerpts.push(`--- ${relative} ---\n${content.slice(0, 14_000)}`);
    } catch {
      if (plannedPaths.includes(relative)) missingTargetPaths.push(relative);
    }
  }

  return {
    context: excerpts.join('\n\n').slice(0, maxChars),
    target_paths: targetPaths,
    planned_paths: plannedPaths,
    changed_paths: [...new Set(changedPaths)],
    missing_target_paths: [...new Set(missingTargetPaths)],
  };
}
