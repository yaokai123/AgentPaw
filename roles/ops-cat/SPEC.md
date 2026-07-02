# OpsCat SPEC

状态：Active
最后更新：2026-06-02
适用范围：`roles/ops-cat` 运维角色、环境健康检查、CI/release readiness 和服务诊断工作流。

## Problem

XiaoBa 横跨 CLI、Dashboard、Electron、IM adapter、roles、skills、benchmarks 和本地依赖。OpsCat 解决的问题是：在代码问题、依赖缺失、凭证缺失、网络受限和审批阻塞之间做清晰归因，并把环境健康变成可执行 gate。

## Scope

In scope:

- 本地依赖和脚本健康检查。
- CI/release 前置条件。
- Dashboard/Electron/IM 服务启动诊断。
- 环境变量和配置状态解释。
- 运维证据写入 PLAN。

Out of scope:

- 常规功能实现，属于 EngineerCat。
- 安全策略定级，属于 SecurityCat。
- 质量验收裁决，属于 ReviewerCat。

## Current Architecture

```mermaid
flowchart LR
    subgraph Inputs["Inputs：运维输入"]
        Package["package.json / lockfile"]
        Env["node_modules / Node version"]
        Docs["SPEC/PLAN"]
        Roles["roles"]
        Services["Dashboard / Pet probes"]
    end

    subgraph Ops["OpsCat：当前能力"]
        Prompt["ops-system-prompt.md"]
        Skill["environment-health skill"]
        Script["scripts/health-check.mjs"]
    end

    subgraph Outputs["Outputs：诊断输出"]
        Health["ops health result"]
        Blockers["blocked reasons"]
        Handoff["Engineer/maintainer handoff"]
    end

    Package --> Script
    Env --> Script
    Docs --> Script
    Roles --> Script
    Services --> Script
    Prompt --> Health
    Skill --> Health
    Script --> Blockers
    Blockers --> Handoff
```

## Target Architecture

```mermaid
flowchart LR
    subgraph Checks["Checks：健康检查"]
        Local["local env"]
        CI["CI gate"]
        Services["service readiness"]
        Release["release packaging"]
    end

    subgraph Ops["OpsCat：目标能力"]
        Health["health runner"]
        Diagnostics["diagnostic reports"]
        Runbook["runbook recommendations"]
    end

    subgraph Evidence["Evidence：运维证据"]
        Logs["logs"]
        Plans["PLAN verification"]
        Decisions["pass/fail/blocked"]
    end

    Local --> Health
    CI --> Health
    Services --> Diagnostics
    Release --> Diagnostics
    Health --> Decisions
    Diagnostics --> Runbook
    Runbook --> Plans
    Decisions --> Logs
```

## Data Contracts

Ops health check 输出应包含：

- check id
- pass/fail
- detail
- blocked reason when applicable
- recommended command

`scripts/health-check.mjs --services` additionally performs opt-in service readiness probes:

- starts Dashboard on a temporary loopback port and checks `/status` plus `/api/status`
- starts Pet on a temporary loopback port and checks `/status` plus `/api/status`
- verifies Dashboard refuses non-loopback listening without `XIAOBA_DASHBOARD_AUTH_TOKEN`

The default `ops:health` command stays lightweight and does not start services.

## Interaction With Other Modules

- `docs/surfaces/SPEC.md`：服务入口和 Dashboard/Electron readiness。
- `docs/harness/SPEC.md`：runtime build/test readiness。
- `roles/SPEC.md`：角色文档完整性。
- `.github/workflows/**`：CI/release gate。
