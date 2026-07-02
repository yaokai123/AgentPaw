# Skill Factory SPEC

Status: Active
Last updated: 2026-06-20
Scope: enterprise Skill Factory assets, including Skill package metadata, registry scanning, evaluation, release, rollback, runtime metrics, and self-improvement workflow.

Skill Factory turns skills from local instruction folders into governed enterprise assets. A skill can still be a simple `SKILL.md`, but production-ready skills need ownership, version, visibility, status, tool policy, evaluation evidence, and rollback history.

## Scope

In scope:

- Base skills under `skills/**`.
- Role skills under `roles/<role>/skills/**`.
- Optional `skill.json` package manifests.
- Registry scan and audit surfaces.
- Skill evaluation cases, scorecards, release channels, rollback pointers, runtime metrics, and improvement drafts.

Out of scope:

- The runtime agent loop; see `docs/harness/SPEC.md`.
- Tool permission enforcement; see `docs/state-evidence/SPEC.md` and tool policy docs.
- Role responsibility boundaries; see `docs/roles/SPEC.md`.
- Product replay benchmarks; see `docs/benchmarks/SPEC.md`.

## Current Architecture

Current XiaoBa runtime loads `SKILL.md` files through `SkillManager` and `SkillParser`. Skill Factory now adds a governed asset lane on top of that runtime: registry scan, deterministic skill evaluation, publish/rollback state, metrics JSONL, improvement drafts, and Dashboard API surfaces. It does not change provider prompts or runtime skill activation yet.

```mermaid
flowchart LR
    subgraph Sources["Skill sources"]
        Base["skills/*/SKILL.md"]
        Role["roles/*/skills/*/SKILL.md"]
        Manifest["optional skill.json"]
    end

    subgraph Runtime["Existing runtime"]
        Parser["SkillParser"]
        Manager["SkillManager"]
        Session["AgentSession skill activation"]
    end

    subgraph Factory["Skill Factory baseline"]
        Scan["SkillRegistry scan"]
        Fallback["legacy manifest fallback"]
        Audit["skill:list / skill:audit"]
        Schema["config/skill-package.schema.json"]
        Eval["skill:eval scorecard"]
        Release["skill:release pointer"]
        Metrics["skill:metrics JSONL"]
        Improve["skill:improve draft"]
        Api["/api/skill-factory/*"]
    end

    Base --> Parser
    Role --> Parser
    Parser --> Manager
    Manager --> Session
    Base --> Scan
    Role --> Scan
    Manifest --> Scan
    Scan --> Fallback
    Scan --> Audit
    Schema --> Audit
    Scan --> Eval
    Eval --> Release
    Eval --> Metrics
    Release --> Metrics
    Metrics --> Improve
    Eval --> Improve
    Api --> Scan
    Api --> Eval
    Api --> Release
    Api --> Metrics
    Api --> Improve
```

## Target Architecture

The target Skill Factory lifecycle is production gated: create a draft, validate metadata, run deterministic and runtime evaluation, approve, publish, observe runtime behavior, and roll back or generate improvement drafts when quality drops.

```mermaid
flowchart LR
    subgraph Authoring["Authoring"]
        Draft["draft skill package"]
        Manifest["skill.json"]
        Policy["tool policy hints"]
    end

    subgraph Registry["Registry and versions"]
        RegistryStore["tenant/global registry"]
        VersionStore["version store"]
        ActivePointer["active version pointer"]
    end

    subgraph Evaluation["Evaluation"]
        Cases["skill eval cases"]
        Runner["skill eval runner"]
        Scorecard["scorecard"]
    end

    subgraph Release["Release lifecycle"]
        Approval["approval gate"]
        Publish["published channel"]
        Rollback["rollback pointer"]
    end

    subgraph Runtime["Runtime feedback"]
        Activation["skill activation"]
        Metrics["tokens / turns / status"]
        Audit["tool audit"]
        Cost["cost center"]
        Improvement["improvement draft"]
    end

    Draft --> Manifest
    Draft --> Policy
    Manifest --> RegistryStore
    RegistryStore --> VersionStore
    VersionStore --> ActivePointer
    RegistryStore --> Cases
    Cases --> Runner
    Runner --> Scorecard
    Scorecard --> Approval
    Approval --> Publish
    Publish --> ActivePointer
    ActivePointer --> Activation
    Activation --> Metrics
    Activation --> Audit
    Activation --> Cost
    Metrics --> Improvement
    Audit --> Improvement
    Cost --> Improvement
    Improvement --> Draft
    Publish --> Rollback
    Rollback --> ActivePointer
```

## Core Concepts

- Skill package: a directory containing `SKILL.md` and optional `skill.json`.
- Skill manifest: `skill.json` metadata with `id`, `version`, `scope`, `owner`, `visibility`, `status`, `entry`, tags, tool policy hints, and optional evaluation pointers.
- Registry record: a normalized view of a skill package, including manifest, source, role, package hash, invocability flags, paths, and issues.
- Legacy skill: a package without `skill.json`. It remains loadable and appears in registry with status `legacy`.
- Scope: `global`, `tenant`, `role`, `local`, or `internal`.
- Status: `draft`, `evaluating`, `approved`, `published`, `deprecated`, `rejected`, or `legacy`.
- Active version pointer: deployable mapping from skill id to the active published version in `data/skill-factory/releases.json`.
- Skill scorecard: evaluation artifact proving quality and safety behavior before publish.
- Skill metric event: JSONL event for eval, release, activation, or improvement quality rollups under `data/skill-metrics/events`.
- Improvement draft: non-published draft generated from scorecard failures or review notes under `data/skill-improvements`.

## Package Contract

`skill.json` follows `config/skill-package.schema.json`.

Minimal package:

```json
{
  "schema_version": 1,
  "id": "contract-review",
  "name": "Contract Review",
  "version": "1.0.0",
  "scope": "tenant",
  "tenantId": "tenant-a",
  "owner": "legal-team",
  "visibility": "tenant",
  "status": "draft",
  "tags": ["legal", "review"],
  "entry": "SKILL.md",
  "toolPolicy": {
    "allowedTools": ["read_file", "grep"],
    "deniedTools": ["execute_shell"]
  }
}
```

Rules:

- `SKILL.md` remains the runtime instruction source.
- `skill.json` must not point `entry` outside its package directory.
- Tenant-scoped skills must declare `tenantId`.
- Published skills require a passing evaluation scorecard unless an operator explicitly uses a force flag.
- Tool policy inside `skill.json` is enforced by Skill Eval publish gates as metadata evidence; runtime tool authorization remains owned by RBAC/ABAC policy.

## Interaction With Other Modules

- `SkillManager` remains the runtime loader for `SKILL.md`.
- `SkillRegistry` is the governance scan layer and feeds Dashboard, publish gates, and future runtime active-version resolution.
- Cost Center can consume skill id/version metrics once activation events include version metadata; Skill Factory already emits eval/release/improvement events.
- Authorization policy remains the hard enforcement boundary; Skill Factory can propose tool policy but must not bypass RBAC/ABAC.
- Benchmarks provide deterministic skill-specific eval cases and scorecards under `benchmarks/skills`.
