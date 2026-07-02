# Product Benchmark SPEC

Status: Active
Last updated: 2026-06-04
Scope: `benchmarks/product`, product-level replay cases, product verifiers, and release/nightly evaluation direction.

## Problem

Product benchmark verifies user-facing XiaoBa workflows, not only low-level smoke contracts. It should answer whether important product paths still produce visible responses, structured evidence, classified failures, and scorecard artifacts.

## Scope

In scope:

- CLI and AgentSession product paths
- EngineerCat-style product handoff paths
- InspectorCat-style issue routing paths
- ReviewerCat-style product gate decision paths
- artifact evidence
- visible delivery
- command/test validation direction
- validation-failure and blocked-decision evidence
- missing-artifact, denied-path, and review-reopen evidence
- baseline diff evidence
- committed quick/full baseline scorecards
- controlled quick/full baseline refresh
- manual baseline refresh workflow artifact
- privacy checks
- product scorecard artifacts
- product report executive summaries
- quick/full/nightly replay lanes
- scheduled nightly product evaluation workflow
- nightly-only real CLI role command E2E case
- nightly-only Dashboard/Pet service status E2E case
- nightly-only multi-turn, role-chain, and artifact-validation-reopen cases
- nightly-only AgentSession mock tool artifact capture case
- nightly-only role fixture and runtime tool snapshot cases for EngineerCat, ReviewerCat, and InspectorCat
- nightly-only no-external-service tool execution fixtures for ReviewerCat and InspectorCat

Out of scope:

- live paid model judging
- unstable external services
- long-running nightly suites

## Current Architecture

```mermaid
flowchart LR
    subgraph Inputs["Inputs: product cases"]
        Cases["cases/*/case.json"]
        Baselines["baselines/*-scorecard.json"]
        Refresh["baseline refresh request"]
        RefreshWorkflow["manual baseline refresh workflow"]
        Deterministic["deterministic events"]
        AgentTurns["AgentSession scripted turns"]
        CliE2E["real CLI commands"]
        ServiceHTTP["Dashboard/Pet service checks"]
        Engineer["Engineer handoff cases"]
        Inspector["Inspector routing cases"]
        Reviewer["Reviewer gate cases"]
        Failure["blocked validation cases"]
        Missing["missing artifact cases"]
        Denied["denied path cases"]
        Reopen["review reopen cases"]
        Heavy["nightly heavy cases"]
        MockTools["mock tool definitions"]
        RoleFixture["role fixtures"]
        FixtureFiles["fixture files"]
    end

    subgraph Runner["Runner: replay:product"]
        Loader["case loader"]
        Lane["lane filter"]
        Dispatcher["mode dispatcher"]
        MockToolRuntime["AgentSession mock tool runtime"]
        RoleAwareRuntime["role-aware tool manager"]
        CliProcess["CLI child process"]
        ServiceProcess["service child processes"]
        FixtureSetup["workspace fixture setup"]
        RuntimeSnapshot["runtime snapshot event"]
        ArtifactCapture["artifact capture event"]
        Trace["trace writer"]
        Verifier["shared verifiers"]
        Baseline["baseline diff"]
        RefreshScript["baseline refresh script"]
    end

    subgraph Outputs["Outputs: product evidence"]
        Manifest["manifest.json"]
        Report["report.md"]
        Scorecard["scorecard.json"]
        Jsonl["trace/*.jsonl"]
        Workflow["nightly workflow artifact"]
        BaselineArtifact["baseline refresh artifact"]
    end

    Cases --> Loader
    Baselines --> Baseline
    Refresh --> RefreshScript
    RefreshWorkflow --> RefreshScript
    Loader --> Lane
    Lane --> Dispatcher
    Deterministic --> Dispatcher
    AgentTurns --> Dispatcher
    CliE2E --> Dispatcher
    ServiceHTTP --> Dispatcher
    Engineer --> Dispatcher
    Inspector --> Dispatcher
    Reviewer --> Dispatcher
    Failure --> Dispatcher
    Missing --> Dispatcher
    Denied --> Dispatcher
    Reopen --> Dispatcher
    Heavy --> Dispatcher
    MockTools --> MockToolRuntime
    RoleFixture --> RoleAwareRuntime
    FixtureFiles --> FixtureSetup
    FixtureSetup --> Dispatcher
    Dispatcher --> MockToolRuntime
    Dispatcher --> RoleAwareRuntime
    Dispatcher --> CliProcess
    Dispatcher --> ServiceProcess
    RoleAwareRuntime --> RuntimeSnapshot
    CliProcess --> Trace
    ServiceProcess --> Trace
    MockToolRuntime --> ArtifactCapture
    Dispatcher --> Trace
    RuntimeSnapshot --> Trace
    ArtifactCapture --> Trace
    Trace --> Verifier
    Verifier --> Baseline
    Verifier --> RefreshScript
    Verifier --> Manifest
    Verifier --> Report
    Verifier --> Scorecard
    Baseline --> Scorecard
    RefreshScript --> Baselines
    RefreshScript --> BaselineArtifact
    Trace --> Jsonl
    Scorecard --> Workflow
    Report --> Workflow
    Jsonl --> Workflow
```

## Target Architecture

```mermaid
flowchart LR
    subgraph ProductCases["Product cases"]
        CLI["CLI workflows"]
        Agent["AgentSession workflows"]
        Engineer["EngineerCat handoff workflows"]
        Inspector["InspectorCat routing workflows"]
        Reviewer["ReviewerCat gate workflows"]
        Artifact["artifact workflows"]
        MockToolArtifact["mock tool artifact workflows"]
        RoleFixture["role fixture workflows"]
        ToolExecution["tool execution fixtures"]
        CliE2E["real CLI E2E workflows"]
        ServiceE2E["Dashboard/Pet service workflows"]
        Runtime["runtime failure workflows"]
    end

    subgraph Replay["Replay lanes"]
        AgentSession["AgentSession replay"]
        E2E["selected E2E replay"]
        Nightly["nightly product suite"]
    end

    subgraph Evaluation["Evaluation"]
        Verifiers["shared verifier registry"]
        Scorecard["scorecard/baseline diff"]
        Gate["release/nightly gate"]
    end

    CLI --> AgentSession
    Agent --> AgentSession
    Engineer --> AgentSession
    Inspector --> AgentSession
    Reviewer --> AgentSession
    Artifact --> AgentSession
    MockToolArtifact --> AgentSession
    RoleFixture --> AgentSession
    ToolExecution --> AgentSession
    CliE2E --> E2E
    ServiceE2E --> E2E
    Runtime --> AgentSession
    CLI --> E2E
    AgentSession --> Verifiers
    E2E --> Verifiers
    Nightly --> Verifiers
    Verifiers --> Scorecard
    Scorecard --> Gate
```

## Case Contract

Each case uses the shared replay case shape:

- `id`
- `title`
- `mode`
- `productArea`
- `lanes`
- `expected.verifiers`
- `budgets`

`mode: "deterministic"` cases provide `events`.

`mode: "agent_session"` cases provide `session` and `turns`. A turn can provide either one `response` or a `responses` array when a single user turn should exercise multiple model calls, such as assistant tool call followed by final delivery.

`mode: "cli_e2e"` cases provide `command`, optional `cwd`, and optional `timeoutMs`. Current CLI E2E cases run a real XiaoBa CLI process with a deterministic local command and capture stdout, stderr, exit code, and duration into the trace. CLI E2E cases must avoid live model credentials and external services.

`mode: "service_http"` cases provide `services`, each with a local command and HTTP endpoints. The runner starts each service on an allocated loopback port, probes expected endpoints, records status codes, JSON matches, response previews, and process output previews, then stops all child processes. Service HTTP cases must stay loopback-only and avoid live model credentials or external services.

`agent_session` cases can declare `mockTools`. Current supported mock tool:

- `product_write_artifact`: writes a workspace-relative file, rejects absolute or escaping paths, and appends captured artifact metadata into the trace as `artifact_manifest` evidence.

`agent_session` cases can declare `roleFixture`:

- `toolManager: "role_aware"` uses the existing role-aware ToolManager composition layer for the case role instead of the base runtime-only tool set.
- The runner writes `runtime/role-tool-snapshot.json` and appends a `role_runtime_snapshot` trace event with role name, tool-manager mode, and available tool names.

`agent_session` cases can declare `fixtureFiles`, a list of workspace-relative files to write before the session starts. Fixture files are restricted to the per-case workspace and are intended for deterministic local tool execution without external services.

`lanes` declares where a case runs:

- `quick`: PR and local fast gate; currently 6 core delivery, artifact, runtime, EngineerCat, ReviewerCat, and validation-failure checks.
- `full`: release gate product lane; currently all 10 product cases.
- `nightly`: scheduled product evaluation lane; currently includes all 10 full cases plus 11 nightly-only heavy/E2E cases.

## Product Verifiers

The initial product benchmark uses shared replay verifiers plus product-grade hard checks:

- `turn_budget`: checks `budgets.maxTurns`.
- `duration_budget`: checks `budgets.maxDurationMs` against runner evidence.
- `assistant_text_contains_all`: checks all expected assistant text fragments for multi-step product evidence.
- `file_exists`: checks a real file in the per-case workspace, not only an artifact manifest.
- `file_missing`: checks that a missing critical artifact is observable in failure-oriented product cases.
- `command_passed`: checks local no-shell validation commands declared by the case.
- `command_failed`: checks that expected validation failures are captured as product evidence instead of crashing the benchmark.
- `cli_exit_zero`: checks that a real CLI E2E process exited with code 0.
- `service_http_ok`: checks that recorded service HTTP probes all passed.
- `delivery_visible`: checks user-visible assistant text or delivery tool evidence.
- `role_activated`: checks that the runner activated the role declared by the case.
- `runtime_snapshot_present`: checks that a role runtime snapshot was captured in trace JSONL.
- `role_tool_available`: checks that expected role-specific tools are present in the runtime snapshot.
- `tool_call_succeeded`: checks that an expected tool was actually called and recorded with success status in trace JSONL.
- `artifact_manifest_present`: checks structured artifact evidence in trace JSONL.
- `no_secret_leak`: checks trace text for obvious credential patterns.

## Output Contract

`npm run replay:product` writes:

- `data/replay-product/<run-id>/manifest.json`
- `data/replay-product/<run-id>/report.md`
- `data/replay-product/<run-id>/scorecard.json`
- `data/replay-product/<run-id>/trace/*.jsonl`

`npm run replay:product -- --baseline <scorecard.json>` compares the current run against a previous scorecard.

Committed baseline scorecards:

- `benchmarks/product/baselines/quick-scorecard.json`
- `benchmarks/product/baselines/full-scorecard.json`

Baseline refresh:

- `npm run replay:product:refresh-baseline -- --lane quick`
- `npm run replay:product:refresh-baseline -- --lane full`
- `node scripts/refresh-product-baseline.mjs --lane quick --baseline-out <path>` for safe review or tests.

The refresh script runs the selected lane first and only writes a normalized baseline when replay status and decision both pass.

Manual baseline refresh workflow:

- `.github/workflows/product-baseline-refresh.yml` exposes a `workflow_dispatch` lane choice for `quick` or `full`.
- The workflow writes the refreshed baseline to `data/replay-product-baseline-refresh/review/<lane>-scorecard.json`.
- The workflow uploads refreshed baseline JSON and replay evidence as an artifact for maintainer review; it does not commit baseline changes.

Lane scripts:

- `npm run replay:product:quick`
- `npm run replay:product:full`
- `npm run replay:product:nightly`
- `npm run replay:product:quick:baseline`
- `npm run replay:product:full:baseline`

Nightly automation:

- `.github/workflows/nightly.yml` runs `npm run replay:product:nightly` on a schedule and via manual dispatch.
- Nightly uploads JSON, Markdown, and JSONL replay artifacts from `data/replay-product`.

The scorecard includes:

- per-case `riskLevel`
- per-case `blockingReasons`
- per-case `recommendedAction`
- summary `qualityAreas` for delivery, artifact, role, runtime, validation, privacy, and budget coverage
- summary `baselineDiff` for missing cases, new cases, case-status regressions, verifier regressions, and duration regressions

The Markdown report includes:

- executive summary with total, pass/fail, risk-level, and blocking counts
- baseline diff summary when a baseline is provided
- quality-area summary table
- product-area summary table
- risk summary table
- blocking summary
- case index table
- per-case verifier details and recommended action
