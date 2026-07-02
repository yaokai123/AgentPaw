export function normalizePassResult(result, passName) {
  const response = String(result?.text || '');
  const isReview = passName === 'review' || passName === 'review-final';
  const reviewDecision = isReview
    ? response.match(/\bREVIEW_DECISION:\s*(ACCEPT|REVISE)\b/i)?.[1]?.toUpperCase() || null
    : null;

  return {
    response,
    finalResponseVisible: result?.visibleToUser === true,
    completed: !isReview || reviewDecision !== null,
    reviewDecision,
  };
}
