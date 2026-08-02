# State And Evidence PLAN

Status: Active
Last updated: 2026-06-18
Owner: Runtime evidence maintainers

This plan tracks execution status for local state and runtime evidence. Architecture boundaries live in `SPEC.md`.

## Current Status

`logs/sessions/**/*.jsonl` is the main session trace line. `data` stores durable/chat/role work state, `memory` stores long-term context assets, and `output` stores tool and role artifacts. Production state backend readiness is explicit through `XIAOBA_STATE_BACKEND`, `XIAOBA_TASK_BACKEND`, and `ops:health`; the externalization baseline includes asynchronous Redis-backed sessions and tasks, MySQL long-term memory/evidence persistence, stdout structured log export, an opt-in live integration lane, and local Docker Compose services whose persistent data defaults to `D:/XiaoBaData`. P0, P1, P3, and P4 state hardening are active: distributed session leases, message idempotency, version-protected writes, asynchronous durable jobs, token-protected ownership, owner heartbeats, expired-owner recovery, atomic FIFO queue claims, bounded retries, dead-letter state, backend security defaults, migration-managed schemas, and bounded evidence persistence. Tool execution now records redacted raw tool results, JSONL ledgers, Mermaid canvases, sandbox evidence, and authorization audit evidence through an `EvidenceStore` boundary; provider transcripts receive lightweight evidence references instead of full raw output, `clean-logs` has evidence retention, metrics report raw/reference/saved evidence characters, and `contract:smoke` scans local evidence files for privacy/schema failures before release. Filesystem is the default task-evidence backend; `XIAOBA_EVIDENCE_BACKEND=mysql` is implemented as the shared backend through `xiaoba_task_evidence_objects` and `mysql://evidence/...` references. `RuntimeIdentityContext` now starts at CLI/Feishu/Weixin/Pet/Dashboard Room surfaces and reaches SessionStore metadata, TaskStore filesystem/Redis metadata, MySQL long-term memory rows, structured MySQL evidence rows, and MySQL task-evidence object metadata columns.

```mermaid
flowchart LR
    subgraph Done["Done"]
        Logs["session JSONL"]
        Data["data state"]
        Memory["memory archive"]
        Output["output artifacts"]
        Chat["Dashboard/Pet visible history"]
        ReleaseReports["release-gate reports"]
        BackendReadiness["state backend readiness"]
        RetentionCleanup["retention cleanup"]
        SessionInterface["durable session interface"]
        StdoutExport["stdout log export"]
        LiveBackend["opt-in live backend lane"]
        LocalCompose["D-drive local Compose"]
        AsyncTaskStore["async durable task store"]
        RedisTaskStore["Redis task backend"]
        CrossProcess["two-process Redis proof"]
        TaskOwnership["task owner lease"]
        TaskFailover["heartbeat and failover"]
        DurableQueue["durable FIFO queue"]
        QueueWorker["polling worker"]
        QueueRetry["retry and dead-letter"]
        StagingWorkload["controlled Redis staging"]
        RawEvidence["raw tool evidence files"]
        ToolLedger["tool-call ledger JSONL"]
        TaskCanvas["Mermaid task canvas"]
        EvidenceStore["EvidenceStore boundary"]
        MysqlEvidenceStore["MySQL task evidence backend"]
        EvidenceContractGate["evidence contract smoke scan"]
        AuditEvidence["tool authorization audit evidence"]
        SurfaceIdentity["surface identity injection"]
        MysqlMemoryIdentity["MySQL memory identity metadata"]
        SessionIdentityMeta["SessionStore identity metadata"]
        TaskIdentityMeta["TaskStore identity metadata"]
        MysqlIdentityMeta["MySQL identity metadata columns"]
        P4Soak["P4 stability soak reports"]
    end

    subgraph Partial["Partial"]
        ToolStatus["tool status inference"]
        ArtifactEvidence["artifact evidence"]
        Restore["session restore"]
        BenchmarkInput["benchmark input"]
        PrivacyGate["broader privacy/redaction gate"]
        SchemaGate["broader JSONL schema gate"]
        RedisSession["Redis session adapter"]
        DbEvidence["MySQL memory/evidence adapter"]
        AsyncStore["async state API"]
        DistributedLease["distributed session lease"]
        Idempotency["message idempotency"]
        Migrations["database migrations"]
        EvidenceQueue["bounded evidence queue"]
    end

    subgraph Next["Next"]
        TenantIdentity["tenant identity context"]
        AuditTrail["permission audit evidence"]
        CostEvents["cost and token events"]
        StructuredFacts["structured runtime facts"]
        ServiceFixtures["service fixture hardening"]
        DeliveryEvidence["delivery evidence"]
        ContractFixtures["curated contract fixtures"]
        MemoryAudit["memory audit repair workflow"]
    end

    Logs --> BenchmarkInput
    Data --> Restore
    Output --> ArtifactEvidence
    Chat --> DeliveryEvidence
    ToolStatus --> StructuredFacts
    StructuredFacts --> SchemaGate
    StructuredFacts --> PrivacyGate
    SchemaGate --> ContractFixtures
    PrivacyGate --> ContractFixtures
    Memory --> MemoryAudit
    ReleaseReports --> BenchmarkInput
    BackendReadiness --> RedisSession
    BackendReadiness --> DbEvidence
    RetentionCleanup --> PrivacyGate
    SessionInterface --> RedisSession
    StdoutExport --> BenchmarkInput
    RedisSession --> LiveBackend
    DbEvidence --> LiveBackend
    LiveBackend --> ServiceFixtures
    AsyncStore --> DistributedLease
    DistributedLease --> Idempotency
    Migrations --> DbEvidence
    EvidenceQueue --> DbEvidence
    AsyncTaskStore --> RedisTaskStore
    RedisTaskStore --> CrossProcess
    RedisTaskStore --> TaskOwnership
    TaskOwnership --> TaskFailover
    TaskFailover --> DurableQueue
    DurableQueue --> QueueWorker
    QueueWorker --> QueueRetry
    QueueRetry --> StagingWorkload
    Logs --> RawEvidence
    EvidenceStore --> RawEvidence
    EvidenceStore --> ToolLedger
    EvidenceStore --> MysqlEvidenceStore
    EvidenceStore --> AuditEvidence
    SurfaceIdentity --> SessionIdentityMeta
    SurfaceIdentity --> MysqlMemoryIdentity
    RedisSession --> SessionIdentityMeta
    AsyncTaskStore --> TaskIdentityMeta
    MysqlEvidenceStore --> MysqlIdentityMeta
    ToolLedger --> TaskCanvas
    RawEvidence --> EvidenceContractGate
    ToolLedger --> EvidenceContractGate
    EvidenceStore --> TenantIdentity
    TenantIdentity --> AuditTrail
    TenantIdentity --> CostEvents
    CostEvents --> P4Soak
```

## Milestones

0. ExecutionRun correlation contract: native correlation baseline completed. A local redacted run record and checkpoint metadata exist; restricted workflow tool evidence/artifact references and Issue activity carry the same `runId`, while cost/audit MySQL rows now expose indexed `run_id`. Two processes can checkpoint and resume the same run without repeating the completed step.

1. State/Evidence module spec baseline: completed.
2. Session JSONL as main trace input: completed.
3. Dashboard/Pet visible history: partial and implemented for current chat path.
4. Structured tool status and error-code evidence: partial baseline through `ToolResult`.
5. Artifact manifest and delivery evidence: completed baseline for core file delivery. `send_file` now writes an artifact manifest and a redacted `DeliveryReceipt` (attempt id, accepted/failed status, surface, timestamp, file hash and size) into session JSONL; specialized platform delivery ids and recipient-open confirmations remain future work.
6. Privacy/redaction gate for logs/artifacts/scorecards: partial through `contract:smoke` and memory audit.
7. JSONL schema compatibility gate: partial through `contract:smoke`.
8. Long-term memory audit gate: partial through `memory:audit`.
9. Production state backend readiness gate: completed baseline through `XIAOBA_STATE_BACKEND` and `ops:health`; adapter baseline is partial.
10. Retention-based log/data cleanup: completed baseline through `scripts/clean-logs.mjs`; automated scheduling remains deployment-owned.
11. State externalization baseline: completed for durable sessions, durable tasks, memory, and evidence through asynchronous filesystem/Redis adapters, built-in Redis RESP fallback, MySQL long-term memory/evidence persistence, stdout structured log export, environment flags, contract tests, and an opt-in live Redis/MySQL integration lane.
12. Live state backend lane: completed baseline through `scripts/state-backend-integration.mjs`, `npm.cmd run integration:state-backend`, and manual GitHub workflow services for Redis 7 and MySQL 8.4.
13. Local state backend Compose: completed baseline through `compose.state-backends.yml`, D-drive bind mounts, and cross-platform `state-backends:up/down/test` commands with default local integration connection settings.
14. P0 multi-instance consistency and backend hardening: completed and live-verified through asynchronous durable sessions, renewable Redis leases, inbound-message idempotency, optimistic version guards, loopback-only authenticated local state services, production password validation, versioned MySQL migrations, and a bounded retrying persistence queue.
15. P1 distributed runtime proof and durable task state: completed through real two-process Redis lease/idempotency checks, asynchronous filesystem/Redis TaskStore adapters, indexed Redis task listing, cold-start task recovery, graceful shutdown close, and removal of the `deasync` dependency.
16. P3 distributed task ownership and failover: completed and live-verified through token-protected task claims, renewable CodexJob owner heartbeats, owner-only renewal/release, process-loss lease expiry, and cross-process recovery by a new owner.
17. P4 durable queue scheduling: completed and live-verified through deterministic FIFO ordering, atomic Redis next-task claim, reusable heartbeat worker, bounded retry visibility, terminal dead-letter state, abandoned-running recovery, and multi-process worker validation.
18. P5 EngineerTask queue adoption: completed through opt-in queued submission, immediate queued-state persistence, startup worker recovery, cancellation-before-dispatch, idempotent replay after dispatch persistence, and direct-mode compatibility.
19. P6 queue operations and recovery controls: completed through bounded payload-free metadata inspection, aggregate state metrics, atomic requeue limited to retry/dead-letter records, retry-budget reset, and requeue audit counters.
20. P7 deterministic Codex dispatch identity: completed through pre-launch stable job ids, shared-store existing-job recovery, manual duplicate rejection, and kind/cwd binding validation.
21. P8 controlled Redis staging workload: completed. The live lane uses real Redis and separate worker processes to validate concurrent claims, retry, cancellation skipping, lease-expiry recovery, cleanup, and structured reports without launching real Codex by default.
22. P9 small real-Codex canary: in progress. The target lane runs three sequential read-only EngineerTasks through the live Redis queue and local Codex, then verifies stable dispatch identity, session evidence, expected output markers, validation, and bounded duration.
23. Four-layer task evidence memory: shared backend baseline implemented. Tool results now write redacted raw evidence files, tool-call summaries, and Mermaid canvases through `EvidenceStore`; provider-visible transcripts receive summary/path references; `inspect_evidence` can drill into filesystem or MySQL `mysql://evidence/...` references; `inspect_evidence` blocks raw/ledger reads when evidence tenant/workspace identity conflicts with the caller context; `clean-logs` cleans local `data/evidence/**` and MySQL `xiaoba_task_evidence_objects`; metrics report raw/reference/saved evidence characters; `contract:smoke` scans local evidence files for raw/ledger schema and common privacy leaks; `ops:health` rejects unsupported task-evidence backend names; and live MySQL integration verifies the shared task-evidence table. Remaining work is deeper privacy gates for committed benchmark assets and larger-object strategy if MySQL `LONGTEXT` becomes insufficient.
24. Enterprise identity and governance state: completed baseline. `RuntimeIdentityContext` is now a shared typed contract used by CLI/Feishu/Weixin/Pet/Dashboard Room entrypoints, tool execution, authorization audit evidence, session JSONL, task evidence raw/ledger records, durable session metadata, TaskStore metadata, MySQL long-term memory rows, and MySQL evidence metadata columns. AgentSession and SubAgentSession provide a `tenantId=local` fallback from session keys, while explicit tenant/workspace/user/task fields can override it. Cross-tenant read guards now cover `inspect_evidence` raw/ledger retrieval, SessionStore restore, TaskStore load/list, and long-term memory retrieval. Tenant-backed tool RBAC/ABAC now loads persistent JSON policy from `XIAOBA_TOOL_POLICY_PATH` or `data/policies/tool-rbac.json`, evaluates global/tenant/role/user allow-deny rules, user-role assignment, role inheritance, disabled users, and resource-scoped ABAC rules for action/resource type/sensitivity/workspace boundary before env fallback, records matching policy ids and resource dimensions in audit evidence, exposes tenant/role/user policy CRUD through `npm.cmd run policy:tool` plus Dashboard `/api/policies/tools` routes, provides a Dashboard Governance page, persists authorization audit rows into MySQL for long-retention search, pagination, aggregation, CSV export, supports saved report presets, and cleans old audit rows through `clean-logs`.
25. Cost and token event persistence plus budget enforcement: completed P2/P3 baseline. `ConversationRunner` now emits cost events for provider usage, prompt estimates, dynamic tool-schema savings, evidence-reference savings, and budget decisions. `CostEventStore` persists queryable rows to MySQL table `xiaoba_cost_events` through migration `007_cost_events.sql` or local JSONL, supports tenant/workspace/user/provider/model/event/role/skill filters, pagination, aggregate totals, role/skill/model/provider rollups, CSV export, optional `XIAOBA_COST_PRICING_JSON` price estimation, and `clean-logs` retention through `XIAOBA_COST_RETENTION_DAYS`. `CostBudgetPolicy` loads persistent policy from `XIAOBA_COST_BUDGET_POLICY_PATH` or `data/policies/cost-budget.json`, enforces per-tenant daily token/cost limits, per-model/per-turn token/cost limits, and abnormal-turn alerts before provider calls. Dashboard exposes Cost Center event search, alert search, CSV export, budget policy CRUD, report presets, Skill/Role quality rollups, business KPI widgets, and opt-in redacted external alert delivery through `XIAOBA_COST_ALERT_WEBHOOK_URL`. Remaining work is external billing-system integration and provider cache-hit metadata.
26. P4 long stability soak baseline: completed. `scripts/p4-stability-soak.ts` runs deterministic synthetic concurrent turns across multiple tenants, evaluates budget policy, persists cost and evidence-reference events, delivers redacted alerts to a local webhook sink, writes JSON/Markdown reports under `data/p4-stability/**`, and is available through `npm.cmd run p4:stability` plus quick release-gate mode.
27. AgentSession end-to-end filesystem load baseline: completed. `scripts/agent-session-load-benchmark.ts` exercises real AgentSession, ToolManager, session logs, and raw/ledger/canvas evidence through a deterministic Provider Stub. The 2026-08-02 formal run completed 600/600 unique sessions across concurrency 1/4/8/16 with zero duplicate tools and 100% evidence completeness; throughput saturated after concurrency 4 and P95 reached 5.56 seconds at concurrency 16.

## Next Steps

- ExecutionRun and restricted DAG templates are cut over to async MySQL repositories under MySQL/hybrid state configuration; local JSON is development fallback only. `replay:execution-run` proves cross-process pause, human approval, resume, verifier evidence, and terminal success against real MySQL. Write-node registry entries and concurrent ready batches remain blocked.

- Add `runId` as a stable correlation field to new run, checkpoint, Issue activity, cost, artifact, and tool-quality records; preserve existing session/task identity compatibility.

- P1 Tool Quality Control: derive a redacted, idempotent inspection event from the existing `ToolResult` plus EvidenceStore references; begin with deterministic failure categories and append-only local persistence.
- P1 routing: make high-severity findings linkable to the Dashboard Issue Tracker while preserving evidence identity and tenant/workspace guards.
- P3 bounded task-decision memory: a local Issue Tracker candidate-lookup baseline now helps operators inspect relevant issue/activity facts without model-context injection. Keep it observation-only until inspection data demonstrates repeated handoff/search gaps and a retrieval baseline, privacy/retention proposal, identity-scoped storage, and replay verifiers are approved; then reuse existing long-term-memory identity and audit controls.

- Extend cost events with provider cache-hit metadata when a provider exposes it in usage payloads.
- Add richer Dashboard forms for tenant role/user membership and audit preset editing; API and script surfaces are already available.
- Add tenant lifecycle, workspace membership, and SSO/IAM integration if this becomes a hosted multi-tenant service.
- Add external billing-system integration on top of the completed local/MySQL cost and budget policy layer.
- Extend P4 stability from the deterministic synthetic lane to deployment-owned long runs with real Redis/MySQL and live surface traffic once target infrastructure is available.
- Extend structured evidence records into remaining specialized tool paths, especially remaining tool-local error returns and runtime-event/retry-budget paths.
- Add deeper JSONL schema checks for session logs.
- Add privacy scan gates before trace-derived benchmark assets are committed.
- Move `contract:smoke` toward curated fixtures and CI retention.
- Add fixture tests and repair workflow for `memory:audit`.
- Document restore boundaries for durable session versus provider transcript.
- Verify Docker Desktop's WSL disk image location is `D:\DockerData\wsl` on the target workstation so image/container layers also remain off C.
- Keep the built-in RESP client contract narrow; promote a third-party Redis client only if cluster/sentinel/pipeline requirements appear.
- Continue splitting provider transcript reference from durable session restore so Redis stores only the right recovery state.
- Add larger-object strategy if raw evidence grows beyond practical MySQL `LONGTEXT` usage, such as object storage or a shared volume with MySQL metadata.
- Add deeper privacy scan coverage for committed trace-derived benchmark assets and future non-file evidence stores.
- Add deployment scheduling guidance for periodic `npm.cmd run clean-logs`.
- Keep the controlled EngineerTask staging lane in the manual live-backend workflow and compare future reports before enabling queue mode by default.
- Complete the separately opt-in three-case real-Codex canary and retain its payload-redacted report as promotion evidence.

## Owners

- Session logs: `src/core/**`, `logs/sessions/**`
- Tool evidence memory: `src/utils/task-evidence-recorder.ts`, `src/core/conversation-runner.ts`, `data/evidence/**`
- Evidence retrieval tool: `src/tools/inspect-evidence-tool.ts`
- Durable session state: `src/core/message-session-manager.ts`, `src/utils/session-store.ts`, `src/utils/redis-resp-client.ts`, `data/sessions/**`, Redis adapter
- Dashboard/Pet visible history: `src/pet/chat-history-store.ts`, `data/chat/**`
- Role work data: `src/roles/**`, `data/engineer-tasks/**`, `data/reviewer-runs/**`, `data/codex-jobs/**`
- Tool artifacts: `src/tools/**`, `output/**`
- Memory: `src/core/context-compressor.ts`, `src/utils/memory-finalizer.ts`, `src/utils/mysql-state-persistence.ts`, `memory/**`, MySQL adapter
- Structured log export: `src/utils/session-turn-logger.ts`, `src/utils/structured-log-sink.ts`, `src/utils/mysql-state-persistence.ts`
- Live backend integration: `scripts/state-backend-integration.mjs`, `.github/workflows/state-backend-integration.yml`
- Local state backend services: `compose.state-backends.yml`, `scripts/state-backends-up.mjs`, `scripts/state-backends-test.mjs`
- Release reports: `scripts/release-gate.mjs`, `data/release-gates/**`
- Retention cleanup: `scripts/clean-logs.mjs`, `scripts/lib/mysql-tool-audit-retention.mjs`, `logs/**`, `data/release-gates/**`, `data/replay-*`, `data/evidence/**`
- Cost center: `src/utils/cost-event-store.ts`, `src/core/conversation-runner.ts`, `src/dashboard/routes/api.ts`, `dashboard/index.html`, `migrations/mysql/007_cost_events.sql`

## Acceptance Criteria

- Session JSONL remains line-parseable and ingestion-compatible.
- Tool failures, delivery events, and artifacts produce structured evidence.
- Successful or failed `send_file` calls produce a schema-versioned DeliveryReceipt; acceptance means the channel accepted the handoff, not that the recipient opened the file.
- Tool executions produce raw evidence references, JSONL summary ledger entries, and a task canvas when evidence recording is enabled.
- Raw evidence files apply common secret, private host, and local user-path redaction before persistence.
- Private credentials, tokens, private hosts, and private paths are blocked or redacted before release-grade artifacts.
- Benchmark ingestion can consume logs and artifacts without relying on private local-only state.
- When `XIAOBA_REQUIRE_DISTRIBUTED_STATE=true`, `ops:health` fails unless a non-local state backend and required connection settings are configured.
- Live backend integration remains opt-in and must pass Redis PING/SET/GET/DEL plus MySQL schema/write/read/delete checks when enabled.
- Two runtime instances cannot concurrently mutate the same session without one receiving a lease conflict.
- Replaying the same inbound message id returns the existing outcome and does not execute the turn twice.
- A stale durable-session version cannot overwrite a newer version.
- Redis/MySQL operations do not block the Node.js event loop through `deasync`.
- Evidence queue capacity, dropped writes, and shutdown flush behavior are covered by tests.
- New enterprise state writes and session-producing surface turns include tenant/workspace/user/session/task/role identity fields or an explicit documented reason for using the `local` fallback.
- Cross-tenant evidence, task, or session reads are rejected before raw data is returned; memory retrieval must use the same identity guard when a query tool/API is added.
- Tool allow/deny decisions and permission denials are driven by persistent tenant-backed policy when present, fall back to environment policy for compatibility, and are persisted as audit evidence with identity context, tool name, resource scope, policy id, and redacted argument summary.
- MySQL-backed tool authorization audit rows support tenant/user/tool/policy filtering, pagination, aggregate counts, CSV export, and live integration round-trip verification.
- Provider usage and token estimates are persisted as cost events with tenant/user/task/model/role/skill/phase dimensions.
- Budget policy evaluation runs before provider calls, records `budget_decision` warnings/blocks, and blocks non-alert-only tenant/model thresholds before another model request spends tokens.
- External budget alert delivery uses redacted webhook payloads, optional bearer auth, bounded timeout, and must not block runtime turns.
- P4 stability quick mode must pass without provider credentials, produce `report.json` and `report.md`, exercise at least two tenants, and verify provider usage events, evidence-reference events, budget decisions, alert delivery, aggregate metrics, and duration bounds.
- Two independent Node.js processes prove lease exclusion and duplicate-message idempotency against live Redis.
- Redis-backed task persistence supports save/load/list/delete after a fresh store instance without `deasync` or Redis `KEYS`.
- Two runtimes cannot own the same active task concurrently; non-owners cannot renew or release another owner's claim.
- A task whose owner stops heartbeating becomes claimable after its lease expires.
- Two workers claiming the same queue concurrently cannot receive the same item.
- Eligible queue items are selected in deterministic FIFO order.
- Failed items respect their retry delay and enter dead-letter state when maximum attempts are exhausted.
- Polling workers renew ownership while handlers run and stop finalizing work after ownership is lost.
- Queue handlers are documented as idempotent because delivery is at least once across crash recovery.
- Queue status inspection is bounded and omits payloads, results, request text, and claim tokens.
- Manual requeue is atomic across filesystem and Redis backends and only accepts retry/dead-letter records.
- Queued external process dispatch derives a stable job id before launch and can recover the matching job from shared state across processes.
- Controlled staging runs against live Redis with at least two worker processes and does not launch real Codex unless a separate explicit real-Codex lane is selected.
- The staging lane proves each synthetic task reaches exactly one successful terminal completion, retry-once work succeeds on its second attempt, cancelled work is skipped, and an abandoned claim is recovered after lease expiry.
- The staging lane writes a payload-free JSON and Markdown report and removes its temporary Redis records after evaluation.
- The real-Codex canary runs exactly three bounded read-only cases by default, records no prompt text in its report, and fails if any task lacks a Codex job/session, expected marker, passed validation, or completed status.
- Provider-visible transcripts can use evidence references while raw tool output remains available through the referenced raw evidence file.
- Task-evidence recorders and retrieval tools use `EvidenceStore` rather than direct ad hoc filesystem writes/reads.
- Agents can use `inspect_evidence` to inspect raw evidence, JSONL ledger entries, or Mermaid canvases inside `data/evidence/**` without opening arbitrary workspace files.
- `inspect_evidence` can read a configured `XIAOBA_EVIDENCE_ROOT` outside the workspace while still rejecting paths outside that evidence root.
- `inspect_evidence` can read MySQL task evidence references when `XIAOBA_EVIDENCE_BACKEND=mysql`.
- `inspect_evidence` blocks raw and ledger reads when both the caller and evidence carry tenant/workspace identity and the values conflict, without returning the protected evidence payload.
- Evidence retention removes expired local `data/evidence/**` files and MySQL `xiaoba_task_evidence_objects` rows through `XIAOBA_EVIDENCE_RETENTION_DAYS`, and metrics expose raw/reference/saved evidence characters.
- Contract smoke scans local `data/evidence/**` when present, requires raw evidence `privacy.redacted=true`, validates raw/ledger identifiers, and fails on common secrets, private hosts, or local user paths.
- `ops:health` reports the evidence store interface and rejects unsupported `XIAOBA_EVIDENCE_BACKEND` values.
- Live state-backend integration applies the task-evidence MySQL migration and proves shared task-evidence write/read/delete.
- Runtime identity metadata is persisted by SessionStore, TaskStore, MySQL long-term memory rows, structured MySQL evidence, and MySQL task-evidence objects without changing provider transcript payloads.

## Verification Log

- 2026-08-02: Added and ran the AgentSession end-to-end load benchmark. Run `agent-session-load-2026-08-02T02-59-02-402Z-9e24a5f8` produced 600/600 completed sessions, 1,200 Provider Stub calls, 600/600 single tool executions, zero errors, zero duplicates, and 600/600 complete raw/ledger/canvas evidence references. The lane forced local/filesystem state to prevent inherited MySQL mirror configuration from contaminating the measurement.

- 2026-07-25: Added Dashboard Room snapshot persistence at `data/dashboard-room/snapshot.json`; it retains only goal, workspace, and agent descriptors, while planned Room runs use the existing `ExecutionRunStore`. Verification: `tests/dashboard-room-persistence.test.ts` passed with the local backend.

- 2026-07-19: Filesystem `ExecutionRunStore` now protects the full read-modify-write transaction with a process-wide per-file queue and commits `runs.json` through temporary-file rename. Focused concurrency verification preserved all 20 creates across independent store instances and all 20 concurrent updates to one run; the resulting JSON remained parseable.
- 2026-05-30: Added `state-evidence/SPEC.md` and `state-evidence/PLAN.md` as one of the five top-level module specs.
- 2026-05-30: Session runtime saves restorable context to `data/sessions` after each handled turn so IM surfaces can restore after process restart.
- 2026-06-02: Added `scripts/contract-smoke.mjs` and `npm.cmd run contract:smoke` for JSONL/schema/privacy/artifact smoke checks.
- 2026-06-02: Added `scripts/memory-audit.mjs` and `npm.cmd run memory:audit` for long-term memory governance checks.
- 2026-06-05: Rewrote this module docs pair to remove historical mojibake while preserving state/evidence boundaries and next runtime-hardening work.
- 2026-06-05: Session turn logs now prefer structured `ToolResult` status, artifact manifest, and delivery evidence before falling back to compatibility inference. Verification: `npm.cmd run build` passed, `npm.cmd test` passed 214/214, and `npm.cmd run release:gate -- --quick` passed.
- 2026-06-05: `send_text`, `send_file`, `write_file`, and `edit_file` now emit explicit structured evidence from the tool implementation itself, and a dedicated evidence test covers delivery plus artifact manifests. Verification: `npm.cmd run build` passed, targeted evidence/safety/logger/executor tests passed 64/64, full `npm.cmd test` passed 216/216, `npm.cmd run docs:gate` passed 111 checks, and `npm.cmd run release:gate -- --quick` passed with report `data/release-gates/2026-06-05T03-32-29-104Z.json`.
- 2026-06-05: `reviewer_eval_prepare` and `reviewer_module_test` now emit explicit structured artifact evidence for review eval plans, profiles, boundary maps, test matrices, module-test reports, and stdout/stderr logs. Verification: `npm.cmd run build` passed, targeted reviewer/evidence tests passed 70/70, full `npm.cmd test` passed 218/218, `npm.cmd run docs:gate` passed 111 checks, and `npm.cmd run release:gate -- --quick` passed with report `data/release-gates/2026-06-05T04-03-49-118Z.json`.
- 2026-06-05: `codex_job_status` and `engineer_task_status` now emit explicit structured artifact evidence for durable job/task state files, and `codex_session_list` reports structured success status. Verification: `npm.cmd run build` passed, targeted evidence/engineer/role tests passed 74/74, full `npm.cmd test` passed 220/220, `npm.cmd run docs:gate` passed 111 checks, and `npm.cmd run release:gate -- --quick` passed with report `data/release-gates/2026-06-05T04-42-00-060Z.json`.
- 2026-06-05: `run_inspector_batch` and `run_pending_log_batch` now emit explicit structured blocked/success status for AutoDev configuration, subagent boundary, skipped, and processed states. Verification: `npm.cmd run build` passed, targeted evidence/Inspector/role tests passed 71/71, full `npm.cmd test` passed 221/221, `npm.cmd run docs:gate` passed 111 checks, and `npm.cmd run release:gate -- --quick` passed with report `data/release-gates/2026-06-05T05-34-09-389Z.json`.
- 2026-06-05: `inspect_pending_logs` now emits explicit structured blocked/success status for AutoDev configuration, no-pending, background-dispatch, and subagent-dispatch states. Verification: `npm.cmd run build` passed, targeted evidence/Inspector/role tests passed 69/69, full `npm.cmd test` passed 221/221, `npm.cmd run docs:gate` passed 111 checks, and `npm.cmd run release:gate -- --quick` passed with report `data/release-gates/2026-06-05T05-53-56-033Z.json`.
- 2026-06-05: `analyze_log` now emits explicit structured success/blocked/failure status and stable local error codes for input/boundary failures. Verification: `npm.cmd run build` passed, targeted AnalyzeLog/evidence/Inspector/role tests passed 72/72, full `npm.cmd test` passed 223/223, `npm.cmd run docs:gate` passed 111 checks, and `npm.cmd run release:gate -- --quick` passed with report `data/release-gates/2026-06-05T08-00-12-963Z.json`.
- 2026-06-05: Added production state backend configuration contract and `ops:health` readiness checks for local, Redis, MySQL, and hybrid deployment modes. Verification: `npm.cmd run build` passed, targeted state-backend/session/memory/ops tests passed 61/61, full `npm.cmd test` passed 227/227, `npm.cmd run docs:gate` passed 111 checks, and `npm.cmd run release:gate -- --quick` passed with report `data/release-gates/2026-06-05T09-12-27-780Z.json`.
- 2026-06-05: Extended `clean-logs` into retention-based cleanup for session JSONL, legacy runtime logs, release reports, and replay artifacts. Verification: `npm.cmd run build` passed, targeted graceful/clean-logs/ops/state/harness tests passed 65/65, `node scripts/clean-logs.mjs --dry-run` passed, full `npm.cmd test` passed 230/230, `npm.cmd run docs:gate` passed 111 checks, `npm.cmd run ops:health` passed 54 checks, and `npm.cmd run release:gate -- --quick` passed with report `data/release-gates/2026-06-05T09-46-06-598Z.json`.
- 2026-06-05: Added Phase 2 state externalization baseline: `DurableSessionStore` with filesystem and Redis adapter boundary, optional MySQL long-term memory/evidence persistence, stdout structured session-log export, env flags, ops-health adapter checks, and contract tests. Verification: `npm.cmd run build` passed, targeted state/session/logger/mysql tests passed 64/64, full `npm.cmd test` passed 234/234, `npm.cmd run docs:gate` passed 111 checks, `npm.cmd run ops:health` passed 57 checks, and `npm.cmd run release:gate -- --quick` passed with report `data/release-gates/2026-06-05T11-50-56-503Z.json`.
- 2026-06-05: Added opt-in live Redis/MySQL state backend lane through `scripts/state-backend-integration.mjs`, `npm.cmd run integration:state-backend`, docs/ops checks, and `.github/workflows/state-backend-integration.yml` with Redis 7 and MySQL 8.4 services. Verification: default local script mode skipped cleanly, `npm.cmd run build` passed, `npm.cmd run docs:gate` passed 117 checks, `npm.cmd run ops:health` passed 60 checks, and `npm.cmd run release:gate -- --quick` passed with report `data/release-gates/2026-06-05T13-33-20-477Z.json`. Required live mode is intentionally opt-in and was not run without local Redis/MySQL services.
- 2026-06-07: Added local Redis/MySQL Compose services with persistent bind mounts under `D:/XiaoBaData`, cross-platform `state-backends:up/down/test` scripts, local connection defaults, docs/ops checks, and architecture updates. Verification: `docker compose -f compose.state-backends.yml config` resolved both bind mounts to D, script syntax checks passed, `npm.cmd run build` passed, `npm.cmd run docs:gate` passed 120 checks, `npm.cmd run ops:health` passed 66 checks, and `npm.cmd run release:gate -- --quick` passed with report `data/release-gates/2026-06-07T06-18-01-766Z.json`. Live containers remain blocked until the local Docker Desktop service is started and its disk image location is moved to `D:\DockerData\wsl`.
- 2026-06-07: Activated local hybrid deployment settings in the git-ignored `.env` and hardened `ops:health` to load `.env` plus verify a usable Redis client whenever durable sessions use Redis. This initially exposed a missing package-client dependency and directly motivated the built-in RESP fallback below.
- 2026-06-07: Removed the external Redis npm-package blocker by adding a built-in RESP client with optional package-client preference, Redis URL authentication/database support, and TCP contract coverage. Verification: targeted Redis/session/state tests passed 7/7, `npm.cmd run build` passed, and hybrid `npm.cmd run ops:health` passed 67 checks. Live container verification still requires a refreshed Windows login token with Docker API access.
- 2026-06-07: Isolated deterministic release replay/tests from production hybrid state, disabled MySQL/stdout side channels inside gate steps, and made asynchronous MySQL persistence failures non-fatal to the main conversation runtime. Verification: Redis/MySQL/session targeted tests passed 5/5, build passed, hybrid ops health passed 67 checks, and quick release gate passed with report `data/release-gates/2026-06-07T07-02-07-212Z.json`.
- 2026-06-07: Fixed the live integration script initialization order and completed the first workstation-backed hybrid verification against healthy Docker Redis/MySQL services. Redis SELECT/PING/SET/GET/DEL and MySQL schema/memory/evidence round trips passed 8/8. The Codex process still lacks Docker named-pipe access, but direct TCP verification proves the running services and state contracts are healthy.
- 2026-06-07: Completed and live-verified P0 production state hardening. Durable session APIs are fully asynchronous; Redis sessions use renewable leases, inbound-message idempotency, and optimistic version guards; Feishu/Weixin/Pet/Room can propagate stable message ids; MySQL runtime DDL was replaced by versioned migrations; evidence/memory writes use a bounded retry queue with shutdown flush; Compose ports bind to loopback and Redis requires authentication; production config rejects missing/default backend passwords; the runtime image now runs as a non-root user with a healthcheck. Verification: `npm.cmd test` passed 239/239, `npm.cmd run build` passed, `npm.cmd run docs:gate` passed 120 checks, `npm.cmd run ops:health` passed 76 checks, and `npm.cmd run state-backends:test` recreated both authenticated containers and passed all 9 Redis/MySQL migration and round-trip checks.
- 2026-06-08: Completed and live-verified P1 distributed runtime proof and durable task externalization. `TaskStore` is fully asynchronous across SubAgent, EngineerTask, and CodexJob flows; Redis task writes maintain a type-scoped index atomically without `KEYS`; Codex job event persistence is serialized per job; distributed production mode requires `XIAOBA_TASK_BACKEND=redis`; graceful shutdown closes the task backend; and `deasync` plus its type package were removed. Verification: `npm.cmd test` passed 242/242, `npm.cmd run build` passed, `npm.cmd run docs:gate` passed 120 checks, `npm.cmd run ops:health` passed 81 checks, `npm.cmd run state-backends:test` passed 16/16 including separate-process lease conflict, message idempotency, and task save/restore/list/delete, and quick release gate passed with report `data/release-gates/2026-06-08T01-15-58-888Z.json`.
- 2026-06-08: Completed and live-verified P3 distributed task ownership and failover. Filesystem and Redis TaskStore adapters now expose token-protected claim, renew, and release operations; CodexJob workers maintain renewable owner heartbeats and stop work when ownership is lost; stale owners cannot renew or release a replacement claim; and abandoned work becomes claimable after TTL expiry. Verification: `npm.cmd test` passed 244/244, `npm.cmd run build` passed, `npm.cmd run docs:gate` passed 120 checks, `npm.cmd run ops:health` passed 84 checks, `npm.cmd run state-backends:test` passed 19/19 including separate-process task-owner exclusion and lease-expiry failover, and quick release gate passed with report `data/release-gates/2026-06-08T01-48-19-464Z.json`.
- 2026-06-09: Completed and live-verified P4 durable queue scheduling. TaskStore now exposes durable enqueue/claim/complete/fail/list operations; Redis claims select and transition the next eligible FIFO item atomically; expired running work is recovered or dead-lettered; retry visibility and maximum attempts are persisted; and `TaskQueueWorker` provides polling, ownership heartbeat, completion, failure, and graceful stop behavior with at-least-once semantics. Verification: `npm.cmd test` passed 249/249, `npm.cmd run build` passed, `npm.cmd run docs:gate` passed 120 checks, `npm.cmd run ops:health` passed 88 checks, `npm.cmd run state-backends:test` passed 30/30 including two-process unique claims, FIFO, owner-expiry recovery, retry, and dead-letter checks, and quick release gate passed with report `data/release-gates/2026-06-09T01-46-11-108Z.json`; service health timeout is now configurable for loaded CI hosts.
- 2026-06-11: Completed P5 opt-in EngineerTask queue adoption. Queue mode persists the task before returning, starts a worker when EngineerCat tools are registered so restart recovery does not wait for another message, honors queued cancellation, and avoids duplicate Codex dispatch after the durable job id is recorded; direct mode remains the default. Verification: `npm.cmd test` passed 253/253, `npm.cmd run build` passed, `npm.cmd run state-backends:test` passed 30/30, `npm.cmd run docs:gate` passed 120 checks, `npm.cmd run ops:health` passed 89 checks, and quick release gate passed with report `data/release-gates/2026-06-11T01-16-54-022Z.json`.
- 2026-06-11: Completed P6 queue operations and recovery controls. TaskStore now atomically requeues only retry/dead-letter items, clears stale execution state, resets attempts and optional retry budget, and records requeue count/time; EngineerCat exposes bounded payload-free status plus queue-enabled-only requeue tools. Verification: `npm.cmd test` passed 257/257, `npm.cmd run build` passed, `npm.cmd run state-backends:test` passed 32/32 including live Redis dead-letter requeue and fresh claim, `npm.cmd run docs:gate` passed 120 checks, `npm.cmd run ops:health` passed 91 checks, and quick release gate passed with report `data/release-gates/2026-06-11T01-44-24-115Z.json`.
- 2026-06-11: Completed P7 deterministic Codex dispatch identity. EngineerTask derives stable CodexJob ids before queued launch; CodexJob shared state permits internal recovery only when kind/cwd match, and explicit duplicate ids otherwise fail. Verification: `npm.cmd test` passed 259/259, `npm.cmd run build` passed, `npm.cmd run state-backends:test` passed 34/34 including separate-process Redis job persistence/reuse, `npm.cmd run docs:gate` passed 120 checks, `npm.cmd run ops:health` passed 92 checks, and quick release gate passed with report `data/release-gates/2026-06-11T02-27-29-607Z.json`.
- 2026-06-11: Completed P8 controlled Redis staging. Added a synthetic multi-process EngineerTask workload with isolated Redis prefixes, retry-once behavior, cancellation skipping, expired-owner recovery, exactly-once completion checks, payload-free JSON/Markdown reports, cleanup verification, a local Compose wrapper, and a manual CI artifact upload. Verification: live staging passed 12/12 tasks with 4 workers and report `data/staging/engineer-task/staging-2026-06-11T02-45-10-636Z-b28177e2/report.json`; full tests passed 261/261; build passed; Docker-backed state integration passed 34/34; docs gate passed 123 checks; ops health passed 97 checks; and quick release gate passed with report `data/release-gates/2026-06-11T02-58-10-736Z.json`.
- 2026-06-17: Added the first four-layer task evidence memory baseline. `ConversationRunner` records raw tool-result evidence, JSONL ledger entries, and Mermaid canvases through `TaskEvidenceRecorder`; provider-visible tool results now receive summary/path references while callbacks retain raw `ToolResult.content`. Verification: `npm.cmd run build` passed and targeted token/harness/logger tests passed 34/34.
- 2026-06-17: Added `inspect_evidence` as the local retrieval/down-drill tool for four-layer evidence references. It reads only `data/evidence/**` paths, supports raw/ledger/canvas/summary modes, and is excluded from recursive evidence-reference wrapping so agents can actually see retrieved content. Verification: `npm.cmd run build` passed and targeted `tool-evidence` tests passed 9/9 with `--test-force-exit`.
- 2026-06-17: Added production hardening for local four-layer evidence: common secret/path/IP redaction before raw evidence persistence, `clean-logs` retention for `data/evidence/**`, and `MetricsEvidenceRefs` raw/reference/saved character accounting. Verification: `npm.cmd run build` passed and targeted clean-logs/token/tool-evidence tests passed 25/25.
- 2026-06-17: Extended `contract:smoke` to scan local `data/evidence/**` when present. It validates raw evidence privacy markers, raw/ledger identifiers, maximum raw size, and common secret/private-host/local-path leaks while allowing standard redaction placeholders. Verification: `npm.cmd run build` passed and targeted `contract-smoke` tests passed 2/2.
- 2026-06-17: Added the `EvidenceStore` filesystem boundary for task evidence. `TaskEvidenceRecorder` and `inspect_evidence` now share the same evidence-root resolution, references include backend metadata, configured evidence roots outside the workspace are supported, and `ops:health` rejects unsupported evidence backend names. Verification: `npm.cmd run build` passed, `npm.cmd run ops:health` passed 105 checks, and targeted state-backend/token/tool-evidence tests passed 32/32.
- 2026-06-17: Implemented the real shared MySQL task-evidence backend. `XIAOBA_EVIDENCE_BACKEND=mysql` writes raw JSON, ledger JSONL, and canvas text to `xiaoba_task_evidence_objects`; `inspect_evidence` can retrieve `mysql://evidence/...` references; migration `002_task_evidence_store.sql` provisions the table; `ops:health` accepts filesystem/mysql and rejects unsupported backends; and the live Docker-backed state lane verifies the table round trip. Verification: `npm.cmd run build` passed, targeted state-backend/token/tool-evidence/mysql tests passed 37/37, `npm.cmd run ops:health` passed 107 checks, `npm.cmd run docs:gate` passed after doc sync, `npm.cmd run state-backends:test` passed 35 live checks including `mysql_task_evidence_store_roundtrip`, and a direct `MysqlEvidenceStore` class round trip passed against the local Docker MySQL service.
- 2026-06-17: Added MySQL task-evidence retention cleanup. `clean-logs` now uses `XIAOBA_EVIDENCE_RETENTION_DAYS` to dry-run or delete expired `xiaoba_task_evidence_objects` rows when `XIAOBA_EVIDENCE_BACKEND=mysql` or `XIAOBA_CLEAN_MYSQL_EVIDENCE=true`; file cleanup behavior remains unchanged. Verification: `npm.cmd run build` passed, targeted `clean-logs` tests passed 2/2, local dry-run passed, and MySQL dry-run against Docker-backed MySQL passed with `mysql task evidence objects: deleted=0`.
- 2026-06-17: Added the first `RuntimeIdentityContext` baseline. The shared typed identity now feeds tool execution, pre-tool authorization audit evidence, session JSONL, and task evidence raw/ledger records, with local fallback identity for AgentSession and SubAgentSession. Verification: `npm.cmd run build` passed and targeted runtime-identity/authorization/logger/executor/safety/sandbox/SWE-bench tool tests passed.
- 2026-06-18: Extended `RuntimeIdentityContext` into durable storage metadata. SessionStore now saves identity beside filesystem sessions and inside Redis envelopes; TaskStore writes filesystem sidecar metadata and Redis `:meta` keys; MySQL structured evidence and task-evidence objects expose nullable identity columns plus JSON metadata through migration `003_identity_metadata.sql`. Verification: `npm.cmd run build` passed and targeted SessionStore/TaskStore/MySQL state tests passed 18/18.
- 2026-06-18: Extended `RuntimeIdentityContext` into maintained session-producing surfaces. CLI, Feishu, Weixin, Pet, and Dashboard Room derive identity at the adapter boundary and pass it into `AgentSession` so durable session metadata uses real surface facts instead of only fallback session-key facts. Verification: `npm.cmd run build` passed, and targeted runtime identity plus AgentSession log tests passed 8/8 with local state backends.
- 2026-06-18: Added MySQL long-term memory identity metadata. `MemoryFinalizationResult` now carries runtime identity, AgentSession passes it during memory finalization, `xiaoba_long_term_memory` gains tenant/workspace/user/agent/task/role columns plus `metadata_json` through migration `004_memory_identity_metadata.sql`, and the live state backend integration lane verifies memory identity columns. Verification: `npm.cmd run build` passed and targeted MySQL persistence plus memory-finalizer tests passed 10/10.
- 2026-06-18: Added the first cross-tenant evidence read guard. `inspect_evidence` now denies raw and ledger reads when evidence `tenantId` or `workspaceId` conflicts with the caller `ToolExecutionContext`, and returns a blocked result without leaking the protected payload. Verification: `npm.cmd run build` passed and targeted tool-evidence/runtime-identity tests passed 17/17.
- 2026-06-18: Extended cross-tenant read guards into durable sessions and tasks. SessionStore load/restore now accepts caller identity and rejects conflicting stored session metadata; AgentSession passes runtime identity during restore; TaskStore load/list accepts caller identity and rejects or filters filesystem/Redis tasks with conflicting metadata. Verification: `npm.cmd run build` passed and targeted SessionStore/TaskStore/runtime-identity tests passed 22/22.
- 2026-06-20: Added tenant-backed tool RBAC/ABAC policy. Authorization now loads persistent JSON policy from `XIAOBA_TOOL_POLICY_PATH` or `data/policies/tool-rbac.json`, evaluates global/tenant/role/user allow-deny rules plus resource-scoped ABAC rules before environment fallback, records persistent policy ids in audit evidence, and ships an example at `config/tool-rbac.example.json`. Verification: `npm.cmd run build` passed and targeted authorization/executor/runtime-identity tests passed 18/18.
- 2026-06-20: Added policy CRUD/API surfaces. Operators can list, validate, replace, upsert, read, and delete tenant tool policies through `npm.cmd run policy:tool`, and Dashboard can manage the same policy document through `/api/policies/tools` and `/api/policies/tools/tenants/:tenantId`. Verification: `npm.cmd run build` passed and targeted Dashboard policy API plus authorization tests passed 9/9.
- 2026-06-20: Added Dashboard Governance UI and recent authorization audit query. The browser can edit tenant policies through the validated policy API and query bounded recent session JSONL `tool_authorization` events by tenant/user/tool/decision through `/api/policies/tools/audit/events`. Verification: `npm.cmd run build` passed, targeted Dashboard policy API plus authorization tests passed 10/10, and Dashboard inline scripts parsed successfully.
- 2026-06-20: Added MySQL long-retention tool authorization audit. `MysqlStatePersistence` derives `tool_authorization` evidence into `xiaoba_tool_authorization_audit` through migration `005_tool_authorization_audit.sql`; Dashboard audit queries prefer MySQL with `limit`/`offset`, aggregate counts, and CSV export, while JSONL remains the local fallback. Verification: `npm.cmd run build` passed, targeted MySQL persistence/Dashboard policy/authorization tests passed 18/18, and the state-backend integration script now checks `mysql_tool_authorization_audit_roundtrip`.
- 2026-06-20: Completed the enterprise governance baseline gaps. Tool RBAC/ABAC now supports tenant role/user CRUD, user-role assignment, role inheritance, disabled users, action/resource-type/sensitivity/workspace-boundary ABAC, audit resource dimensions through migration `006_tool_audit_resource_dimensions.sql`, audit retention cleanup through `XIAOBA_TOOL_AUDIT_RETENTION_DAYS`, saved audit report presets, and cross-tenant long-term memory retrieval guards without writing cleartext session ids to memory frontmatter. Verification: `npm.cmd run build` passed and targeted authorization, memory, Dashboard policy, and MySQL persistence tests passed 27/27.
- 2026-06-20: Completed P2 Cost Center baseline. Added `xiaoba_cost_events` migration `007_cost_events.sql`, `CostEventStore`, provider/prompt/schema/evidence savings emitters in `ConversationRunner`, Dashboard `/api/cost/events`, Cost Center UI, CSV export, MySQL/local JSONL backends, optional pricing JSON estimation, retention cleanup through `XIAOBA_COST_RETENTION_DAYS`, and live state-backend cost roundtrip checks. Verification: `npm.cmd run build` passed and targeted cost/Dashboard/governance tests passed 18/18.
- 2026-07-18: Added observation-only task-decision candidate lookup at `GET /api/issues/decision-retrieval?query=...`, ranking local Issue Tracker facts and confirmed handoff observations without raw evidence access or AgentSession injection. Added `GET /api/cost/strategy-decisions` to expose immutable tool-schema-selection records as advisory operational data. Verification: `npm.cmd run build` passed; `node --import tsx --test tests/dashboard-issue-tracker-api.test.ts tests/dashboard-cost-api.test.ts` passed.
- 2026-06-20: Added P4 long-stability soak baseline. The new runner validates multi-tenant cost/budget/evidence/alert evidence without a live provider, emits JSON/Markdown reports, and is wired into package scripts, `ops:health`, and release gate summaries. Verification: `npm.cmd run build` passed; `npm.cmd run p4:stability:quick` passed with report `data/p4-stability/p4-stability-2026-06-20T13-29-06-538Z-dfa29f0b/report.json`; targeted `p4-stability-soak` test passed 1/1; `npm.cmd run docs:gate` passed 126 checks; `npm.cmd run ops:health` passed 113 checks; P4-only release gate passed with report `data/release-gates/2026-06-20T13-30-51-206Z.json`. The default quick release gate is blocked before this step by pre-existing `contract:smoke` findings in historical session logs.
- 2026-06-21: Added production startup state readiness guard. `scripts/state-readiness.mjs` checks Redis connectivity, MySQL migration completeness, required state/evidence/audit/cost tables, and `xiaoba_cost_events` round trip; `--fix` applies versioned MySQL migrations; prod Dashboard/Pet/Feishu scripts now run the guard before service launch.

## Risks / Open Questions

- Some historical logs may not contain enough structure to backfill future evidence fields.
- Artifact evidence must avoid committing generated private output while still preserving enough replay metadata.
- The remaining dispatch risk is limited to failures before the CodexJob record is persisted; those failures occur before external process launch and are safe to retry.

## Status Maintenance Rules

- Any change to session log schema, data layout, memory layout, or artifact evidence must update this plan and `SPEC.md`.
- 2026-07-25: Added DeliveryReceipt baseline for file delivery and isolated release-gate contract roots. `send_file` receipts record acceptance/failure, surface, attempt time, file size, and SHA-256 when available; session logs retain a redacted receipt. `release:gate` now runs contract smoke against a temporary isolated log/evidence root so historical local logs cannot block a candidate. Verification: targeted executor/contract tests, build, and docs gate pending this update.
