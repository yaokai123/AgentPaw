# BenchCat PLAN

状态：Active
最后更新：2026-06-02
Owner：Evaluation maintainers

## Current Status

BenchCat 已作为第一阶段评测工程角色加入。当前基线包含 prompt、contract-gate skill、SPEC/PLAN，以及 `scripts/contract-smoke.mjs` 作为第一条无外部依赖的 contract smoke gate。`scripts/replay-smoke.mjs` now adds the first deterministic replay/verifier/scorecard artifact loop, and `scripts/replay-agent-session.ts` adds the first scripted-provider AgentSession replay lane.

```mermaid
flowchart LR
    subgraph Done["Done"]
        Role["role.json"]
        Prompt["bench prompt"]
        Skill["contract-gate skill"]
        Smoke["contract-smoke script"]
        Docs["SPEC/PLAN"]
    end

    subgraph Partial["Partial"]
        Jsonl["JSONL schema smoke"]
        ToolStatus["tool status check"]
        Artifact["artifact manifest check"]
        Privacy["privacy smoke"]
    end

    subgraph Next["Next"]
        ReplayCase["minimal replay cases"]
        Runner["replay-smoke runner"]
        Verifier["smoke verifiers"]
        Scorecard["scorecard"]
    end

    Role --> Prompt
    Prompt --> Skill
    Skill --> Smoke
    Smoke --> Jsonl
    Jsonl --> ToolStatus
    ToolStatus --> Artifact
    Artifact --> Privacy
    Privacy --> ReplayCase
    ReplayCase --> Runner
    Runner --> Verifier
    Verifier --> Scorecard
```

## Milestones

1. BenchCat role baseline：completed.
2. Contract smoke gate baseline：completed.
3. Contract smoke test coverage：completed.
4. Minimal replay case spec: completed for deterministic smoke.
5. AgentSession replay runner: completed for scripted-provider smoke; fixture/tool/role replay not started.
6. Verifier runner: completed for smoke, reusable registry not started.
7. Scorecard and CI gate: scorecard completed for smoke, CI/nightly replay gate not started.

## Next Steps

- Wire `npm run contract:smoke` into CI after historical logs are fixture-clean.
- Add `benchmarks/contracts/` fixtures for schema/privacy/artifact checks.
- Convert smoke verifier functions into a reusable verifier registry.
- Extend the AgentSession replay adapter with fixture setup, role activation, mock tools, and artifact capture.
- Make scorecard output consumable by ReviewerCat beyond the smoke path.

## Acceptance Criteria

- Contract smoke can run without model credentials.
- Contract smoke fails on malformed JSONL, missing tool status, missing artifact manifest, and obvious credential leaks.
- Replay smoke can run without model credentials and writes manifest, trace JSONL, report, and scorecard artifacts.
- AgentSession replay smoke can run without model credentials and captures real session JSONL through `AgentSession.handleMessage()`.
- BenchCat does not call trace catalog a complete benchmark until replay, verifier, and scorecard exist.

## Verification Log

- 2026-06-02：Added BenchCat role resources and docs; added `scripts/contract-smoke.mjs`, `npm run contract:smoke`, CI contract smoke step, and contract smoke test coverage.
- 2026-06-03: Added deterministic replay smoke cases, `scripts/replay-smoke.mjs`, `npm run replay:smoke`, scorecard/report artifacts, docs gate coverage, and test coverage.
- 2026-06-03: Added scripted-provider AgentSession replay smoke, `npm run replay:agent-session`, release gate wiring, and test coverage.

## Risks / Open Questions

- Historical logs may fail new contract checks because some status/evidence fields were inferred late.
- CI integration should start with curated fixtures or current clean logs before scanning all historical traces.
