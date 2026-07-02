const REVIEW_ONLY_BLOCKERS = new Set([
  'review_not_completed',
  'review_rejected_candidate',
]);

export function shouldRollbackCorrection(before, after, finalDecision) {
  const beforeBlockers = candidateBlockers(before);
  const afterBlockers = candidateBlockers(after);
  const introducedBlockers = afterBlockers.filter(item => !beforeBlockers.includes(item));
  const lostPassingValidation = before?.validation?.passed === true
    && after?.validation?.passed !== true;
  const lostSourcePatch = Number(before?.exported_patch_bytes || 0) > 0
    && Number(after?.exported_patch_bytes || 0) === 0;
  const rejectedWithRegression = finalDecision === 'REVISE'
    && introducedBlockers.length > 0;

  return {
    rollback: lostPassingValidation || lostSourcePatch || rejectedWithRegression,
    reasons: [
      ...(lostPassingValidation ? ['lost_passing_validation'] : []),
      ...(lostSourcePatch ? ['lost_source_patch'] : []),
      ...(rejectedWithRegression
        ? introducedBlockers.map(item => `introduced_blocker:${item}`)
        : []),
    ],
  };
}

function candidateBlockers(analysis) {
  return [...new Set(
    (analysis?.submission_gate?.blocking_reasons || [])
      .filter(item => !REVIEW_ONLY_BLOCKERS.has(item)),
  )];
}
