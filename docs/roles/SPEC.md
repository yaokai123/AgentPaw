# Roles And Skills SPEC

Status: Active
Last updated: 2026-06-05
Scope: documentation entrypoint for role and skill policy.

The canonical Roles and Skills specification is maintained at [`../../roles/SPEC.md`](../../roles/SPEC.md). This file exists so `docs/roles/` remains one of the five project-level module entrypoints without duplicating the full role-policy architecture.

## Current Architecture

Role and skill assets live under `roles/`, `skills/`, `src/roles`, and `src/skills`. The `docs/roles` entrypoint links project-level documentation to the canonical role module.

```mermaid
flowchart LR
    subgraph Docs["docs module entry"]
        Entry["docs/roles/SPEC.md"]
        Plan["docs/roles/PLAN.md"]
    end

    subgraph Canonical["canonical role docs"]
        RootSpec["roles/SPEC.md"]
        RootPlan["roles/PLAN.md"]
        RoleDirs["roles/<role-name>"]
    end

    subgraph Runtime["runtime consumers"]
        Resolver["RoleResolver"]
        Prompt["PromptManager"]
        Skills["SkillManager"]
        Tools["role-scoped tools"]
    end

    Entry --> RootSpec
    Plan --> RootPlan
    RootSpec --> RoleDirs
    RoleDirs --> Resolver
    RoleDirs --> Prompt
    RoleDirs --> Skills
    Skills --> Tools
```

## Target Architecture

`docs/roles/` should remain a stable entrypoint, while all detailed role responsibilities, role diagrams, skill boundaries, and role-level milestones remain in `roles/`.

```mermaid
flowchart LR
    subgraph ProjectDocs["project docs"]
        ProjectSpec["docs/SPEC.md"]
        ModuleEntry["docs/roles/SPEC.md"]
    end

    subgraph RolesModule["roles module"]
        CanonicalSpec["roles/SPEC.md"]
        CanonicalPlan["roles/PLAN.md"]
        Inspector["InspectorCat"]
        Engineer["EngineerCat"]
        Reviewer["ReviewerCat"]
        OtherRoles["other roles"]
    end

    subgraph Harness["harness integration"]
        Runtime["AgentSession policy injection"]
        Tools["role-aware tool registry"]
        Skills["skill activation"]
    end

    ProjectSpec --> ModuleEntry
    ModuleEntry --> CanonicalSpec
    CanonicalSpec --> Inspector
    CanonicalSpec --> Engineer
    CanonicalSpec --> Reviewer
    CanonicalSpec --> OtherRoles
    Inspector --> Runtime
    Engineer --> Runtime
    Reviewer --> Runtime
    OtherRoles --> Runtime
    Runtime --> Tools
    Runtime --> Skills
```

## Boundary

- Do not copy the full `roles/SPEC.md` content here.
- Use this file for project-level discoverability and module routing.
- Update this file only when the canonical role docs move or the project-level role boundary changes.
