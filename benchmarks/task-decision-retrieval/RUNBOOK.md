# P3 Task Decision Retrieval Observation Runbook

Use this runbook to gather production-like evidence for the P3 task-decision-memory decision. It does not authorize automatic memory injection.

## Preconditions

- Dashboard health and the Issue Tracker APIs are reachable.
- A real task has an Issue ID and a specific target path or deliverable.
- The assigned reviewer can inspect the existing evidence reference through the authorized `inspect_evidence` flow.

## Per-task procedure

1. Create or select the real Issue in Dashboard > Issue Tracker.
2. Run the task through the normal Room/role workflow; do not create a synthetic failure.
3. During handoff, the reviewer attempts to locate the predecessor decision using the Issue activity, evidence reference, and observation-only candidate lookup.
4. Record a P3 observation only when a reviewer confirms one of these facts:
   - `handoff_missing_context`: a required verified decision was unavailable to the next owner;
   - `retrieval_miss`: the documented retrieval path did not locate an existing relevant decision;
   - `duplicate_diagnosis`: a decision gap caused material repeated diagnosis;
   - `issue_reopened`: the issue was reopened because a prior decision/evidence was unavailable or wrong.
5. Attach the redacted evidence reference and a concise impact statement. Do not paste raw tool output, credentials, or local private paths.

## Daily evidence check

Run:

```powershell
npm.cmd run eval:task-decisions
```

Then inspect `GET /api/tool-quality/p3-gate`. The current gate requires at least 100 findings, 20 distinct task/session identities, 14 observation days, 5 confirmed handoff/retrieval misses, and 3 duplicate/reopen cases. Numeric completion still requires a retrieval baseline and privacy/retention review.

## Exit rule

Do not enable AgentSession injection, automatic routing, or policy mutation from candidate lookup until the P3 gate reaches manual review and the privacy, retention, identity-scope, and replay-verifier design has been approved.
