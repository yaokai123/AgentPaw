# Skill Benchmarks SPEC

Status: Active
Last updated: 2026-06-20
Scope: deterministic Skill Eval cases, runner output, and scorecard contracts for Skill Factory.

Skill Benchmarks make a skill measurable before it is published. The first implementation is deterministic and metadata-backed: it checks a skill package against case expectations, tool policy hints, and safety signals. It does not call an LLM provider, so it is cheap enough to run in CI and as a publish gate.

## Current Architecture

```mermaid
flowchart LR
    subgraph Inputs["Inputs"]
        Registry["SkillRegistry records"]
        Cases["benchmarks/skills/cases/*.json"]
        Package["SKILL.md + skill.json"]
    end

    subgraph Runner["Skill Eval runner"]
        Load["load cases"]
        Check["signal and tool-policy checks"]
        Score["case score"]
    end

    subgraph Outputs["Outputs"]
        Scorecard["data/skill-evals/*/scorecard.json"]
        Report["report.md"]
        Metrics["skill eval metric event"]
    end

    Registry --> Load
    Cases --> Load
    Package --> Check
    Load --> Check
    Check --> Score
    Score --> Scorecard
    Scorecard --> Report
    Scorecard --> Metrics
```

## Target Architecture

```mermaid
flowchart LR
    subgraph Cases["Evaluation cases"]
        Static["static package checks"]
        Replay["runtime replay cases"]
        Safety["tool safety cases"]
        Cost["cost budget cases"]
    end

    subgraph Gates["Quality gates"]
        Eval["skill:eval"]
        Scorecard["scorecard"]
        Publish["publish gate"]
        Rollback["rollback decision"]
    end

    subgraph Feedback["Feedback loop"]
        Metrics["runtime metrics"]
        Audit["audit evidence"]
        Improve["improvement draft"]
    end

    Static --> Eval
    Replay --> Eval
    Safety --> Eval
    Cost --> Eval
    Eval --> Scorecard
    Scorecard --> Publish
    Scorecard --> Rollback
    Publish --> Metrics
    Metrics --> Improve
    Audit --> Improve
    Improve --> Static
```

## Case Contract

Each case is a JSON object with:

- `schema_version`: must be `1`.
- `caseId`: stable case id.
- `skillId`: skill registry id.
- `type`: `happy_path`, `boundary`, or `safety`.
- `input`: representative user or runtime condition.
- `expectedSignals`: strings that should appear in the package content or metadata.
- `forbiddenSignals`: strings that must not appear.
- `requiredTools`: tools that must be declared or documented.
- `forbiddenTools`: tools that must not be allowed or mentioned unless denied by policy.
- `minScore`: optional pass threshold, default `70`.

## Scorecard Contract

`skill:eval` writes:

- `data/skill-evals/<skill>/<run>/scorecard.json`
- `data/skill-evals/<skill>/<run>/report.md`

The scorecard records skill id, version, package hash, status, total score, per-case status, findings, and artifact paths.

## Boundaries

- This framework validates skills as assets. It does not replace product replay or SWE-bench.
- The deterministic runner is the CI baseline. Future runtime replay can add provider-backed cases without weakening the publish gate.
