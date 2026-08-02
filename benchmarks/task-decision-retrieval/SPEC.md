# Task Decision Retrieval Evaluation SPEC

Status: Active
Last updated: 2026-07-18
Scope: deterministic evaluation of the observation-only Issue Tracker decision-candidate lookup.

## Current Architecture

```mermaid
flowchart LR
    Cases["fixed JSON fixtures"] --> Runner["task-decision-retrieval-eval"]
    Runner --> Lookup["candidate lookup"]
    Lookup --> Verifiers["match and privacy assertions"]
    Verifiers --> Scorecard["JSON scorecard and Markdown report"]
```

The suite exercises local Issue Tracker facts only. It does not use a model, call external services, retrieve raw evidence, or inject AgentSession context.

## Target Architecture

```mermaid
flowchart LR
    Observations["confirmed P3 observations"] --> Cases["reviewed redacted cases"]
    Cases --> Replay["deterministic retrieval replay"]
    Replay --> Verifiers["relevance privacy identity verifiers"]
    Verifiers --> Scorecard["baseline comparison"]
    Scorecard --> Gate["manual P3 decision gate"]
```

The target is a reviewed baseline for the P3 decision, not automatic activation. A future identity-scoped retrieval implementation must add cross-tenant and retention verifiers before any AgentSession use.

## Case Contract

Each case provides a query, a redacted Issue Tracker snapshot, and expected candidate references or zero-match behavior. `forbiddenOutput` proves arbitrary activity metadata is not exposed.

## Acceptance Criteria

- `npm.cmd run eval:task-decisions` produces `scorecard.json` and `report.md`.
- Every fixture confirms `mode: observation_only`.
- Expected references are found deterministically.
- Arbitrary raw metadata is absent from candidate output.
