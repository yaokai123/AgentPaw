# State And Evidence SPEC

Status: Active
Last updated: 2026-06-18
Scope: state and runtime evidence, including local `data`, `logs`, `memory`, `output`, production state backend configuration, and runtime/role/surface/tool code that writes to those locations.

XiaoBa is a local-first agent harness. It cannot treat `messages[]` as the only state, and it cannot treat logs as disposable debug output. State and Evidence must make runtime recoverable, failures attributable, artifacts traceable, logs parseable, and benchmarks replayable.

## Scope

In scope:

- Session logs under `logs/sessions/**/*.jsonl`.
- Durable session and chat state under `data/sessions/**` and `data/chat/**`.
- Dashboard Room recovery snapshot under `data/dashboard-room/snapshot.json` and planned Room runs under `data/execution-runs/runs.json` when the local backend is selected.
- Production state backend contract through `XIAOBA_STATE_BACKEND`, `XIAOBA_REDIS_URL`, Redis key prefix, MySQL DSN settings, and structured log export flags.
- Role/runtime work assets under `data/engineer-tasks/**`, `data/reviewer-runs/**`, `data/codex-jobs/**`, and related `data/**` areas.
- Memory archive under `memory/**`.
- Tool artifacts and deliverables under `output/**`.
- JSONL compatibility, privacy/redaction, artifact manifests, delivery evidence, and release-gate reports.

Out of scope:

- Agent loop and tool execution semantics; see `docs/harness/SPEC.md`.
- Surface input/output protocol; see `docs/surfaces/SPEC.md`.
- Role and skill policy; see `docs/roles/SPEC.md`.
- Replay, verifiers, and scorecards; see `docs/benchmarks/SPEC.md`.

## Current Architecture

The current evidence layer has session JSONL, Dashboard/Pet history, memory archives, output artifacts, release reports, P4 stability reports, Redis-backed durable sessions/tasks, MySQL memory/evidence/audit sinks, and four-layer tool evidence through `EvidenceStore`. Filesystem remains the local default; Redis/MySQL adapters support multi-instance state, durable queues, task ownership, shared evidence references, identity-aware read guards for session restore, task load/list, and evidence raw/ledger retrieval, plus MySQL-backed tool authorization audit search. Dashboard additionally exposes a local Issue Tracker decision-candidate lookup that ranks issue and confirmed handoff-observation facts for operator review only; it never injects model context or bypasses the P3 gate. Runtime identity now starts at maintained session-producing surfaces, flows through `AgentSession`, and reaches durable session metadata, TaskStore metadata, MySQL long-term memory rows, structured MySQL evidence rows, task-evidence object metadata columns, and tool authorization audit rows. Unsupported backend names fail `ops:health`, contract smoke scans local evidence for schema/privacy regressions, and the P4 synthetic soak lane verifies multi-tenant cost/budget/evidence/alert evidence without real provider calls.

```mermaid
flowchart LR
    subgraph Producers["Producers"]
        Runtime["AgentSession / Runner"]
        Tools["src/tools"]
        Pet["Pet / Dashboard chat"]
        Surfaces["CLI / Feishu / Weixin / Pet / Dashboard Room identity"]
        Roles["role runtimes"]
        Gates["release gates"]
    end

    subgraph Stores["State stores"]
        Logs["logs/sessions"]
        DataSessions["data/sessions"]
        RedisSessions["async RedisSessionStore"]
        SessionLease["renewable session lease"]
        Idempotency["message idempotency"]
        SessionVersion["versioned session envelope"]
        SessionMetadata["session identity metadata"]
        SessionReadGuard["session restore read guard"]
        Chat["data/chat"]
        RoleData["data/engineer-tasks / reviewer-runs / codex-jobs"]
        TaskStore["async filesystem / Redis TaskStore"]
        TaskMetadata["task identity metadata"]
        TaskReadGuard["task load/list read guard"]
        TaskIndex["Redis type index"]
        TaskClaim["token-protected task claim"]
        TaskHeartbeat["CodexJob owner heartbeat"]
        TaskFailover["lease-expiry failover"]
        DurableQueue["durable FIFO queue"]
        QueueWorker["polling worker"]
        QueueRetry["retry visibility / dead-letter"]
        EngineerQueue["opt-in EngineerTask dispatch"]
        QueueOps["bounded status / atomic requeue"]
        DispatchIdentity["deterministic CodexJob identity"]
        Staging["controlled Redis staging"]
        StagingReports["data/staging reports"]
        RawEvidence["data/evidence/tool-results"]
        ToolLedger["data/evidence/tool-ledgers JSONL"]
        TaskCanvas["data/evidence/tool-ledgers Mermaid canvas"]
        EvidenceStore["EvidenceStore filesystem / MySQL adapter"]
        MysqlTaskEvidence["MySQL task evidence objects"]
        MysqlIdentityMetadata["MySQL identity metadata columns"]
        Memory["memory"]
        MysqlMemory["MySQL memory rows"]
        MysqlMemoryIdentity["MySQL memory identity metadata"]
        MysqlEvidence["MySQL evidence rows"]
        MysqlAudit["MySQL tool authorization audit"]
        MysqlQueue["bounded retry queue"]
        Migrations["versioned migrations"]
        StdoutSink["stdout structured log sink"]
        Compose["Redis/MySQL Compose"]
        DDrive["D:/XiaoBaData bind mounts"]
        Output["output"]
        ReleaseReports["data/release-gates"]
        P4Reports["data/p4-stability"]
        BackendConfig["state backend config"]
    end

    subgraph Consumers["Consumers"]
        Restore["session restore"]
        Dashboard["visible replay"]
        Inspector["Inspector analysis"]
        Benchmarks["benchmarks"]
        Tests["tests"]
        ContractSmoke["contract smoke"]
    end

    Surfaces --> Runtime
    Runtime --> Logs
    Runtime --> RawEvidence
    Runtime --> EvidenceStore
    EvidenceStore --> RawEvidence
    EvidenceStore --> ToolLedger
    EvidenceStore --> TaskCanvas
    EvidenceStore --> MysqlTaskEvidence
    MysqlTaskEvidence --> MysqlIdentityMetadata
    Runtime --> ToolLedger
    ToolLedger --> TaskCanvas
    Runtime --> DataSessions
    DataSessions --> SessionMetadata
    SessionMetadata --> SessionReadGuard
    Runtime --> RedisSessions
    RedisSessions --> SessionMetadata
    Runtime --> SessionLease
    Runtime --> Idempotency
    RedisSessions --> SessionVersion
    Runtime --> Memory
    Runtime --> MysqlQueue
    MysqlQueue --> MysqlMemory
    MysqlMemory --> MysqlMemoryIdentity
    MysqlQueue --> MysqlEvidence
    MysqlEvidence --> MysqlIdentityMetadata
    MysqlQueue --> MysqlAudit
    Migrations --> MysqlMemory
    Logs --> StdoutSink
    Logs --> MysqlQueue
    Compose --> RedisSessions
    Compose --> MysqlMemory
    Compose --> DDrive
    Tools --> Output
    Pet --> Chat
    Roles --> RoleData
    Roles --> TaskStore
    TaskStore --> TaskMetadata
    TaskMetadata --> TaskReadGuard
    TaskStore --> TaskIndex
    TaskStore --> TaskClaim
    TaskClaim --> TaskHeartbeat
    TaskHeartbeat --> TaskFailover
    TaskStore --> DurableQueue
    DurableQueue --> QueueWorker
    QueueWorker --> QueueRetry
    Roles --> EngineerQueue
    EngineerQueue --> DurableQueue
    QueueOps --> DurableQueue
    EngineerQueue --> DispatchIdentity
    DurableQueue --> Staging
    Staging --> StagingReports
    Gates --> ReleaseReports
    Gates --> P4Reports
    Runtime --> BackendConfig
    RawEvidence --> Logs
    ToolLedger --> Inspector
    TaskCanvas --> Benchmarks
    RawEvidence --> ContractSmoke
    ToolLedger --> ContractSmoke
    Logs --> Inspector
    Logs --> Benchmarks
    DataSessions --> Restore
    Chat --> Dashboard
    Output --> Benchmarks
    RoleData --> Tests
    ReleaseReports --> Tests
```

## Target Architecture

The target evidence model groups otherwise separate session, tool, cost, artifact, Issue, and quality facts under a stable `runId`. A run reference is an index and authorization dimension; it does not duplicate raw tool payloads. Execution runs and restricted DAG templates use migration-managed MySQL repositories (`xiaoba_execution_runs`, `xiaoba_restricted_dag_templates`) when `XIAOBA_STATE_BACKEND=mysql|hybrid`; local JSON is the development fallback only.

The target is a layered state model: durable session, raw evidence, working trace ledger, provider transcript reference, task canvas, and artifacts/evidence. Each part should have a stable schema, privacy boundary, replay entrypoint, and deployable storage backend. Local files remain the default for CLI/desktop, while production requires asynchronous Redis-backed durable sessions, a per-session distributed lease, idempotent inbound-message handling, version-protected writes, and migration-managed database persistence before a multi-instance runtime starts.

```mermaid
flowchart LR
    subgraph RuntimeFacts["Runtime facts"]
        Identity["runtime identity context"]
        UserTurn["user turn"]
        ToolResult["tool result status"]
        RuntimeEvent["runtime event"]
        Delivery["delivery evidence"]
        ArtifactManifest["artifact manifest"]
        CostEvent["cost / token event"]
        AuditEvent["permission audit event"]
    end

    subgraph EvidenceLayer["State and evidence"]
        Durable["durable session"]
        AsyncStore["async session store"]
        Lease["distributed session lease"]
        Idempotency["message idempotency"]
        Redis["Redis session backend<br/>versioned envelope"]
        Trace["working trace JSONL"]
        RawEvidence["raw evidence store"]
        Ledger["tool-call ledger JSONL"]
        Canvas["task canvas Mermaid/graph"]
        TranscriptRef["provider transcript reference"]
        Memory["memory archive"]
        WriteQueue["bounded evidence queue"]
        Migrations["versioned migrations"]
        Database["database memory/evidence"]
        DurableTasks["async durable task store"]
        RedisTasks["Redis task backend"]
        TaskIndex["type-scoped task index"]
        TaskClaim["task owner lease"]
        Heartbeat["owner heartbeat"]
        Failover["expired-owner failover"]
        Queue["durable pending queue"]
        QueueClaim["atomic next-task claim"]
        Worker["polling worker / heartbeat"]
        QueueOps["bounded status / controlled requeue"]
        DispatchIdentity["deterministic dispatch identity"]
        StagingWorkload["controlled Redis staging workload"]
        StagingReport["structured staging report"]
        CodexCanary["small real-Codex canary"]
        CanaryReport["canary evidence report"]
        Retry["bounded retry / backoff"]
        DeadLetter["dead-letter state"]
        TenantScopedStores["tenant-scoped stores"]
        AuditStore["audit evidence store"]
        CostStore["cost event store"]
        Artifacts["output artifacts"]
        Reports["gate reports"]
        SoakReport["P4 stability soak report"]
    end

    subgraph Gates["Consumers and gates"]
        Restore["restore"]
        Replay["replay"]
        Privacy["privacy scan"]
        Scorecard["scorecard"]
    end

    Identity --> UserTurn
    Identity --> Durable
    Identity --> RawEvidence
    Identity --> AuditEvent
    Identity --> CostEvent
    UserTurn --> Idempotency
    Idempotency --> Lease
    Lease --> Durable
    Durable --> AsyncStore
    AsyncStore --> Redis
    UserTurn --> Trace
    ToolResult --> RawEvidence
    RawEvidence --> Ledger
    Ledger --> Canvas
    Canvas --> TranscriptRef
    ToolResult --> Trace
    ToolResult --> WriteQueue
    WriteQueue --> Database
    RuntimeEvent --> Trace
    Delivery --> Trace
    Delivery --> Artifacts
    ArtifactManifest --> Artifacts
    AuditEvent --> AuditStore
    CostEvent --> CostStore
    Durable --> TenantScopedStores
    RawEvidence --> TenantScopedStores
    AuditStore --> TenantScopedStores
    CostStore --> TenantScopedStores
    Ledger --> Replay
    Canvas --> Replay
    Trace --> Replay
    Durable --> Restore
    TranscriptRef --> Replay
    Memory --> Privacy
    Memory --> WriteQueue
    Migrations --> Database
    DurableTasks --> RedisTasks
    RedisTasks --> TaskIndex
    RedisTasks --> TaskClaim
    TaskClaim --> Heartbeat
    Heartbeat --> Failover
    RedisTasks --> Queue
    Queue --> QueueClaim
    QueueClaim --> Worker
    QueueOps --> Queue
    Worker --> DispatchIdentity
    RedisTasks --> StagingWorkload
    StagingWorkload --> StagingReport
    StagingReport --> Reports
    CostStore --> SoakReport
    AuditStore --> SoakReport
    SoakReport --> Reports
    Queue --> CodexCanary
    CodexCanary --> DispatchIdentity
    CodexCanary --> CanaryReport
    CanaryReport --> Reports
    DispatchIdentity --> Retry
    Worker --> Retry
    Retry --> DeadLetter
    Artifacts --> Privacy
    Reports --> Scorecard
    Replay --> Scorecard
```

## Core Concepts

- Durable session: state needed to restore a conversation or task after process restart.
- Distributed durable session: production mode where session restore state is backed by Redis or another shared store instead of local `data/sessions`.
- Working trace: structured runtime events used for debugging, replay, and issue routing.
- Raw evidence store: redacted tool outputs and content blocks written outside the provider transcript under `data/evidence/tool-results/**`.
- Tool-call ledger: JSONL summaries that record timestamp, node id, operation summary, status, and raw evidence path under `data/evidence/tool-ledgers/**`.
- Tool quality inspection event: a derived, redacted, append-only classification of one structured tool result. It links to the existing ledger/raw evidence reference and may link to an Issue Tracker record; it is not a second raw-output store.
- Task canvas: a Mermaid task graph derived from the ledger so humans and agents can inspect progress without loading raw evidence.
- Provider transcript reference: lightweight summary plus raw/ledger/canvas paths, used instead of repeating full tool output in later model calls.
- Evidence store: the task-evidence storage boundary. Filesystem points at `XIAOBA_EVIDENCE_ROOT`; MySQL uses `mysql://evidence/...` references and stores raw/ledger/canvas objects in `xiaoba_task_evidence_objects`.
- Evidence retrieval: `inspect_evidence` is a read-only local drill-down tool for raw, ledger, canvas, and summary views inside `data/evidence/**`.
- Task-decision candidate lookup: the Dashboard ranks local Issue Tracker titles, descriptions, and decision-bearing activity for an operator query. It returns issue/activity references and existing evidence references only; it is observation-only until P3 evidence, privacy/retention review, identity-scoped storage, and replay verifiers are approved.
- Provider transcript: provider-visible messages, kept protocol-valid and linkable to trace state.

### Tool Quality Inspection Contract (target, P1)

P1 adds a derived event only after the runtime has produced its existing `ToolResult` and evidence references. It does not alter tool execution, provider transcript semantics, authorization decisions, or raw evidence retention.

```ts
interface ToolQualityInspectionEvent {
  id: string;
  schemaVersion: 1;
  occurredAt: string;
  eventKey: string; // stable source result/evidence identity for idempotency
  toolName: string;
  outcome: 'success' | 'failure' | 'blocked' | 'unknown';
  category: 'authorization_denied' | 'invalid_input' | 'timeout_or_unavailable' | 'execution_failure' | 'unknown';
  severity: 'info' | 'warning' | 'high';
  identity: RuntimeIdentityContext;
  evidence: { rawRef?: string; ledgerRef?: string; sessionRef?: string };
  issueId?: string;
  metadata?: Record<string, unknown>; // bounded and redacted
}
```

`eventKey` must prevent duplicate processing. Source arguments, raw output, secrets, and provider transcript content must remain behind their existing redaction and identity-read boundaries.
- Visible history: user-facing Dashboard/Pet history and delivery records.
- Artifact evidence: manifest-style records that prove an artifact was created, updated, or delivered. File delivery additionally emits a `DeliveryReceipt` with a receipt id, surface, attempt time, accepted/failed status, and file hash/size when available. `accepted` means the channel callback accepted the handoff; it is not proof that the recipient opened the file.
- Release evidence: structured outputs under `data/release-gates/**`, `data/p4-stability/**`, and replay run directories.
- Runtime identity context: tenant/workspace/user/agent/session/task/role identity attached to enterprise state, evidence, audit, and cost records. The current baseline is a typed context shared by tool execution, authorization audit evidence, session JSONL, task evidence, SessionStore metadata, TaskStore metadata, and MySQL evidence metadata columns.
- Tenant tool policy: persistent JSON policy loaded from `XIAOBA_TOOL_POLICY_PATH` or `data/policies/tool-rbac.json`, with optional global, tenant, role, user, role-inheritance, user-role assignment, disabled-user, and resource-scoped ABAC rules. Resource ABAC can match tool, action, resource type, sensitivity, resource string, and workspace boundary. Operators can manage tenants, roles, and users through `npm.cmd run policy:tool`, Dashboard can manage them through `/api/policies/tools`, and the example lives at `config/tool-rbac.example.json`.
- Audit evidence: allowed or denied permission decisions with identity, tool, resource scope/type/action/sensitivity, redacted argument summary, policy id, status, and timestamp. MySQL-backed deployments persist these records in `xiaoba_tool_authorization_audit` through migrations `005_tool_authorization_audit.sql` and `006_tool_audit_resource_dimensions.sql`; Dashboard `/api/policies/tools/audit/events` supports pagination, aggregate counts, CSV export, saved query presets, and bounded JSONL fallback.
- Cost event: provider or budget-related metric with identity, model/provider, prompt/completion tokens, estimated prompt tokens, tool-schema savings, evidence-reference savings, estimated USD cost, phase, role, skill, cache-hit metadata, and budget decision. MySQL-backed deployments persist these records in `xiaoba_cost_events` through migration `007_cost_events.sql`; local deployments can use JSONL cost event files under `data/cost/events`. Budget decisions include per-tenant daily token/cost enforcement, per-model/per-turn thresholds, abnormal-turn warnings, pre-provider-call blocking evidence, and optional external webhook delivery through redacted payloads.
- P4 stability soak report: deterministic local JSON/Markdown evidence generated by `scripts/p4-stability-soak.ts`, covering multi-tenant synthetic turns, cost event persistence, budget decisions, evidence-reference savings, alert delivery, and aggregate health metrics without invoking a live model.

## Evidence Contracts

- Session JSONL must remain line-parseable.
- Evidence should not leak credentials, tokens, private hosts, or private paths into release-grade artifacts.
- Tool failures, blocked states, timeouts, and cancels should become structured records.
- Full tool outputs should be retained as raw evidence outside the provider transcript whenever tool evidence recording is enabled.
- Raw evidence persistence must redact common secrets, private hosts, and local user paths before writing local files.
- Provider-visible tool results should prefer evidence references over raw long content; callbacks and durable logs must still be able to link back to raw evidence.
- Tool ledgers and task canvases must be append-friendly, line-parseable or text-renderable, and safe to inspect before drilling into raw evidence.
- Task evidence writes and reads must go through `EvidenceStore` rather than ad hoc filesystem paths.
- Unsupported `XIAOBA_EVIDENCE_BACKEND` values must fail readiness checks. Supported values are `filesystem`, `local`, and `mysql`.
- Evidence retrieval tools must not read outside the configured evidence root and must avoid recursive evidence-reference wrapping of their own retrieved content.
- Contract smoke must scan local `data/evidence/**` when present, require `privacy.redacted=true` on raw evidence, validate raw/ledger identifiers, and fail on common secrets, private hosts, or local user paths.
- Retention cleanup must cover local `data/evidence/**` files, MySQL `xiaoba_task_evidence_objects` rows using `XIAOBA_EVIDENCE_RETENTION_DAYS`, and MySQL `xiaoba_tool_authorization_audit` rows using `XIAOBA_TOOL_AUDIT_RETENTION_DAYS`.
- Enterprise-mode session, task, evidence, memory, audit, and cost records must carry runtime identity context; local CLI compatibility may use an explicit `tenantId=local` fallback.
- Durable session stores may persist identity as filesystem sidecar metadata or Redis envelope metadata without changing the provider transcript payload.
- Durable task stores may persist identity as filesystem sidecar metadata or Redis `:meta` keys without exposing request payloads in queue status.
- MySQL structured evidence, task evidence objects, and tool authorization audit rows must expose identity as queryable nullable columns plus bounded JSON metadata.
- Cost event rows must expose identity, provider/model, event type, role/skill, token usage, savings, estimated cost, and bounded JSON metadata as queryable columns.
- Cross-tenant reads must be denied before raw session, task, memory, or evidence content is returned. Long-term memory markdown frontmatter stores safe identity without cleartext session ids and `MemoryFinalizer.loadSessionMemory` can enforce caller identity.
- Permission decisions must evaluate persistent tenant-backed tool policy before environment allow/deny fallback, expose validated tenant/role/user CRUD surfaces for operators and Dashboard, and produce audit evidence for both allowed and denied high-risk tool actions.
- Dashboard audit query surfaces must return bounded, redacted authorization evidence, support pagination/aggregation/export/presets, and must not expose raw tool arguments beyond the existing `argsPreview` redaction contract.
- Provider usage, prompt estimates, tool-schema savings, evidence-reference savings, and budget decisions must be persisted as cost events. Active budget enforcement must evaluate configured policy before provider calls, record every warning/blocking decision, and stop the provider request when a non-alert-only threshold is exceeded.
- External budget alert delivery must be opt-in, bounded by timeout, redacted, and non-blocking for the runtime turn.
- P4 stability soak must remain deterministic, provider-free, and report-backed. Quick mode must exercise multiple tenants, concurrent turns, cost events, evidence-reference metrics, budget decisions, and redacted alert delivery, then fail when any expected event, alert, report, or duration threshold is missing.
- Multi-instance deployments must not silently rely on local session files when distributed state is required.
- A production message handler must hold one renewable lease for the complete restore, run, and save transaction.
- Duplicate platform message ids must not execute tools or provider calls twice.
- Durable session writes must carry a monotonically increasing version and reject stale writers.
- State backend operations must be asynchronous and bounded by connection and operation timeouts.
- Filesystem execution-run persistence must serialize read-modify-write mutations per resolved state file and replace the visible JSON document atomically; readers must never observe a partially written run catalog.
- Database schemas must be applied by versioned migrations rather than request-path DDL.
- Asynchronous evidence persistence must use a bounded queue with observable drops and an explicit shutdown flush.
- Background task persistence must expose asynchronous operations; Redis-backed task state must not use `deasync` or another event-loop blocking bridge.
- Redis task listing must use maintained type indexes rather than production `KEYS` scans.
- Active background work must hold a token-protected task-owner lease; only the current owner may renew or release it.
- Task-owner leases must expire without heartbeat so another runtime can recover abandoned work.
- Durable queue items must carry explicit state, enqueue order, visibility time, attempt count, and maximum attempts.
- Claiming the next eligible Redis queue item and creating its owner lease must be one atomic operation.
- Failed queue work must either become visible after bounded backoff or enter a terminal dead-letter state after its retry budget is exhausted.
- Queue selection must preserve deterministic FIFO order among currently eligible items so competing workers do not depend on Redis key scan order.
- Queue workers provide at-least-once delivery: handlers must be idempotent because an expired owner can be replaced after an uncertain side effect.
- Queue recovery controls must use atomic backend transitions and reject requeue for pending, running, or completed work.
- Queue status surfaces must be bounded and must not expose persisted task payloads or request text by default.
- External process dispatch must derive its identity before launch so queue recovery can bind to an existing job instead of repeating the side effect.
- Controlled staging must exercise the Redis queue with separate worker processes while keeping real Codex launch disabled by default.
- Staging evidence must cover concurrent unique claims, bounded retry, cancelled-work skipping, expired-owner recovery, terminal queue state, and cleanup.
- Staging reports must be machine-readable, redact task payloads, and fail the lane when a task is missing, duplicated, stranded, or unexpectedly dead-lettered.
- Real-Codex canaries must be separately opt-in, use a bounded number of read-only tasks, and never enable queue mode as a deployment default.
- Canary evidence must bind EngineerTask, queue attempt, CodexJob, Codex session, model output marker, validation result, duration, and report path without storing provider credentials.
- Multi-instance lease and idempotency behavior must be proven by separate Node.js processes against a live Redis service.
- Artifacts and delivery events must be traceable enough for product benchmarks.
- Evaluation artifacts should be reproducible without private local-only state.
