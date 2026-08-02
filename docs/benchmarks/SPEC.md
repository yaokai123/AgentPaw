# Evaluation Gates SPEC

Status: Active
Last updated: 2026-06-05
Scope: documentation entrypoint for replay, verifier, scorecard, product benchmark, and release-gate architecture.

The canonical Evaluation Gates specification is maintained at [`../../benchmarks/SPEC.md`](../../benchmarks/SPEC.md). This file exists so `docs/benchmarks/` remains one of the five project-level module entrypoints without duplicating the full benchmark architecture.

## Current Architecture

Evaluation assets live in `benchmarks/`, while the project-level docs index links to them from `docs/`. Current gates include docs gate, ops health, contract smoke, replay smoke, AgentSession replay, product replay, memory audit, build, and full tests.

```mermaid
flowchart LR
    subgraph Docs["docs module entry"]
        Entry["docs/benchmarks/SPEC.md"]
        Plan["docs/benchmarks/PLAN.md"]
    end

    subgraph Canonical["canonical benchmark docs"]
        RootSpec["benchmarks/SPEC.md"]
        RootPlan["benchmarks/PLAN.md"]
        Product["benchmarks/product"]
        Smoke["benchmarks/smoke"]
    end

    subgraph Gates["release gates"]
        DocsGate["docs:gate"]
        ReleaseGate["release:gate\nisolated contract roots"]
        Replay["replay lanes"]
        Scorecards["scorecards and reports"]
    end

    Entry --> RootSpec
    Plan --> RootPlan
    RootSpec --> Product
    RootSpec --> Smoke
    RootPlan --> ReleaseGate
    ReleaseGate --> DocsGate
    ReleaseGate --> Replay
    Replay --> Scorecards
```

## Target Architecture

The target is to keep `docs/benchmarks/` as a stable entrypoint while all detailed benchmark schemas, lanes, cases, verifiers, and scorecard contracts remain in `benchmarks/`. This prevents drift between mirrored documents.

```mermaid
flowchart LR
    subgraph ProjectDocs["project docs"]
        ProjectSpec["docs/SPEC.md"]
        ModuleEntry["docs/benchmarks/SPEC.md"]
    end

    subgraph BenchmarkModule["benchmark module"]
        CanonicalSpec["benchmarks/SPEC.md"]
        CanonicalPlan["benchmarks/PLAN.md"]
        Cases["cases and fixtures"]
        Verifiers["verifiers"]
        Reports["scorecards and reports"]
    end

    subgraph Feedback["feedback loop"]
        Runtime["runtime fixes"]
        Roles["role/skill fixes"]
        CI["CI and release gates"]
    end

    ProjectSpec --> ModuleEntry
    ModuleEntry --> CanonicalSpec
    CanonicalSpec --> Cases
    Cases --> Verifiers
    Verifiers --> Reports
    Reports --> CI
    Reports --> Runtime
    Reports --> Roles
    CanonicalPlan --> CI
```

## Boundary

- Do not copy the full `benchmarks/SPEC.md` content here.
- Use this file for project-level discoverability and module routing.
- Update this file only when the evaluation module boundary or canonical doc location changes.
