# Harness Runtime SPEC

Status: Active
Last updated: 2026-06-17
Scope: the shared agent harness runtime, including `src/core`, `src/providers`, `src/tools`, `src/types/tool.ts`, and runtime-facing contracts.

Harness Runtime turns user turns, role policy, skills, tools, provider calls, context, and runtime evidence into one controllable agent state machine. The model proposes actions; the harness owns transcript validity, tool-call closure, failure observability, context continuity, graceful shutdown, and recoverable session lifecycle.

## Scope

In scope:

- `AgentSession` lifecycle, busy/interrupt handling, restore, context compression, and cleanup.
- `ConversationRunner` model-call, tool-call, tool-result, and follow-up-call loop.
- Provider adapters under `src/providers/**`.
- Tool execution boundary under `src/tools/**` and `src/types/tool.ts`.
- Sub-agent/session runtime under `src/core/sub-agent-*`.
- Runtime contracts that tests, benchmarks, and release gates must enforce.
- Process signal handling and active-run drain coordination.

Out of scope:

- Surface protocol handling and visible delivery; see `docs/surfaces/SPEC.md`.
- Role and skill policy ownership; see `docs/roles/SPEC.md`.
- Durable evidence schemas; see `docs/state-evidence/SPEC.md`.
- Replay, verifiers, and scorecards; see `docs/benchmarks/SPEC.md`.

## Current Architecture

The current runtime is centered on `AgentSession` and `ConversationRunner`. Entrypoints and role policy converge into the shared session path, then the runner coordinates provider calls and tools. Tool status, artifact evidence, and the split between provider transcript, working trace, and durable session are partially structured and still being hardened. Tool results now have a first evidence-reference path through `EvidenceStore`: raw output is written under the configured evidence backend, a JSONL ledger and Mermaid canvas are updated, and the provider transcript receives a lightweight summary plus paths. Filesystem is the default task-evidence backend, while `XIAOBA_EVIDENCE_BACKEND=mysql` produces shared `mysql://evidence/...` references that can be read by another runtime instance. `execute_shell` has the first opt-in Docker sandbox path through `XIAOBA_TOOL_SANDBOX=docker`; local execution remains the default. Tool execution also has a pre-tool authorization hook in `ToolManager` and `AgentToolExecutor`; it supports environment allow/deny policy, blocks denied tools before side effects, and emits audit evidence.

```mermaid
flowchart LR
    subgraph Inputs["Inputs"]
        Turn["surface user turn"]
        Role["role prompt and tools"]
        Skill["active skills"]
        Memory["memory context"]
    end

    subgraph Runtime["Harness runtime"]
        Session["AgentSession"]
        Compressor["ContextCompressor"]
        PromptBudget["bounded role prompt"]
        SchemaSelector["task-aware tool schema selector"]
        ToolCompactor["provider transcript tool-result compactor"]
        EvidenceRecorder["TaskEvidenceRecorder"]
        EvidenceStore["EvidenceStore"]
        DockerSandbox["Docker shell sandbox"]
        Authorization["pre-tool authorization"]
        Runner["ConversationRunner"]
        Provider["Provider adapter"]
        ToolManager["ToolManager"]
        Tools["src/tools"]
        Shutdown["GracefulShutdown"]
    end

    subgraph Outputs["Outputs"]
        Reply["assistant reply"]
        ToolResults["tool results"]
        SessionLog["session JSONL"]
        Artifacts["artifacts"]
    end

    Turn --> Session
    Role --> Session
    Skill --> Session
    Memory --> Session
    Session --> Compressor
    Session --> PromptBudget
    Session --> Runner
    Runner --> SchemaSelector
    Runner --> Provider
    Provider --> Runner
    Runner --> ToolManager
    ToolManager --> Authorization
    ToolManager --> EvidenceRecorder
    EvidenceRecorder --> EvidenceStore
    EvidenceRecorder --> ToolCompactor
    ToolManager --> ToolCompactor
    ToolManager --> DockerSandbox
    ToolCompactor --> Runner
    Runner --> Shutdown
    ToolManager --> Tools
    Tools --> ToolResults
    ToolResults --> Runner
    Runner --> Reply
    Session --> SessionLog
    Tools --> Artifacts
```

## Target Architecture

The target runtime separates provider-visible transcript, working trace, and durable session state, while promoting tool result, delivery evidence, runtime failure, and retry-budget behavior into structured facts.

```mermaid
flowchart LR
    subgraph Inputs["Inputs"]
        Surface["surface contract"]
        Policy["role / skill policy"]
        Durable["durable session state"]
    end

    subgraph Harness["Harness runtime"]
        Session["AgentSession lifecycle"]
        Trace["working trace"]
        Transcript["provider transcript"]
        Runner["ConversationRunner"]
        Tools["structured ToolManager"]
        Authorization["pre-tool authorization"]
        Sandbox["Docker tool sandbox"]
        Budget["phase and retry budget"]
        TokenFacts["prompt token breakdown"]
        PromptPolicy["bounded role and behavior prompt"]
        SchemaSelector["task-aware tool schema selector"]
        TranscriptCompactor["bounded provider transcript"]
        EvidenceRecorder["raw evidence / ledger / canvas"]
        Providers["provider adapters"]
    end

    subgraph Facts["Structured facts"]
        ToolResult["ToolResult status and error_code"]
        Delivery["delivery evidence"]
        RuntimeEvent["runtime event"]
        Artifact["artifact manifest"]
        Audit["audit event"]
        SandboxEvidence["sandbox evidence"]
        Drain["shutdown drain"]
    end

    subgraph Consumers["Consumers"]
        Evidence["state/evidence"]
        Gates["contract tests and benchmarks"]
    end

    Surface --> Session
    Policy --> Session
    Durable --> Session
    Session --> Trace
    Session --> Transcript
    Transcript --> Runner
    Budget --> Runner
    PromptPolicy --> Transcript
    Runner --> SchemaSelector
    SchemaSelector --> Providers
    Runner --> TokenFacts
    Runner --> Tools
    Tools --> Authorization
    Authorization --> Sandbox
    Tools --> EvidenceRecorder
    EvidenceRecorder --> TranscriptCompactor
    TranscriptCompactor --> Transcript
    Tools --> ToolResult
    Tools --> Artifact
    Authorization --> Audit
    Sandbox --> SandboxEvidence
    Runner --> RuntimeEvent
    Runner --> Drain
    Runner --> Delivery
    ToolResult --> Evidence
    Artifact --> Evidence
    RuntimeEvent --> Evidence
    Delivery --> Evidence
    Audit --> Evidence
    SandboxEvidence --> Evidence
    Evidence --> Gates
```

## Core Contracts

- Every assistant tool call must have a matching tool result before the next provider request.
- Tool calls must end as success, failure, timeout, cancel, or blocked, with observable status and error code when applicable.
- High-risk tool calls must pass authorization before side effects begin.
- Sandboxed tool calls must execute outside the agent process with explicit filesystem, network, environment, CPU, memory, and timeout policy.
- `ConversationRunner` owns provider transcript validity; it does not own long-term session persistence or role selection.
- `AgentSession` owns lifecycle, restore, role/skill injection, context compression, and cleanup; it does not implement platform APIs.
- Provider transcript, working trace, and durable session may differ in content, but they must be linkable.
- Retries must be bounded. Repeated failure must change strategy or report a blocked reason.
- Coding runs must reserve execution budget for editing and validation rather than allowing unbounded exploration.
- Review runs with a pre-existing candidate must initialize as already edited; budget policy must not mistake review for an empty implementation run.
- Phase-specific tool availability must be enforced at execution time. SWE-bench solver has a hard edit deadline followed by an edit/focused-validation-only phase; plan-seeded recovery is edit/focused-validation-only from its first turn; review uses bounded investigation, two correction/validation turns, then one tool-free final decision turn.
- Plan-seeded correction is edit/focused-validation-only from its first turn and receives bounded current-source context. Validation is blocked until the corrector records a genuine workspace edit.
- Exact edits whose old and new content are identical are failed no-ops and must not count as workspace mutation.
- Late benchmark phases may reject auxiliary inspection-script writes while preserving `write_file` for genuine source and test artifacts.
- Benchmark review receives deterministic public-contract coverage facts derived from the public issue. Named settings, APIs, classes, functions, and template tags must be covered directly or through a proven shared owning abstraction.
- SWE-bench primary passes receive a ranked, token-bounded Python AST repository map and a framework-aware validation guide before free-form exploration. The map and guide are persisted with candidate evidence.
- Three consecutive failed SWE-bench shell calls activate a pass-local reflection gate. Only the temporary `write_reflection` tool remains usable until a 100-character strategy reset is recorded.
- Opt-in multi-candidate generation isolates every candidate in its own workspace and uses deterministic gate/validation/blocker/patch-size ranking. This is candidate generation evidence, not an official resolved result.
- Tool evidence retained for benchmark handoff includes a bounded result preview so final classification can distinguish a semantic test failure from an environment or command failure.
- Deterministic candidate invariants run after initial review, after correction/final review, and during prediction export. A model `ACCEPT` decision cannot override an invariant violation.
- Current semantic invariants reject destructive migration changes without a successful focused test, removal of defensive optional-attribute access, and downstream-adapter-only changes for explicitly shared setting/storage/configuration/API contracts.
- Bounded successful source/search/command evidence inspected by the reviewer is handed to correction so the correction planner can retarget the owning abstraction without repeating broad exploration.
- A rejected SWE-bench candidate may enter one bounded correction pass followed by one independent final review; runtime orchestration must not create an unbounded self-review loop.
- Correction may use a tool-free planning call over public issue text and expanded current-diff context before the edit-capable pass; planning must remain isolated from hidden tests and official Harness results.
- The post-correction judge is tool-free and mutation-free. It consumes evidence and emits a decision; it cannot reopen repository investigation or alter the patch.
- Domain coding lanes should receive a minimal tool schema instead of the runtime's complete tool catalog.
- General runtime requests should receive a conservative task-aware subset of registered tool schemas. Schema selection must not change execution permissions, must preserve explicitly active skill tools and previously used tools, must keep unknown extension/plugin tools visible by default, and must fall back to the full catalog when safe classification is not possible.
- Provider-visible tool results are bounded independently from raw runtime evidence. UI callbacks, artifact manifests, and durable evidence retain the original structured result while the next model request receives a compact status, key-line, and head/tail preview.
- Tool-result evidence references are preferred when available: redacted raw output, ledger, and canvas paths stay outside the provider transcript, while the model receives node id, summary, original size, and retrieval paths.
- Task evidence storage must go through `EvidenceStore`; direct filesystem and MySQL reads/writes are adapter implementation details, not runtime policy.
- Tool sandbox execution must produce structured evidence for profile, mounted scope, network policy, resource policy, command summary, exit status, timeout, and cleanup.
- Authorization denials must produce structured audit evidence and must not invoke the concrete tool implementation.
- Repeated provider-visible evidence should be deduplicated by stable operation summary rather than by unique raw evidence path.
- `inspect_evidence` is the runtime drill-down path for evidence references and must return bounded retrieved content directly instead of being wrapped into another evidence reference.
- Benchmark runtimes may select a bounded phase budget from artifact complexity, but the selected budget must preserve a tool-free terminal decision and an explicit edit/validation reserve.
- Provider transcript compaction may replace repeated evidence with stable references only when callbacks and durable evidence retain the original tool result.
- Every provider request records an estimated prompt breakdown for system, user, assistant, tool-result, and tool-definition tokens.
- Durable role prompts should contain stable responsibility and safety contracts only. Detailed architecture history belongs in module specs/plans, and user preference belongs in behavior prompts; repeated prose must not become permanent provider context.
- Runtime compaction accepts an AI summary only when it reduces estimated context tokens by at least 20%; otherwise it selects the smaller deterministic fallback or original context.
- General sub-agents enable context compression by default.
- File tools must behave consistently across LF and CRLF repositories and must bound accidental whole-file context expansion.
- SIGTERM/SIGINT shutdown must stop services first, then wait for active `ConversationRunner` operations to reach a safe boundary or timeout.

## Data Contracts

Runtime facts should remain stable enough for logs, replay, and release gates:

- `surface`, `sessionKey`, role, active skills, and budget.
- Provider request/response model metadata and token usage.
- Tool call id, tool name, argument summary, status, error code, and retryability.
- Artifact manifest and delivery evidence.
- Runtime events such as timeout, interrupt, compaction, restore, and fallback delivery.

## Module Interactions

- Receives normalized user turns and callbacks from `docs/surfaces/SPEC.md`.
- Receives role prompts, role-scoped tools, and skill policy from `docs/roles/SPEC.md`.
- Emits session logs, runtime events, artifact evidence, and durable state to `docs/state-evidence/SPEC.md`.
- Is verified by contract, replay, and product benchmark cases owned by `docs/benchmarks/SPEC.md`.
