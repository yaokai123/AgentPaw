# Replay Smoke SPEC

Status: Active
Last updated: 2026-06-03
Scope: `benchmarks/smoke`, deterministic replay fixtures, AgentSession replay smoke fixtures, verifier smoke checks, and scorecard artifact contracts.

## Problem

The benchmark architecture needs a runnable baseline before full AgentSession replay is ready. Replay Smoke solves the first engineering problem: prove that a case can become a trace, the trace can be verified, and the result can be summarized into a scorecard without model credentials or external services.

## Scope

In scope:

- deterministic fixture cases under `cases/*/case.json`
- scripted-provider AgentSession cases under `cases/*/case.json`
- trace JSONL generation
- basic verifier execution
- run manifest, report, and scorecard artifacts
- local package script `npm run replay:smoke`

Out of scope:

- live provider calls
- real AgentSession orchestration
- domain-specific LLM/VLM judging
- production baseline comparison

## Current Architecture

```mermaid
flowchart LR
    subgraph Inputs["Inputs: deterministic cases"]
        Cases["cases/*/case.json"]
        Events["scripted trace events"]
        Turns["scripted AgentSession turns"]
        Expected["expected verifier rules"]
    end

    subgraph Runner["Replay Smoke Runner"]
        Loader["case loader"]
        TraceWriter["trace JSONL writer"]
        AgentSession["AgentSession lane"]
        Verifiers["built-in verifiers"]
        Score["scorecard aggregator"]
    end

    subgraph Outputs["Outputs: run evidence"]
        Manifest["manifest.json"]
        Trace["trace/*.jsonl"]
        Report["report.md"]
        Scorecard["scorecard.json"]
    end

    Cases --> Loader
    Events --> TraceWriter
    Turns --> AgentSession
    Expected --> Verifiers
    Loader --> TraceWriter
    Loader --> AgentSession
    AgentSession --> TraceWriter
    TraceWriter --> Verifiers
    Verifiers --> Score
    Score --> Manifest
    Score --> Report
    Score --> Scorecard
    TraceWriter --> Trace
```

## Target Architecture

```mermaid
flowchart LR
    subgraph Sources["Sources: runnable cases"]
        Smoke["smoke cases"]
        TraceCases["trace-derived cases"]
        Requirement["requirement cases"]
    end

    subgraph Replay["Replay lanes"]
        Deterministic["deterministic replay smoke"]
        AgentSession["AgentSession replay"]
        E2E["selected E2E replay"]
    end

    subgraph Evaluation["Evaluation"]
        Verifier["shared verifier runner"]
        Scorecard["scorecard/baseline diff"]
        Gate["release or nightly gate"]
    end

    Smoke --> Deterministic
    TraceCases --> AgentSession
    Requirement --> AgentSession
    Requirement --> E2E
    Deterministic --> Verifier
    AgentSession --> Verifier
    E2E --> Verifier
    Verifier --> Scorecard
    Scorecard --> Gate
```

## Case Contract

Each case file must provide:

- `id`
- `title`
- `mode`
- `prompt`
- `events` for `mode: "deterministic"`
- `turns` for `mode: "agent_session"`
- `expected.verifiers`

The smoke runner currently supports these verifier ids:

- `trace_jsonl_parseable`
- `assistant_text_contains`
- `artifact_manifest_present`
- `error_observable`
- `no_secret_leak`

## Output Contract

A run writes:

- `manifest.json`: run id, case count, artifact paths, and status summary.
- `trace/<case-id>.jsonl`: one JSON object per event.
- `report.md`: human-readable case and verifier summary.
- `scorecard.json`: machine-readable decision, pass/fail counts, and verifier evidence.

## Replay Lanes

- `npm run replay:smoke` runs deterministic fixture traces only.
- `npm run replay:agent-session` runs real `AgentSession.handleMessage()` with scripted provider responses, then converts the session JSONL into the same trace/verifier/scorecard contract.

The AgentSession lane is still a smoke baseline. It proves the session harness can be replayed and captured without credentials, but it does not yet exercise live model behavior, role-specific tools, or domain fixtures.
