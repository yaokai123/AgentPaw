# Roles And Skills PLAN

状态：Active
最后更新：2026-05-30
Owner：Policy maintainers

本文维护 `roles/` + `skills/` 的策略层执行计划。`roles/SPEC.md` 定义 Roles & Skills 顶层模块架构和边界；各角色目录继续维护自己的 `SPEC.md` 和 `PLAN.md`。

## Current Status

`roles/` 当前包含八个长期角色：`engineer-cat`、`inspector-cat`、`reviewer-cat`、`researcher-cat`、`security-cat`、`bench-cat`、`ops-cat`、`memory-cat`。所有角色都有 `role.json`、README、prompt、SPEC、PLAN 和 role-local skills；`engineer-cat`、`inspector-cat`、`reviewer-cat` 有对应 `src/roles/**` runtime 扩展；`researcher-cat`、`security-cat`、`bench-cat`、`ops-cat`、`memory-cat` 当前主要是 prompt + skills 驱动。`skills/` 和 `src/skills/` 作为同一顶层策略模块的一部分，提供共享 workflow skill、skill loader、parser、activation 和 executor。AutoDev 已降级为 legacy optional adapter，后台 worker 和自动日志补传默认关闭，必须通过 `AUTODEV_ENABLED=true` 显式启用。

```mermaid
flowchart LR
    subgraph Done["Done"]
        RoleJson["role.json files"]
        Prompts["prompts"]
        Skills["role skills"]
        SharedSkills["shared skills"]
        SkillRuntime["src/skills"]
        EngineerDocs["engineer-cat SPEC/PLAN"]
        ReviewerDocs["reviewer-cat SPEC/PLAN"]
        SecurityDocs["security-cat SPEC/PLAN"]
        BenchDocs["bench-cat SPEC/PLAN"]
        OpsDocs["ops-cat SPEC/PLAN"]
        MemoryDocs["memory-cat SPEC/PLAN"]
    end

    subgraph Added["Added：治理补齐"]
        RolesSpec["roles/SPEC.md"]
        RolesPlan["roles/PLAN.md"]
        InspectorDocs["inspector-cat SPEC/PLAN"]
        ResearcherDocs["researcher-cat SPEC/PLAN"]
        Diagrams["Current/Target diagrams"]
    end

    subgraph Next["Next"]
        SkillFactory["tenant/global Skill Factory"]
        SkillRegistry["versioned skill registry"]
        SkillEval["skill evaluation scorecards"]
        ToolPolicy["role tool policy enforcement"]
        RoleEval["role effectiveness gate"]
        SkillPolicy["skill activation policy"]
        Handoff["cross-role handoff evidence"]
    end

    RoleJson --> RolesSpec
    Prompts --> RolesSpec
    Skills --> RolesSpec
    SharedSkills --> RolesSpec
    SkillRuntime --> RolesSpec
    EngineerDocs --> Diagrams
    ReviewerDocs --> Diagrams
    SecurityDocs --> Diagrams
    BenchDocs --> Diagrams
    OpsDocs --> Diagrams
    MemoryDocs --> Diagrams
    RolesSpec --> RolesPlan
    InspectorDocs --> RolesPlan
    ResearcherDocs --> RolesPlan
    SharedSkills --> SkillFactory
    SkillFactory --> SkillRegistry
    SkillRegistry --> SkillEval
    RolesPlan --> ToolPolicy
    RolesPlan --> SkillPolicy
    ToolPolicy --> RoleEval
    SkillPolicy --> RoleEval
    SkillEval --> RoleEval
    RoleEval --> Handoff
```

## Milestones

1. Role and skill inventory plus root policy module docs: completed.
2. Current/Target architecture diagrams for durable role specs: completed.
3. InspectorCat SPEC/PLAN baseline: completed.
4. ResearcherCat SPEC/PLAN baseline: completed.
5. SecurityCat SPEC/PLAN baseline: completed.
6. BenchCat SPEC/PLAN baseline: completed.
7. OpsCat SPEC/PLAN baseline: completed.
8. MemoryCat SPEC/PLAN baseline: completed.
9. Role-scoped tool policy enforcement: not started.
10. Shared skill activation and visibility policy enforcement: partial.
11. All-roles and core-skills release/effectiveness gate: not started.
12. Cross-role handoff evidence schema: not started.
13. Tenant/global Skill Factory: planned. Skills need registry metadata, tenant/global visibility, ownership, versioning, release channels, evaluation scorecards, deprecation, and rollback before they can be treated as enterprise shared assets.

## Next Steps

- Define a skill registry contract that can represent repo-local skills, tenant-private skills, and global shared skills without changing existing skill loading defaults.
- Add skill version metadata, owner, visibility scope, release channel, and evaluation evidence fields.
- Connect skill publication to product/role benchmark scorecards before allowing a skill to move to a production channel.
- Add rollback and deprecation rules so teams can share high-quality skills without version drift.
- Enforce role-scoped tool visibility in the actual tool manager path.
- Make shared skill activation and role-private skill visibility explicit in tests.
- Add role effectiveness cases that cover InspectorCat, EngineerCat, ReviewerCat and ResearcherCat separately.
- Define structured handoff evidence between InspectorCat -> EngineerCat -> ReviewerCat.
- Decide whether ResearcherCat needs `src/roles/researcher-cat/**` runtime support for durable Research Board state.
- Decide whether SecurityCat needs dedicated scanner tools after the first contract smoke gate matures.
- Decide whether BenchCat should own a dedicated `src/roles/bench-cat/**` verifier runner once replay cases exist.
- Decide whether OpsCat should own service readiness APIs or keep them as scripts.
- Decide whether MemoryCat should own a Dashboard memory review UI.
- Keep legacy AutoDev integrations behind explicit opt-in so stale server URL config cannot start unmaintained background workers.
- Keep role docs aligned when prompt, skill, tool, or runtime behavior changes.

## Owners

- Role catalog and activation：`roles/**`, `src/roles/runtime-role-registry.ts`
- Shared skill catalog and activation：`skills/**`, `src/skills/**`
- EngineerCat：`roles/engineer-cat/**`, `src/roles/engineer-cat/**`
- InspectorCat：`roles/inspector-cat/**`, `src/roles/inspector-cat/**`
- ReviewerCat：`roles/reviewer-cat/**`, `src/roles/reviewer-cat/**`
- ResearcherCat：`roles/researcher-cat/**`
- SecurityCat：`roles/security-cat/**`
- BenchCat：`roles/bench-cat/**`, `scripts/contract-smoke.mjs`, `benchmarks/**`
- OpsCat：`roles/ops-cat/**`, `scripts/health-check.mjs`, `.github/workflows/**`
- MemoryCat：`roles/memory-cat/**`, `scripts/memory-audit.mjs`, `memory/**`
- Role verification：`roles/reviewer-cat/**`, `benchmarks/**`, `tests/**`

## Acceptance Criteria

- Every durable role has README, role.json, prompt assets, SPEC and PLAN.
- Every role SPEC has Current Architecture and Target Architecture Mermaid diagrams.
- Role-specific tools and skills are visible only where the active role or role-scoped session allows them.
- Shared skills define instruction scope, required tools and side-effect/evidence expectations when relevant.
- Enterprise shared skills define owner, version, visibility scope, release channel, evaluation evidence, deprecation policy, and rollback path.
- A production-channel skill must have a passing evaluation scorecard or an explicit blocked/experimental status.
- Cross-role handoff produces evidence that ReviewerCat can verify independently.
- Role/skill effectiveness release gate reports pass, fail, partial, or blocked per role and core skill; it must not collapse all policy assets into one aggregate result.

## Verification Log

- 2026-05-29：Added `roles/SPEC.md` and `roles/PLAN.md`.
- 2026-05-29：Added baseline SPEC/PLAN docs for InspectorCat and ResearcherCat.
- 2026-05-29：Aligned EngineerCat and ReviewerCat specs with Current/Target architecture diagrams.
- 2026-05-30：Expanded `roles/SPEC.md` / `roles/PLAN.md` to represent the top-level Roles & Skills policy module for the five-module spec structure.
- 2026-06-02：Marked AutoDev as legacy optional runtime support and gated role background workers plus automatic log ingest behind explicit `AUTODEV_ENABLED=true`; stale `AUTODEV_SERVER_URL` alone no longer starts AutoDev services. Verification：`node --test -r tsx tests/autodev-default-disabled.test.ts tests/log-ingest-scheduler.test.ts` and `npm run build` passed.
- 2026-06-02：Added first-stage SecurityCat and BenchCat role baselines with SPEC/PLAN, prompts and role-local skills; added path/.env safety baseline and contract smoke gate.
- 2026-06-02：Added second-stage OpsCat and MemoryCat role baselines with SPEC/PLAN, prompts and role-local skills; added `ops:health` and `memory:audit` scripts.

## Risks / Open Questions

- Current role activation still has global-state paths; role-scoped Room agents partly avoid this but the broader runtime is not fully isolated.
- ResearcherCat may need durable state before it can safely own long-running research boards.
- All-roles release gate could become expensive if every role requires live model E2E; use layered gates before full live runs.

## Status Maintenance Rules

- Any role prompt, skill, tool, or runtime boundary change must update that role's SPEC/PLAN.
- Any shared skill activation, visibility, tool requirement or evidence expectation change must update this plan and `roles/SPEC.md`.
- Do not mark a role capability complete without evidence in tests, logs, artifacts, or an explicit blocked reason.
- Role specs define responsibilities; [`docs/SPEC.md`](../docs/SPEC.md) still owns harness-wide invariants.
