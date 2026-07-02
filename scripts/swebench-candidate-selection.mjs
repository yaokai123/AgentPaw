export function rankSwebenchCandidates(candidates) {
  return [...candidates].sort((left, right) => {
    const leftAnalysis = left.analysis;
    const rightAnalysis = right.analysis;
    const comparisons = [
      Number(rightAnalysis.submission_gate.status === 'pass')
        - Number(leftAnalysis.submission_gate.status === 'pass'),
      Number(rightAnalysis.validation.passed) - Number(leftAnalysis.validation.passed),
      leftAnalysis.submission_gate.blocking_reasons.length
        - rightAnalysis.submission_gate.blocking_reasons.length,
      leftAnalysis.exported_patch_bytes - rightAnalysis.exported_patch_bytes,
      left.index - right.index,
    ];
    return comparisons.find(value => value !== 0) || 0;
  });
}

export function selectSwebenchCandidate(candidates) {
  const ranked = rankSwebenchCandidates(candidates);
  const selected = ranked[0];
  return {
    selected,
    reason: selected
      ? [
        `submission_gate=${selected.analysis.submission_gate.status}`,
        `validation_passed=${selected.analysis.validation.passed}`,
        `blocking_reasons=${selected.analysis.submission_gate.blocking_reasons.length}`,
        `patch_bytes=${selected.analysis.exported_patch_bytes}`,
      ].join(' ')
      : 'no_candidates',
    ranking: ranked.map(candidate => ({
      candidate: candidate.index,
      submission_gate: candidate.analysis.submission_gate.status,
      validation_passed: candidate.analysis.validation.passed,
      blocking_reasons: candidate.analysis.submission_gate.blocking_reasons,
      patch_bytes: candidate.analysis.exported_patch_bytes,
    })),
  };
}
