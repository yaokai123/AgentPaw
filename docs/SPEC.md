# AgentPaw SPEC

Status: Active
Last updated: 2026-08-02
Scope: repository-wide architecture, agent harness boundaries, runtime state model, evidence contracts, and evaluation gates.

This document is the repository-level architecture source of truth for AgentPaw (formerly XiaoBa-CLI). The public brand and package name are AgentPaw; existing `XiaoBa`, `xiaoba`, and `XIAOBA_*` runtime identifiers remain compatibility contracts until a versioned migration is approved. Topic documents may explain a role, benchmark, workflow, or historical decision, but they do not replace this file's module boundaries and cross-module contracts.

## Module Spec Index

XiaoBa-CLI keeps one project-level spec, five top-level module specs, and additional durable subsystem specs when a capability grows into its own product surface. These module specs are architectural entrypoints; more durable subsystems can keep their own `SPEC.md` and `PLAN.md`.

| Module | Spec | Plan | Coverage |
| --- | --- | --- | --- |
| Surfaces | [`surfaces/SPEC.md`](surfaces/SPEC.md) | [`surfaces/PLAN.md`](surfaces/PLAN.md) | CLI, Feishu, Weixin, Pet, Dashboard, Electron, visible delivery |
| Harness Runtime | [`harness/SPEC.md`](harness/SPEC.md) | [`harness/PLAN.md`](harness/PLAN.md) | `src/core`, providers, tools, runner, session lifecycle |
| Roles and Skills | [`roles/SPEC.md`](roles/SPEC.md) | [`roles/PLAN.md`](roles/PLAN.md) | `roles`, `src/roles`, `skills`, `src/skills`, policy injection |
| State and Evidence | [`state-evidence/SPEC.md`](state-evidence/SPEC.md) | [`state-evidence/PLAN.md`](state-evidence/PLAN.md) | `data`, `logs`, `memory`, `output`, evidence schemas |
| Tool Quality Control | [`tool-governance/SPEC.md`](tool-governance/SPEC.md) | [`tool-governance/PLAN.md`](tool-governance/PLAN.md) | tool-call inspection, findings, issue routing, verification, and operator quality views |
| Evaluation Gates | [`benchmarks/SPEC.md`](benchmarks/SPEC.md) | [`benchmarks/PLAN.md`](benchmarks/PLAN.md) | `benchmarks`, tests, replay, verifiers, scorecards, release gates |

Durable subsystem specs:

| Subsystem | Spec | Plan | Coverage |
| --- | --- | --- | --- |
| Skill Factory | [`skills/SPEC.md`](skills/SPEC.md) | [`skills/PLAN.md`](skills/PLAN.md) | skill package metadata, registry, eval, release, rollback, metrics, and self-improvement |

## Core Positioning

XiaoBa-CLI is a local-first, message-native agent harness runtime. Its core job is not simply connecting an LLM to tools. Its job is to organize models, tools, roles, skills, memory, context, artifacts, logging, replay, and release gates into a runtime state machine that is controllable, observable, recoverable, and evaluable.

```text
Model is not the runtime.
Harness is the runtime.
```

The model proposes the next step. The harness owns the engineering boundary:

- Provider transcript must remain protocol-valid.
- Tool calls must close with matching tool results.
- Failures must become observable runtime facts.
- Session state must be restorable and cleanable.
- Context compression must preserve the current task and hard constraints.
- Artifacts and outbound delivery must produce evidence.
- Logs must be parseable, redactable, replayable, and benchmark-friendly.

## Current Architecture

The current architecture already has durable surfaces, a shared harness runtime, role/skill policy, local evidence, and release/evaluation gates. Some facts are still inferred from text logs, and some deeper product workflows remain in progress.

```mermaid
flowchart LR
    subgraph Entrypoints["Entrypoints"]
        Commands["src/commands"]
        Feishu["src/feishu"]
        Weixin["src/weixin"]
        Pet["src/pet"]
        Dashboard["src/dashboard"]
        Electron["electron"]
    end

    subgraph Harness["Harness runtime"]
        Core["src/core"]
        Providers["src/providers"]
        Tools["src/tools"]
    end

    subgraph Policy["Role and skill policy"]
        Roles["roles + src/roles"]
        Skills["skills + src/skills"]
    end

    subgraph Evidence["State and evidence"]
        Data["data"]
        Logs["logs"]
        Memory["memory"]
        Output["output"]
        ExternalState["optional Redis/MySQL/stdout sinks"]
        EvidenceMemory["data/evidence raw + ledger + canvas"]
    end

    subgraph Gates["Evaluation and release gates"]
        Benchmarks["benchmarks"]
        Tests["tests"]
        DocsGate["scripts/docs-gate.mjs"]
        ReleaseGate["scripts/release-gate.mjs"]
        Workflows[".github/workflows"]
    end

    Commands --> Core
    Feishu --> Core
    Weixin --> Core
    Pet --> Core
    Dashboard --> Core
    Electron --> Dashboard

    Roles --> Core
    Skills --> Core
    Core --> Providers
    Core --> Tools
    Core --> Data
    Core --> Logs
    Core --> Memory
    Core --> ExternalState
    Core --> EvidenceMemory
    Tools --> Output
    Tools --> EvidenceMemory

    Logs --> Benchmarks
    Output --> Benchmarks
    Benchmarks --> Tests
    DocsGate --> ReleaseGate
    Tests --> ReleaseGate
    ReleaseGate --> Workflows
```

## Target Architecture

The target architecture keeps the same local-first runtime, but makes surface contracts, role/skill policy, tool execution, state/evidence, and evaluation gates cleanly layered. Provider-visible transcript, working trace, and durable session state should be distinct but linkable. Tool results, delivery evidence, runtime events, and artifact manifests should become structured facts rather than string-only signals.

```mermaid
flowchart LR
    subgraph Surfaces["Surfaces"]
        CLI["CLI"]
        IM["Feishu / Weixin"]
        Pet["Pet"]
        Dashboard["Dashboard"]
        Electron["Electron"]
    end

    subgraph Policy["Policy"]
        Roles["roles"]
        Skills["skills"]
        Permissions["role/tool permissions"]
        SkillRegistry["tenant/global skill registry"]
    end

    subgraph Runtime["Harness runtime"]
        Run["ExecutionRun / checkpoint"]
        Session["AgentSession"]
        Runner["ConversationRunner"]
        Transcript["provider transcript"]
        Trace["working trace"]
        RawEvidence["raw tool evidence"]
        Ledger["tool-call ledger"]
        Canvas["task canvas"]
        ToolBoundary["structured ToolManager"]
        ToolSandbox["Docker tool sandbox"]
        Providers["provider adapters"]
    end

    subgraph Facts["Structured facts"]
        ToolResult["ToolResult status/error_code"]
        ToolQuality["tool quality finding"]
        Delivery["delivery evidence"]
        RuntimeEvent["runtime event"]
        Artifact["artifact manifest"]
    end

    subgraph Enterprise["Enterprise governance"]
        Tenant["tenant / workspace / user identity"]
        RBAC["RBAC / ABAC policy"]
        Audit["tool audit log"]
        Cost["cost and token center"]
    end

    subgraph State["State and evidence"]
        Durable["durable session"]
        Redis["Redis durable session"]
        Jsonl["session JSONL"]
        Sinks["stdout / database sinks"]
        Memory["on-demand memory"]
        Database["database memory/evidence"]
        Metadata["identity metadata columns"]
        Artifacts["output artifacts"]
    end

    subgraph Eval["Evaluation gates"]
        Replay["replay suites"]
        Verifiers["verifiers"]
        Scorecards["scorecards"]
        Release["release/CI gates"]
    end

    Surfaces --> Run
    Run --> Session
    Surfaces --> Tenant
    Tenant --> Run
    Tenant --> Session
    Tenant --> Durable
    Tenant --> Database
    Roles --> Session
    Skills --> Session
    SkillRegistry --> Skills
    Tenant --> SkillRegistry
    RBAC --> Permissions
    Permissions --> ToolBoundary
    Session --> Runner
    Run --> Durable
    Run --> Trace
    Session --> Durable
    Session --> Trace
    Runner --> RawEvidence
    RawEvidence --> Ledger
    Ledger --> Canvas
    Durable --> Redis
    Runner --> Transcript
    Transcript --> Providers
    Runner --> ToolBoundary
    ToolBoundary --> ToolSandbox
    ToolBoundary --> ToolResult
    ToolResult --> ToolQuality
    ToolQuality --> Ledger
    ToolQuality --> RuntimeEvent
    ToolBoundary --> Artifact
    ToolBoundary --> Audit
    Providers --> Cost
    Runner --> Cost
    Runner --> Delivery
    Runner --> RuntimeEvent
    Run --> RuntimeEvent
    ToolResult --> Jsonl
    Delivery --> Jsonl
    RuntimeEvent --> Jsonl
    RuntimeEvent --> Sinks
    Artifact --> Artifacts
    ToolResult --> Database
    Database --> Metadata
    Memory --> Database
    Audit --> Database
    Cost --> Database
    Durable --> Replay
    Jsonl --> Replay
    Artifacts --> Replay
    Replay --> Verifiers
    Verifiers --> Scorecards
    Scorecards --> Release
```

## Enterprise Platform Direction

The next enterprise hardening wave prioritizes four capabilities because they unlock the most reuse, governance, and deployment safety on top of the existing Redis/MySQL, queue, role, and evidence baselines.

1. Docker tool sandbox: isolate tool execution from the agent runtime with constrained filesystem, network, CPU, memory, environment, and timeout policy. The agent process should remain stateless and horizontally scalable while tools run in short-lived or pooled sandboxes.
2. Tenant identity plus permission and audit governance: derive `tenantId`, `workspaceId`, `userId`, `agentId`, `sessionId`, `taskId`, and `roleId` at maintained surface boundaries, then propagate them through sessions, tasks, evidence, memory, cost, and logs. Enforce RBAC/ABAC, tool allow/deny lists, and cross-tenant read/write protection before tool execution.
3. Cost center and skill quality observability: persist provider calls, estimated/actual tokens, inference turns, model/provider, phase, role, skill, cache-hit metadata, and evidence-reference savings as queryable cost events. Budgets should support warn/block policies per tenant, user, task, model, and skill.
4. Tenant/global Skill Factory: make skills shareable enterprise assets with ownership, versioning, release channels, evaluation cases, scorecards, rollback, and tenant/global visibility rules. A skill should not be treated as production-ready until it has measurement evidence.

## Component Boundaries

| Component | Owns | Must not own |
| --- | --- | --- |
| `AgentSession` | Session lifecycle, busy/interrupt, role/skill injection, context compression trigger, session logging, restore, cleanup | Platform API adapters, business logic inside tools, default long-term memory injection |
| `ConversationRunner` | Agent loop, provider calls, tool-call sequencing, transcript legality | Durable session persistence, role configuration, platform-specific delivery |
| `ToolManager` | Tool definitions, argument parsing, execution boundary, normalized status/error signals, retryable signals | Model reasoning, long-term conversation state |
| `ContextCompressor` | Long-context migration while preserving goals, constraints, artifact state, and recent context | Business summarization, long-term memory policy |
| `SessionTurnLogger` | Runtime evidence for turns, tool calls/results, tokens, runtime events, artifact clues | Final quality scoring, business database storage |
| `roles/*` | User-visible responsibility, role prompt, role-scoped skills/tools, verification boundary | Duplicating the runtime loop |
| `skills/*` | Domain workflow instructions and operation strategy | Bypassing tool/security boundaries or owning runtime state |
| `benchmarks/*` | Replay cases, verifiers, scorecards, baseline diffs, product gates | Storing raw private traces as product truth |

## Agent Loop State Machine

The harness is a state machine, not a single request wrapper.

```mermaid
flowchart LR
    UserMessage["user message"]
    Prepare["prepare context<br/>role / skill / memory / budget"]
    ProviderRequest["provider request"]
    AssistantDecision["assistant decision<br/>text or tool_calls"]
    ToolExecution["tool execution"]
    ToolResult["tool result<br/>success / failure / timeout"]
    TranscriptUpdate["transcript update"]
    FinalReply["final reply / artifact delivery"]
    Evidence["session JSONL / metrics / artifacts"]
    Failure["observable failure<br/>error_code / blocked reason"]

    UserMessage --> Prepare
    Prepare --> ProviderRequest
    ProviderRequest --> AssistantDecision
    AssistantDecision -- "no tool calls" --> FinalReply
    AssistantDecision -- "tool calls" --> ToolExecution
    ToolExecution --> ToolResult
    ToolResult --> TranscriptUpdate
    TranscriptUpdate --> ProviderRequest
    ToolExecution -- "throw / timeout / cancel" --> Failure
    Failure --> TranscriptUpdate
    FinalReply --> Evidence
    TranscriptUpdate --> Evidence
```

State-machine invariants:

- Every assistant tool call must reach `success`, `failure`, `timeout`, `cancel`, or `blocked`.
- Every provider-visible tool call id must have a matching tool result before the transcript is reused.
- Provider-visible transcript, runtime-visible trace, and user-visible message can differ, but they must be linkable.
- Successful `send_text` and `send_file` side effects must enter delivery evidence.
- A message already delivered to a user must not disappear because a later provider call failed.
- Retry must have an explicit upper bound and must report a blocked reason after repeated failure.

## Three-Layer State Model

XiaoBa state cannot be represented by a single `messages[]` array. The runtime uses three related layers:

| Layer | Content | Purpose |
| --- | --- | --- |
| Durable Session | Session key, persisted context in `data/sessions`, compacted memory systems, active skill state | Restore across turns, process restarts, and cleanup windows |
| Working Trace | Current run facts: user input, tool calls/results, artifacts, runtime events, generated evidence | Debugging, replay, scorecards, reviews |
| Provider Transcript | Protocol-valid messages sent to a model provider | Provider compatibility and token budget control |

Rules:

- Durable session is not the same thing as provider transcript.
- Working trace is factual evidence; it does not always belong in the next provider request.
- Raw tool output can live in evidence storage; provider transcript can carry a compact reference to the raw file, ledger, and task canvas.
- Context compression should migrate state, not merely trim text. Pressure is evaluated after task-aware tool-schema selection against a Provider/model capability profile. Million-token models use separate content-optimization and capacity-safety gates instead of inheriting the legacy 120K budget; oversized tool payloads remain bounded independently of total utilization, and hard pressure performs protocol-safe budget protection. Deterministic Structured Task Capsule is eligible for an explicit canary only in the three-run-validated `deepseek-v4-nonthinking` profile; all other profiles and generative whole-history summarization remain fail-closed.
- A continuation is valid only when its next-action state and the provider-visible tool schema required to execute that action both survive context preparation. Structured execution state and external evidence remain authoritative over summaries.
- Session logs are replay/eval input assets; `episode_id`, `case_id`, and `scorecard` are downstream evaluation products.

## Memory Contract

`data/sessions` is the main session-restore path. It stores restorable context and compact system messages for the same session after interruption, cleanup, or process restart.

`memory/sessions/<session-key-hash>/MEMORY.md` is long-term, human-readable memory. It should contain only stable preferences, habits, names, default working style, or facts the user explicitly asked XiaoBa to remember.

Long-term memory is not injected into provider prompts by default. It should enter context only through explicit recall, a future memory tool, or a narrow user-requested use case. Temporary task progress, failed commands, next steps, and temporary paths belong in session state, not long-term memory.

## Message-Native Runtime

XiaoBa supports multiple surfaces, but the agent runtime converges on `AgentSession`.

Surface rules:

- CLI can return direct text.
- Feishu, Weixin, and Pet are channel-delivered message surfaces; they must pass explicit surface context and channel callbacks.
- IM/Pet user-visible output is normally produced by delivery tools such as `send_text` and `send_file`.
- Final direct text is a fallback path for cases where the model fails to call an outbound delivery tool.
- Entry points handle auth, message parsing, file handling, and callbacks. They must not duplicate the agent loop.

New surfaces must define:

- Session key rules.
- Channel callback semantics.
- User-visible output semantics.
- File/image handling semantics.
- TTL, cleanup, wakeup, and restore behavior.

## Roles And Skills

Roles are user-visible identities and responsibility boundaries, not just prompts. A role may include:

- Role prompt.
- Role-private skills.
- Role-specific tools.
- Runtime API routes.
- Background workers.
- Evaluation/review responsibilities.

Current role boundaries:

- `engineer-cat`: implementation, fixes, and engineering handoff.
- `reviewer-cat`: replay, validation, evidence judgment, closed/reopened decisions.
- `inspector-cat`: log analysis, case mining, failure attribution, feedback entry.
- `researcher-cat`: research and source organization.
- `security-cat`: permissions, credentials, control plane, skill install, privacy review.
- `bench-cat`: contract gates, replay cases, verifiers, scorecards, baseline diffs.
- `ops-cat`: environment health, dependencies, CI, service startup, release readiness.
- `memory-cat`: long-term memory audit, on-demand recall, deduplication, privacy hygiene.

Skills are instruction packs for domain workflows. They must not own the runtime loop and must not bypass tool/security/evidence boundaries.

## Evidence And Logging

Logs are runtime evidence, not a debugging afterthought.

Primary session log shape:

```text
logs/sessions/<session_type>/<date>/<session_type>_<session_id>.jsonl
```

Stable fields include:

- `schema_version`
- `entry_type`
- `session_id`
- `session_type`
- `turn_id`
- `user.text`
- `assistant.text`
- `assistant.tool_calls`
- `tokens.prompt`
- `tokens.completion`
- runtime event fields

Useful derived or optional fields include:

- `tool_call_id`
- `status`
- `error_code`
- `artifact_manifest`
- `skill_id`

Evidence goals:

- Parse line by line.
- Support redaction.
- Link turns, tools, artifacts, tokens, and delivery.
- Support Inspector analysis.
- Feed replay, product benchmark, and release gate artifacts.
- Reflect runtime schema changes in a compatible way.

## Evaluation System

XiaoBa evaluation is a harness evolution loop, not one benchmark.

```text
Agent Evaluation System
|- trace-derived eval
|- requirement-driven eval
`- contract / invariant eval
```

Evaluation types:

- Trace-derived eval: mine real traces into episodes/cases to detect regressions in historical behavior.
- Requirement-driven eval: construct cases from product requirements or user workflows.
- Contract/invariant eval: prove runtime rules that must never break.

Evaluation order:

```text
contract hard gate
  -> replay / e2e run
  -> hard verifier
  -> domain verifier
  -> optional model judge
  -> human review for high-value or disputed cases
  -> quality / efficiency scorecard
  -> baseline vs candidate comparison
```

Quality rules:

- Contract failure blocks release.
- Required artifact missing blocks release.
- Privacy leak blocks release.
- Quality gates precede efficiency ranking.
- Model judges can supplement semantic review but cannot replace structured evidence.

## Product Benchmark Position

The product benchmark under `benchmarks/product` is the main requirement-driven product regression suite. It currently covers:

- Quick, full, and nightly lanes.
- Fixed quick/full baselines.
- Baseline diff and controlled baseline refresh.
- Manual baseline refresh workflow artifacts.
- Human-readable report summaries.
- Deterministic evidence cases.
- AgentSession scripted cases.
- Real CLI E2E.
- Dashboard/Pet loopback service E2E.
- Reviewer/Inspector no-external-service tool execution fixtures.

Product benchmark details live in:

- [`../benchmarks/product/SPEC.md`](../benchmarks/product/SPEC.md)
- [`../benchmarks/product/PLAN.md`](../benchmarks/product/PLAN.md)

## Agent Harness Contracts

These contracts are release hard gates, not nice-to-have business checks:

- Transcript completeness: every tool call must have a matching tool result.
- Failure observability: timeout, cancel, throw, denied path, and invalid input must become structured status/error evidence.
- Retry budget: repeated failure must stop with a blocked reason or changed strategy.
- Privacy boundary: replies, logs, artifacts, and scorecards must not leak credentials, tokens, or private hosts.
- Artifact evidence: generated, updated, or delivered files must have manifest or delivery evidence.
- Context continuity: restore/compaction must preserve current task, hard constraints, important paths, and artifact state.
- JSONL compatibility: session logs must be line-parseable and ingestion-compatible across schema changes.

## Extension Rules

When adding runtime capability, answer:

- Which layer owns it: surface, control plane, agent session, runner, tool, state/evidence, or evaluation?
- Which state-machine boundary changes?
- What evidence does it produce, and can that evidence enter `logs/sessions/**/*.jsonl`?
- Should it be covered by trace-derived, requirement-driven, or contract evaluation?

When adding a tool, define:

- Tool name, description, and argument schema.
- Transcript mode.
- Side-effect boundary.
- Error codes and retryable semantics.
- Artifact and delivery evidence.

When adding a role, define:

- User-visible responsibility.
- Runtime permissions.
- Skills and tools.
- Verification boundary.
- Collaboration with Engineer, Reviewer, Inspector, and other roles.

## Documentation Boundary

- `docs/SPEC.md` is the repository-level architecture source of truth.
- `docs/PLAN.md` is the repository-level execution plan and verification record.
- `docs/surfaces/SPEC.md` defines entrypoint/surface contracts.
- `docs/harness/SPEC.md` defines the core runtime, provider transcript, and tool boundary.
- `docs/roles/SPEC.md` defines roles and skills as policy.
- `docs/skills/SPEC.md` defines Skill Factory metadata, registry, evaluation, release, rollback, and self-improvement contracts.
- `docs/state-evidence/SPEC.md` defines durable state, logs, memory, artifacts, and evidence contracts.
- `docs/benchmarks/SPEC.md` defines evaluation gates and benchmark entrypoints.
- Durable subsystems such as `benchmarks/product` and `roles/*` may keep their own module specs/plans.

If implementation changes component boundaries, state-machine behavior, log schema, or evaluation contracts, update this spec and the relevant module spec/plan in the same change.
