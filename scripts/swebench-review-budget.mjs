export function selectReviewTurnBudget(diff, options = {}) {
  const text = String(diff || '');
  const changedFiles = new Set(
    [...text.matchAll(/^diff --git a\/(.+?) b\/(.+)$/gm)].map(match => match[2]),
  ).size;
  const changedLines = text
    .split(/\r?\n/)
    .filter(line =>
      (line.startsWith('+') && !line.startsWith('+++'))
      || (line.startsWith('-') && !line.startsWith('---')),
    )
    .length;
  const hasRegressionFeedback = Boolean(String(options.regressionFeedback || '').trim());
  const highRiskPatch = (
    /(?:^|\/)migrations?\//im.test(text)
    || /^\+.*\.(?:delete|unlink|remove)\s*\(/im.test(text)
    || /^\+.*\b(?:drop\s+table|truncate\s+table|delete\s+from)\b/im.test(text)
    || /^\+.*\b(?:permission|content_type|schema_editor)\b/im.test(text)
  );

  if (!highRiskPatch && (
    !hasRegressionFeedback
    && changedFiles <= 1
    && changedLines <= 40
    && text.length <= 6_000
  )) {
    return 6;
  }
  if (!highRiskPatch && (
    !hasRegressionFeedback
    && changedFiles <= 3
    && changedLines <= 120
    && text.length <= 18_000
  )) {
    return 8;
  }
  return 12;
}
