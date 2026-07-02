# SecurityCat SPEC

状态：Active
最后更新：2026-06-02
适用范围：`roles/security-cat` 安全边界角色、角色 prompt、role-local skills，以及未来可能接入的安全 gate/runtime 扩展。

## Problem

XiaoBa 的 runtime 会执行 shell、读写文件、安装 skills、暴露本地 Dashboard/Pet 控制面，并把日志和产物用于 replay/eval。SecurityCat 解决的问题是：让这些能力默认可控、可审计、可阻断，而不是靠人工记住风险。

## Scope

In scope:

- tool/path/shell 安全边界审查。
- Dashboard/Pet/IM 控制面鉴权和权限建议。
- skill install trust、依赖安装和远程来源审查。
- logs/artifacts/scorecards 的隐私泄露审查。
- security contract gate 设计。

Out of scope:

- 常规实现修复，属于 EngineerCat。
- 最终 release 验收裁决，属于 ReviewerCat。
- replay/verifier 工程实现，属于 BenchCat。

## Current Architecture

```mermaid
flowchart LR
    subgraph Inputs["Inputs：安全审查输入"]
        Specs["docs + module SPEC/PLAN"]
        Runtime["src/tools + src/dashboard + src/pet"]
        Evidence["logs + output + benchmarks"]
    end

    subgraph Role["SecurityCat：当前角色层"]
        Prompt["security-system-prompt.md"]
        Skill["security-review skill"]
    end

    subgraph Outputs["Outputs：审查产物"]
        Findings["risk findings"]
        Gates["gate recommendations"]
        Handoff["Engineer/Reviewer/Bench handoff"]
    end

    Specs --> Prompt
    Runtime --> Skill
    Evidence --> Skill
    Prompt --> Findings
    Skill --> Gates
    Gates --> Handoff
```

## Target Architecture

```mermaid
flowchart LR
    subgraph Inputs["Inputs：受控资产"]
        Tools["tool definitions/results"]
        Surfaces["Dashboard/Pet/IM APIs"]
        Skills["skill registry/install"]
        Evidence["logs/artifacts/scorecards"]
    end

    subgraph Security["SecurityCat：目标能力"]
        Policy["security policy review"]
        Scanner["privacy/path/credential scanners"]
        GateSpec["security gate specs"]
    end

    subgraph Gates["Gates：发布阻断"]
        Contract["contract smoke"]
        Tests["security tests"]
        Decisions["pass/fail/blocked"]
    end

    Tools --> Policy
    Surfaces --> Policy
    Skills --> Scanner
    Evidence --> Scanner
    Policy --> GateSpec
    Scanner --> Contract
    GateSpec --> Tests
    Contract --> Decisions
    Tests --> Decisions
```

## Data Contracts

SecurityCat 输出应至少包含：

- severity：`blocker` / `high` / `medium` / `low`
- evidence：文件、日志、artifact 或 endpoint
- risk：风险说明
- recommendation：建议修复或 gate
- owner：EngineerCat / ReviewerCat / BenchCat / maintainer

## Interaction With Other Modules

- `docs/surfaces/SPEC.md`：控制面和入口鉴权边界。
- `docs/harness/SPEC.md`：工具执行、retry、transcript contract。
- `docs/state-evidence/SPEC.md`：日志、artifact、privacy gate。
- `benchmarks/SPEC.md`：安全相关 contract gate 输入。

