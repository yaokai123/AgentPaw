# ResearcherCat SPEC

状态：Active
最后更新：2026-06-02
适用范围：`roles/researcher-cat` 长周期科研项目推进、Research Board、论文/实验/证据/交付工作流和 role-local skills。

## Problem

ResearcherCat 解决的问题是：科研项目常常跨多周、多轮对话、多类产物和多次实验。它需要维护 Research Board，把论文 claim、实验结果、审稿意见、manuscript、figure、PPT、PDF 和运行风险组织成可推进的状态，而不是只回答最近一句话。

## Scope

In scope:

- Research Board 状态设计。
- 论文阅读、结构规划、证据审计、实验队列、稿件同步、LaTeX 编译和返修计划。
- role-local research skills。
- 长周期研究工作流的 evidence handoff。

Out of scope:

- Runtime bug 归因，属于 InspectorCat。
- 工程实现修复，属于 EngineerCat。
- release replay benchmark，属于 BenchCat/ReviewerCat。

## Current Architecture

```mermaid
flowchart LR
    subgraph Inputs["Inputs：科研输入"]
        Project["project files"]
        Manuscript["manuscript / reviews"]
        Results["experiment results"]
        Logs["runtime logs"]
    end

    subgraph Researcher["ResearcherCat：当前能力"]
        Prompt["researcher prompt"]
        Skills["research role skills"]
        Board["Research Board concept"]
    end

    subgraph Outputs["Outputs：研究产物"]
        Plan["next actions"]
        Audit["evidence audit"]
        Artifacts["paper / figures / reports"]
        Handoff["Inspector/Engineer/Reviewer handoff"]
    end

    Project --> Skills
    Manuscript --> Skills
    Results --> Audit
    Logs --> Board
    Prompt --> Board
    Skills --> Plan
    Board --> Artifacts
    Audit --> Handoff
```

## Target Architecture

```mermaid
flowchart LR
    subgraph State["Research Board：目标状态"]
        Goal["project goal"]
        Claims["claim board"]
        Experiments["experiment queue"]
        Artifacts["artifact board"]
        Risks["risk board"]
    end

    subgraph Runtime["Runtime integration"]
        Session["AgentSession"]
        Memory["on-demand memory"]
        Evidence["state/evidence"]
        Skills["research skills"]
    end

    subgraph Delivery["Delivery：交付"]
        Report["progress report"]
        Manuscript["manuscript sync"]
        Files["file delivery"]
        Review["Reviewer evidence"]
    end

    Session --> State
    Memory --> State
    Skills --> State
    State --> Evidence
    Evidence --> Report
    Evidence --> Manuscript
    Evidence --> Files
    Evidence --> Review
```

## Data Contracts

Research Board should track:

- `project_goal`
- `current_storyline`
- `claim_board`
- `experiment_queue`
- `artifact_board`
- `risk_board`
- `next_actions`

## Interaction With Other Modules

- Uses Harness Runtime for session/tool execution.
- Uses State/Evidence for artifacts and durable research evidence.
- Hands runtime defects to InspectorCat.
- Hands implementation tasks to EngineerCat.
- Hands final evidence review to ReviewerCat.

