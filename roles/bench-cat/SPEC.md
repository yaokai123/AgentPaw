# BenchCat SPEC

状态：Active
最后更新：2026-06-02
适用范围：`roles/bench-cat` 评测工程角色、contract gate、replay/verifier/scorecard 规划，以及未来可能接入的 evaluation runtime 扩展。

## Problem

XiaoBa 已经有日志、roles、skills 和 benchmark 规范，但还需要一个专门角色把这些资产推进为可执行 gate。BenchCat 解决的问题是：把“应该验证什么”转成“本地和 CI 能跑、能失败、能给证据”的评测工程。

## Scope

In scope:

- contract smoke gate。
- replay case spec。
- verifier runner 设计。
- scorecard 和 baseline diff。
- CI/release gate 建议。

Out of scope:

- 最终 closed/reopened 裁决，属于 ReviewerCat。
- 业务功能实现，属于 EngineerCat。
- 安全风险定级，属于 SecurityCat。

## Current Architecture

```mermaid
flowchart LR
    subgraph Inputs["Inputs：评测输入"]
        Logs["logs/sessions"]
        Specs["benchmarks + docs specs"]
        Tests["tests"]
    end

    subgraph Role["BenchCat：当前角色层"]
        Prompt["bench-system-prompt.md"]
        Skill["contract-gate skill"]
        Script["scripts/contract-smoke.mjs"]
        ReplaySmoke["scripts/replay-smoke.mjs"]
    end

    subgraph Outputs["Outputs：当前产物"]
        Smoke["contract smoke result"]
        SmokeReplay["replay smoke scorecard"]
        Recommendations["gate recommendations"]
        Handoff["Reviewer/Engineer handoff"]
    end

    Logs --> Script
    Specs --> Prompt
    Tests --> Skill
    Prompt --> Recommendations
    Skill --> Smoke
    Script --> Smoke
    ReplaySmoke --> SmokeReplay
    Smoke --> Handoff
    SmokeReplay --> Handoff
```

## Target Architecture

```mermaid
flowchart LR
    subgraph Inputs["Inputs：证据资产"]
        Trace["session trace"]
        Cases["replay cases"]
        Artifacts["artifacts"]
    end

    subgraph Eval["BenchCat：目标能力"]
        Contract["contract gate"]
        Replay["AgentSession replay"]
        Verifier["verifier runner"]
        Scorecard["scorecard/baseline diff"]
    end

    subgraph Outputs["Outputs：发布判断输入"]
        Reports["reports"]
        GateResult["pass/fail/blocked"]
        Reviewer["ReviewerCat decision input"]
    end

    Trace --> Contract
    Cases --> Replay
    Artifacts --> Verifier
    Contract --> GateResult
    Replay --> Verifier
    Verifier --> Scorecard
    Scorecard --> Reports
    GateResult --> Reviewer
    Reports --> Reviewer
```

## Data Contracts

BenchCat gate 输出应至少包含：

- gate id
- input path
- pass/fail/blocked
- failure reasons
- evidence paths
- command
- owner for next action

## Interaction With Other Modules

- `benchmarks/SPEC.md` owns benchmark architecture.
- `docs/state-evidence/SPEC.md` owns log/artifact evidence fields.
- `roles/reviewer-cat` owns final review decisions.
- `scripts/contract-smoke.mjs` is the first executable gate owned by this role direction.
- `scripts/replay-smoke.mjs` is the first deterministic replay/verifier/scorecard baseline and should be treated as an artifact-contract smoke, not yet as full AgentSession replay.
