# Skill Benchmarks PLAN

Status: Active
Last updated: 2026-06-20
Owner: Skill Factory maintainers

## Current Status

The first Skill Eval lane is implemented. It discovers skills through `SkillRegistry`, loads deterministic cases from `benchmarks/skills/cases`, writes scorecards and Markdown reports under `data/skill-evals`, and records evaluation metric events.

```mermaid
flowchart LR
    subgraph Done["Done"]
        Cases["case schema"]
        Runner["skill:eval"]
        Scorecard["scorecard.json + report.md"]
        Metrics["eval metric event"]
    end

    subgraph Next["Next"]
        Replay["provider-backed replay cases"]
        Budgets["cost/token budget cases"]
        Baseline["score regression baseline"]
    end

    Cases --> Runner
    Runner --> Scorecard
    Scorecard --> Metrics
    Metrics --> Replay
    Replay --> Budgets
    Budgets --> Baseline
```

## Milestones

1. P1 deterministic Skill Eval baseline: completed. Add `benchmarks/skills`, three case types, `skill:eval`, scorecards, reports, and metric events.
2. Runtime replay cases: planned. Add provider/tool replay checks for high-risk production skills.
3. Budget regression: planned. Compare token, turn, and latency budgets against baselines.
4. Baseline refresh: planned. Add explicit baseline update command after human approval.

## Acceptance Criteria

- `npm.cmd run skill:eval -- --skill remember --required` produces a passing scorecard.
- `npm.cmd run skill:eval:all -- --required` evaluates all skills that have benchmark cases.
- Scorecards include per-case findings and artifact paths.
- Evaluation events are visible through `skill:metrics`.

## Verification Log

- 2026-06-20: Added Skill Eval framework and minimal remember cases. Verification pending in this implementation turn.
