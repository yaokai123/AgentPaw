# Skill Factory PLAN

Status: Active
Last updated: 2026-06-20
Owner: Skill Factory maintainers

This plan tracks the path from local `SKILL.md` folders to governed enterprise skill assets. `SPEC.md` defines the contracts and target architecture.

## Current Status

P0-P5 baseline is implemented as a compatibility layer. Existing skills still load through `SkillManager`; `SkillRegistry` scans base and role skill packages, reads optional `skill.json`, emits legacy fallback records, computes package hashes, reports missing/invalid manifests, and exposes `npm.cmd run skill:list` plus `npm.cmd run skill:audit`. Skill Factory now also includes deterministic Skill Eval, scorecards, publish/rollback state, metrics JSONL, improvement drafts, and Dashboard API surfaces.

```mermaid
flowchart LR
    subgraph Done["Done"]
        Schema["skill.json schema"]
        Registry["SkillRegistry scan"]
        Legacy["legacy fallback records"]
        Scripts["skill:list / skill:audit"]
        Eval["skill:eval + scorecards"]
        Release["skill:release publish/rollback"]
        Metrics["skill:metrics JSONL"]
        Improve["skill:improve drafts"]
        Api["Dashboard skill-factory API"]
        Docs["docs/skills SPEC + PLAN"]
    end

    subgraph Partial["Partial"]
        MetadataAdoption["existing skills mostly lack skill.json"]
        DashboardPage["Dashboard Skill Factory visual page"]
        RuntimeVersion["runtime activation records skill version"]
        RuntimeReplay["provider-backed runtime skill replay"]
        TenantRelease["tenant-scoped active pointers"]
    end

    subgraph Next["Next"]
        BuiltinManifests["built-in skill.json adoption"]
        ReplayCases["runtime replay cases"]
        Baselines["score/cost regression baselines"]
        Frontend["Dashboard Skill Factory UI polish"]
    end

    Schema --> Registry
    Registry --> Legacy
    Registry --> Scripts
    Scripts --> Eval
    Eval --> Release
    Eval --> Metrics
    Release --> Metrics
    Metrics --> Improve
    Api --> Eval
    Api --> Release
    Api --> Metrics
    Api --> Improve
    Docs --> BuiltinManifests
    MetadataAdoption --> BuiltinManifests
    BuiltinManifests --> RuntimeVersion
    RuntimeVersion --> ReplayCases
    ReplayCases --> Baselines
    Baselines --> Frontend
```

## Milestones

1. P0 - Skill Registry and package metadata: completed baseline. Add `skill.json` schema, normalized registry scanner, legacy fallback, package hash, source/role metadata, audit script, docs, and tests.
2. P1 - Skill Eval framework: completed baseline. Add `benchmarks/skills`, happy-path/boundary/safety case format, `skill:eval`, scorecards, reports, and metric events.
3. P2 - Publish and rollback lifecycle: completed baseline. Add publish gate, active-version pointer, rollback command, deprecate command, and blockers for missing or failed evals.
4. P3 - Dashboard Skill Factory API: completed baseline. Add registry, eval run/list, release, metrics, and improvement API routes. Visual UI polish remains a follow-up.
5. P4 - Skill metrics and cost quality: completed baseline. Record eval/release/improvement events and provide aggregate query/report surfaces; runtime activation version metrics remain a follow-up.
6. P5 - Self-improvement draft loop: completed baseline. Convert scorecard findings into draft improvement artifacts; never auto-publish without evaluation and approval.

## Next Steps

- Add `skill.json` manifests for the built-in base skills first, keeping SWE-bench/internal skills marked `internal` or excluded from default runtime views.
- Add runtime skill activation metrics with skill version once active-version resolution exists.
- Add provider-backed replay cases and cost/token regression baselines for high-risk production skills.
- Add Dashboard visual Skill Factory page after API contracts stabilize under real operator use.

## Owners

- Registry and metadata: `src/skills/skill-registry.ts`, `config/skill-package.schema.json`
- Runtime compatibility: `src/skills/skill-manager.ts`, `src/skills/skill-parser.ts`
- Operator scripts: `scripts/skill-registry.ts`, `package.json`
- Evaluation: `benchmarks/skills/**`, `scripts/skill-eval.ts`
- Release lifecycle: `src/skills/skill-release-manager.ts`, `scripts/skill-release.ts`
- Metrics: `src/skills/skill-metrics-store.ts`, `scripts/skill-metrics.ts`
- Improvement drafts: `src/skills/skill-improvement-runner.ts`, `scripts/skill-improve.ts`
- Dashboard/API: `src/dashboard/routes/api.ts`, future `dashboard/index.html`

## Acceptance Criteria

- Existing `SKILL.md` packages keep loading without requiring `skill.json`.
- `skill:list` returns a deterministic registry view for base and role skills.
- `skill:audit` reports missing or invalid manifests without breaking runtime skill loading.
- A valid `skill.json` is normalized into a registry record with id, version, scope, owner, visibility, status, entry, tool policy, package hash, and paths.
- Invalid manifests are reported as registry issues and fall back to safe legacy metadata.
- Docs gate includes `docs/skills/SPEC.md` and `docs/skills/PLAN.md`.
- `skill:eval` produces scorecards from `benchmarks/skills` cases.
- `skill:release publish` refuses a missing or failing scorecard unless forced.
- `skill:release rollback` moves the active version pointer back to a known version.
- `skill:metrics` reports eval/release/improvement events.
- `skill:improve` writes non-published improvement draft artifacts from scorecards.
- Dashboard exposes `/api/skill-factory/*` routes for registry, eval, release, metrics, and improvement.

## Risks / Open Questions

- Existing skills need gradual manifest adoption; making manifests mandatory immediately would break local workflows.
- Tool policy in `skill.json` is advisory until publish/runtime enforcement is explicitly wired.
- Versioned package storage should avoid duplicating large assets until skill eval and rollback requirements are clearer.
- Self-improvement must only produce drafts; auto-publishing would be unsafe for enterprise tenants.
- Dashboard visual page is not yet a rich UI; current P3 completion is API-first.
- Runtime activation metrics still need active-version resolution to attach exact skill package versions in live sessions.

## Verification Log

- 2026-06-20: Added P0 Skill Factory registry baseline: `SkillRegistry`, package manifest schema, `skill:list`, `skill:audit`, docs/skills SPEC+PLAN, ops/docs checks, and targeted registry tests. Verification: `npm.cmd run build` passed; targeted Skill Registry/Skill Manager/Skill Core tests passed 14/14; `npm.cmd run skill:list -- --json` returned 30 registry records; `npm.cmd run skill:audit` completed with expected legacy warnings for 30 skills missing `skill.json`; `npm.cmd run docs:gate` passed 132 checks; `npm.cmd run ops:health` passed 117 checks.
- 2026-06-20: Added P1-P5 Skill Factory baseline: `skill:eval`, `benchmarks/skills`, scorecards, publish/rollback/deprecate state, metrics JSONL, improvement drafts, and Dashboard Skill Factory API routes. Verification: `npm.cmd run build` passed; targeted Skill Factory/Skill Registry/Dashboard Skill Factory API tests passed 6/6; `npm.cmd run skill:eval -- --skill remember --required` passed with score 300/300; `npm.cmd run skill:eval:all -- --required` passed with score 300/300; `npm.cmd run skill:release -- publish --skill remember --scorecard ...` published `remember@1.0.0`; `npm.cmd run skill:metrics -- --skill remember --json` returned eval/release/improvement events; `npm.cmd run skill:improve -- --scorecard ...` wrote an improvement draft; `npm.cmd run docs:gate` passed 141 checks; `npm.cmd run ops:health` passed 128 checks. Full `npm.cmd test` was started but later suites stopped emitting output for several minutes, so the run was terminated and is not counted as a full-suite pass.
