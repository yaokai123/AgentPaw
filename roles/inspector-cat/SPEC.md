# InspectorCat SPEC

状态：Active
最后更新：2026-06-05
适用范围：`roles/inspector-cat` 日志审查、runtime 问题发现、case mining、失败归因和 skill opportunity mining。

## Problem

InspectorCat 解决的问题是：从 XiaoBa 的真实运行日志、session JSONL、工具 trace 和用户反馈中发现 runtime/skill/role 问题，给出证据化归因，并把稳定重复模式路由给 EngineerCat、ReviewerCat、BenchCat 或 Skill 沉淀流程。

## Scope

In scope:

- `logs/sessions/**/*.jsonl` 和 runtime log 审查。
- Runtime、skill、prompt、surface 和使用方式归因。
- Case mining 和 skill opportunity mining。
- Inspector role-local skills 和 `src/roles/inspector-cat/**` runtime support。

Out of scope:

- 常规实现修复，属于 EngineerCat。
- 最终验收裁决，属于 ReviewerCat。
- 通用安全定级，属于 SecurityCat。
- replay/verifier 工程，属于 BenchCat。

## Current Architecture

```mermaid
flowchart LR
    subgraph Inputs["Inputs：审查输入"]
        Logs["logs/sessions + runtime logs"]
        Feedback["user feedback"]
        Skills["role-local skills"]
    end

    subgraph Inspector["InspectorCat：当前能力"]
        Prompt["inspector-system-prompt.md"]
        Runtime["src/roles/inspector-cat"]
        ReviewSkills["log-review / runtime-doctor / extract-skill"]
        StructuredTools["structured tool status"]
    end

    subgraph Outputs["Outputs：归因产物"]
        Findings["issue findings"]
        Cases["case candidates"]
        Handoff["Engineer/Reviewer/Bench handoff"]
        ToolEvidence["ToolResult evidence"]
    end

    Logs --> ReviewSkills
    Feedback --> Prompt
    Skills --> ReviewSkills
    Prompt --> Findings
    ReviewSkills --> Cases
    Runtime --> StructuredTools
    StructuredTools --> ToolEvidence
    Runtime --> Handoff
    Cases --> Handoff
```

## Target Architecture

```mermaid
flowchart LR
    subgraph Evidence["Evidence：输入证据"]
        Trace["session trace"]
        RuntimeEvents["runtime events"]
        Artifacts["artifacts"]
    end

    subgraph Analysis["InspectorCat：目标能力"]
        Ingest["log/case ingest"]
        Attribution["failure attribution"]
        Mining["skill/case mining"]
        Routing["structured routing"]
    end

    subgraph Consumers["Consumers：下游"]
        Engineer["EngineerCat fixes"]
        Reviewer["ReviewerCat decisions"]
        Bench["BenchCat replay cases"]
        Skills["new/updated skills"]
    end

    Trace --> Ingest
    RuntimeEvents --> Attribution
    Artifacts --> Mining
    Ingest --> Attribution
    Attribution --> Routing
    Mining --> Routing
    Routing --> Engineer
    Routing --> Reviewer
    Routing --> Bench
    Routing --> Skills
```

## Data Contracts

Inspector findings should include:

- issue summary
- evidence path and turn/tool ids when available
- attribution layer：runtime / skill / prompt / surface / user workflow / external
- impact
- recommended owner
- replay or skill opportunity when relevant

## Interaction With Other Modules

- Consumes state/evidence logs.
- Routes fixes to EngineerCat.
- Routes validation to ReviewerCat.
- Routes runnable case opportunities to BenchCat.
