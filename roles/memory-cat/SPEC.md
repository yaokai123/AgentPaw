# MemoryCat SPEC

状态：Active
最后更新：2026-06-02
适用范围：`roles/memory-cat` 长期记忆治理角色、memory audit gate、on-demand recall 边界和未来记忆审计 UI/工具。

## Problem

XiaoBa 的长期 memory 是用户信任的核心资产。MemoryCat 解决的问题是：避免当前任务、临时路径、失败命令、凭证或隐私信息被错误固化为长期记忆，并保证长期记忆只按需 recall。

## Scope

In scope:

- `memory/sessions/**/MEMORY.md` 审计。
- on-demand load policy。
- transient/task-local 内容识别。
- credential/privacy scan。
- memory metadata 和 section contract。

Out of scope:

- 会话恢复主路径，属于 `data/sessions` 和 Harness Runtime。
- 业务 replay/verifier，属于 BenchCat/ReviewerCat。
- 一般日志隐私扫描，属于 SecurityCat/BenchCat。

## Current Architecture

```mermaid
flowchart LR
    subgraph Inputs["Inputs：记忆输入"]
        Memory["memory/sessions/**/MEMORY.md"]
        Spec["state-evidence SPEC"]
        Finalizer["MemoryFinalizer contract"]
    end

    subgraph Role["MemoryCat：当前能力"]
        Prompt["memory-system-prompt.md"]
        Skill["memory-audit skill"]
        Script["scripts/memory-audit.mjs"]
    end

    subgraph Outputs["Outputs：审计输出"]
        Audit["memory audit result"]
        Findings["delete/rewrite/keep suggestions"]
        Gate["memory gate evidence"]
    end

    Memory --> Script
    Spec --> Prompt
    Finalizer --> Skill
    Script --> Audit
    Prompt --> Findings
    Skill --> Gate
```

## Target Architecture

```mermaid
flowchart LR
    subgraph Stores["Stores：记忆资产"]
        Memory["MEMORY.md"]
        Sources["source refs"]
        UserEdits["user edits"]
    end

    subgraph Governance["MemoryCat：目标能力"]
        Audit["audit gate"]
        Dedup["dedupe/rewrite"]
        Recall["on-demand recall policy"]
        UI["memory review surface"]
    end

    subgraph Evidence["Evidence：治理产物"]
        Report["audit report"]
        Changes["delete/rewrite proposals"]
        Decisions["pass/fail/blocked"]
    end

    Memory --> Audit
    Sources --> Audit
    UserEdits --> Dedup
    Audit --> Recall
    Dedup --> UI
    Recall --> Report
    UI --> Changes
    Report --> Decisions
    Changes --> Decisions
```

## Data Contracts

`MEMORY.md` 必须保持：

- frontmatter `version: 1`
- `scope: session-person`
- `loadPolicy: on_demand`
- `sessionKeyHash`
- `updatedAt`
- Sections：Stable Preferences、Work Habits、Instructions、Facts
- record metadata with stable id

## Interaction With Other Modules

- `docs/state-evidence/SPEC.md` owns memory layout and privacy boundary。
- `src/utils/memory-finalizer.ts` writes memory markdown。
- `docs/harness/SPEC.md` owns session lifecycle and cleanup trigger。
- SecurityCat/BenchCat can reuse memory audit privacy checks。

