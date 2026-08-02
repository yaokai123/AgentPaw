# ReviewerCat PLAN

状态：Active
最后更新：2026-06-02
Owner：Review and evaluation maintainers

## Current Status

ReviewerCat has a detailed role SPEC and runtime tools for Codex job management, module tests and XiaoBa CLI E2E preparation. It remains the evidence judge for closed/reopened/blocked decisions. This PLAN records current execution status and keeps the role compliant with durable role docs.

```mermaid
flowchart LR
    subgraph Done["Done"]
        Spec["SPEC.md"]
        Prompt["prompt"]
        Tools["reviewer tools"]
        Codex["codex_job_* tools"]
        Docs["PLAN.md"]
    end

    subgraph Partial["Partial"]
        EvalProfile["eval profile design"]
        ModuleTests["module test adapter"]
        E2E["XiaoBa CLI E2E support"]
        Scorecard["scorecard concepts"]
    end

    subgraph Next["Next"]
        Runner["ReviewTaskRunner"]
        EvidenceStore["review evidence store"]
        BenchHandoff["BenchCat scorecard input"]
    end

    Spec --> EvalProfile
    Tools --> ModuleTests
    Codex --> E2E
    EvalProfile --> Runner
    ModuleTests --> EvidenceStore
    E2E --> EvidenceStore
    EvidenceStore --> BenchHandoff
```

## Milestones

1. Role SPEC baseline：completed.
2. Role PLAN baseline：completed.
3. Reviewer tool registration：completed.
4. Module test adapter：partial.
5. XiaoBa CLI E2E support：partial.
6. ReviewTaskRunner：not started.
7. Scorecard integration with BenchCat：not started.

## Next Steps

- Implement or consolidate ReviewTaskRunner state under `data/reviewer-runs/**`.
- Consume BenchCat contract/replay/scorecard reports as decision evidence.
- Add all-roles release gate that includes ReviewerCat itself.

## Acceptance Criteria

- ReviewerCat does not mark closed without evidence level and missing evidence assessment.
- ReviewerCat distinguishes unit/integration/smoke/E2E evidence.
- ReviewerCat owns the final decision, while BenchCat owns reusable gate engineering.

## Verification Log

- 2026-06-02：Added role-level PLAN after `ops:health` exposed missing durable role docs.

- 2026-06-02: Hardened ReviewerCat XiaoBa CLI E2E tmux adapter for Windows fake-tmux execution by wrapping `.js` tmux binaries through the current Node executable. Verification: `npm test` passed 202/202; `npm run build` passed.
- 2026-06-05: `reviewer_eval_prepare` and `reviewer_module_test` now return structured artifact manifests and explicit tool status for review-plan and module-test evidence. Verification: `npm.cmd run build` passed, targeted reviewer/evidence tests passed 70/70, full `npm.cmd test` passed 218/218, `npm.cmd run docs:gate` passed 111 checks, and `npm.cmd run release:gate -- --quick` passed with report `data/release-gates/2026-06-05T04-03-49-118Z.json`.

## Risks / Open Questions

- ReviewerCat SPEC is extensive, but ReviewTaskRunner implementation remains partial/not started.
- Live E2E paths can be blocked by missing dependencies, credentials or external services.
