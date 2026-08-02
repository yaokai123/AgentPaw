# Task Decision Retrieval Evaluation PLAN

Status: Active
Last updated: 2026-07-18
Owner: BenchCat / State and Evidence maintainers

## Current Status

The first deterministic P3 pre-gate suite is implemented. It tests confirmed-handoff ranking, unrelated-query rejection, and arbitrary-metadata non-disclosure. It is a controlled fixture baseline, not evidence that production retrieval improves outcomes.

## Milestones

1. Deterministic cases, verifier, scorecard output: completed.
2. Operator observation runbook: completed.
3. Reviewed cases sourced from confirmed P3 observations: pending.
4. Identity, retention, and replay comparison verifiers: pending.
5. Manual P3 review decision: pending.

## Next Steps

- Add only reviewed, redacted cases after real P3 observations exist.
- Compare the current lookup against a documented baseline before proposing AgentSession integration.
- Add tenant/workspace isolation and retention verifiers when the lookup gains non-local storage.

## Acceptance Criteria

- The suite has no model credential or network dependency.
- A failure produces a non-zero exit code and a scorecard with case-level reasons.
- Passing the suite alone does not enable task memory.
