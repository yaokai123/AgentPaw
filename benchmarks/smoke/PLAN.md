# Replay Smoke PLAN

Status: Active
Last updated: 2026-06-03
Owner: Evaluation maintainers / BenchCat

## Current Status

Replay Smoke is the first runnable replay/verifier/scorecard baseline. It is intentionally deterministic and does not call a model. The goal is to stabilize artifact contracts before the project adds full AgentSession replay.

```mermaid
flowchart LR
    subgraph Done["Done"]
        Spec["SPEC/PLAN"]
        Cases["3 smoke cases"]
        Runner["replay-smoke runner"]
        AgentSession["AgentSession smoke lane"]
        Verifiers["built-in verifiers"]
        Scorecard["scorecard output"]
    end

    subgraph Next["Next"]
        AgentSession["AgentSession replay adapter"]
        SharedVerifier["shared verifier registry"]
        Gate["release/nightly gate integration"]
    end

    Spec --> Cases
    Cases --> Runner
    Runner --> Verifiers
    AgentSession --> Verifiers
    Verifiers --> Scorecard
    Scorecard --> AgentSession
    AgentSession --> SharedVerifier
    SharedVerifier --> Gate
```

## Milestones

1. Minimal deterministic case spec: completed.
2. Replay smoke runner: completed.
3. Verifier smoke baseline: completed.
4. Scorecard artifact baseline: completed.
5. AgentSession replay adapter: completed for scripted-provider smoke.
6. Shared verifier registry: not started.
7. CI/nightly replay gate: not started.

## Next Steps

- Convert selected trace-derived cases into the same `case.json` shape.
- Extend the AgentSession replay lane to support fixture setup, role activation, tool mocks, and artifact capture.
- Split built-in verifier functions into a reusable verifier registry.
- Add a nightly gate after AgentSession replay is stable.

## Acceptance Criteria

- `npm run replay:smoke` runs without model credentials.
- `npm run replay:agent-session` runs without model credentials and captures real AgentSession session JSONL.
- The runner writes manifest, JSONL traces, report, and scorecard.
- A malformed trace, missing artifact evidence, missing error status, or obvious secret leak fails the run.
- Docs gate checks this module's SPEC/PLAN and the package script.

## Verification Log

- 2026-06-03: Added replay smoke cases, runner, package script, test coverage, and docs gate wiring.
- 2026-06-03: Added scripted-provider AgentSession replay lane, package script, release gate wiring, and test coverage.

## Risks / Open Questions

- This is not yet a real AgentSession replay benchmark.
- Deterministic cases prove artifact contracts, not model quality.
- Release gate should avoid making smoke replay a hard full-suite proxy until AgentSession cases exist.
