# AgentPaw PLAN

Status: Active
Last updated: 2026-08-02
Owner: AgentPaw maintainers

This file is the repository-level execution plan for AgentPaw (formerly XiaoBa-CLI). `docs/SPEC.md` defines the architecture and contracts; this plan tracks current status, milestones, next work, owners, acceptance criteria, risks, and verification evidence. Durable modules keep their own `SPEC.md` and `PLAN.md` in sync with this project-level plan.

## Current Status

AgentPaw is a local-first, message-native agent harness. CLI, Feishu, Weixin, Pet, Dashboard, and Electron entrypoints converge on the core runtime; roles and skills provide behavior policy; logs, data, memory, output artifacts, benchmarks, tests, docs gates, and release gates provide evidence and regression feedback. The 2026-08-02 public rebrand changed repository/package/desktop presentation while deliberately retaining `XiaoBa`, `xiaoba`, and `XIAOBA_*` compatibility identifiers.

The project-level documentation source of truth is:

- `docs/SPEC.md`
- `docs/PLAN.md`
- `docs/surfaces/SPEC.md` and `docs/surfaces/PLAN.md`
- `docs/harness/SPEC.md` and `docs/harness/PLAN.md`
- `docs/roles/SPEC.md` and `docs/roles/PLAN.md`
- `docs/skills/SPEC.md` and `docs/skills/PLAN.md`
- `docs/state-evidence/SPEC.md` and `docs/state-evidence/PLAN.md`
- `docs/benchmarks/SPEC.md` and `docs/benchmarks/PLAN.md`
- `docs/tool-governance/SPEC.md` and `docs/tool-governance/PLAN.md`

```mermaid
flowchart LR
    subgraph Done["Done"]
        Governance["spec/plan governance"]
        Roles["roles and role docs"]
        Security["security boundary baseline"]
        Ops["ops and memory health gates"]
        Release["release gate and CI wiring"]
        Replay["smoke and AgentSession replay"]
        Product["product benchmark: 21 cases"]
        ProcessStability["process stability assets"]
        StateBackendContract["state backend contract"]
        LiveStateBackend["state backend integration lane"]
        DurableJobs["async Redis durable jobs"]
        DistributedProof["two-process Redis proof"]
        TaskOwnership["P3 task ownership and failover"]
        DurableQueue["P4 durable task queue kernel"]
        EngineerQueue["P5 opt-in EngineerTask queue"]
        QueueOpsDone["P6 queue operations and recovery"]
        DispatchIdentityDone["P7 deterministic Codex dispatch"]
        StagingDone["P8 controlled Redis staging"]
        CanaryNext["P9 real-Codex canary"]
        CostCenterDone["P2 cost center enforcement"]
        DashboardCostPolicy["P3 cost policy console"]
        DashboardCostReports["P3 cost reports + quality"]
        P4LongStability["P4 long stability soak"]
        SkillRegistryDone["Skill Factory P0 registry"]
        SkillFactoryEvalDone["Skill Factory P1-P5 eval/release/metrics/improve"]
    end

    subgraph Partial["Partial"]
        Evidence["structured evidence model"]
        TokenEfficiency["token efficiency measurement"]
        FourLayerEvidence["four-layer task evidence memory"]
        DashboardPet["Dashboard/Pet product workflows"]
        Memory["explicit long-term memory recall"]
        StateExternalization["state externalization adapters"]
    end

    subgraph Next["Next"]
        DockerSandbox["Docker tool sandbox"]
        TenantGovernance["tenant identity + RBAC audit"]
        SkillFactoryUi["Skill Factory UI polish"]
        DeeperE2E["deeper product E2E"]
        StructuredToolResult["structured ToolResult evidence"]
        TokenBaseline["fresh token baseline"]
        DocsCleanup["remaining docs cleanup"]
        ToolQualityP1["P1 tool-call inspection + issue routing"]
        TaskMemoryP3["P3 bounded task-decision memory"]
    end

    Governance --> Release
    Roles --> Product
    Security --> Release
    Ops --> Release
    Ops --> ProcessStability
    Replay --> Product
    Product --> DeeperE2E
    Evidence --> StructuredToolResult
    Evidence --> FourLayerEvidence
    FourLayerEvidence --> TokenBaseline
    TokenEfficiency --> TokenBaseline
    DashboardPet --> DeeperE2E
    Memory --> StructuredToolResult
    DurableJobs --> StructuredToolResult
    TaskOwnership --> DurableQueue
    DurableQueue --> EngineerQueue
    EngineerQueue --> QueueOpsDone
    QueueOpsDone --> DispatchIdentityDone
    DispatchIdentityDone --> StagingDone
    StagingDone --> CanaryNext
    Security --> DockerSandbox
    StateExternalization --> TenantGovernance
    TokenEfficiency --> CostCenterDone
    CostCenterDone --> DashboardCostPolicy
    DashboardCostPolicy --> DashboardCostReports
    DashboardCostReports --> P4LongStability
    Roles --> SkillRegistryDone
    SkillRegistryDone --> SkillFactoryEvalDone
    SkillFactoryEvalDone --> SkillFactoryUi
    Governance --> DocsCleanup
    Evidence --> ToolQualityP1
    ToolQualityP1 --> TaskMemoryP3
```

Completed or release-grade:

- Project and module spec/plan governance exists and is checked by `npm run docs:gate`.
- Security, Bench, Ops, Memory, Engineer, Reviewer, Inspector, Researcher roles have durable role docs.
- Dashboard/Pet token and status baselines exist; non-loopback Dashboard requires an auth token.
- `ops:health`, `memory:audit`, `contract:smoke`, smoke replay, AgentSession replay, and product replay are wired into release gates.
- Production process stability baseline exists through Dockerfile, PM2 ecosystem config, V8 memory-limited production scripts, graceful shutdown coordination, and retention-based `clean-logs`.
- Production state externalization baseline exists through a durable session store interface, Redis session adapter boundary, MySQL memory/evidence persistence path, stdout structured log export, an opt-in live Redis/MySQL integration lane, and D-drive-backed local Compose services.
- Durable SubAgent, EngineerTask, and CodexJob state now uses one asynchronous filesystem/Redis TaskStore contract; production distributed mode requires Redis task state.
- Separate Node.js processes verify Redis session lease exclusion, inbound-message idempotency, and durable task cold-start recovery.
- Token-protected task claims, CodexJob owner heartbeats, owner-only release, and lease-expiry failover prevent two runtime instances from owning the same active job.
- Provider requests now use conservative task-aware tool schemas while the executor retains the complete registered catalog; session metrics record full, selected, and avoided tool-definition estimates.
- EngineerCat now uses a bounded provider-visible role contract, with separate base/behavior/runtime prompt accounting and a regression budget that keeps architecture history out of every model request.
- SWE-bench reviews now choose a 6/8/12-turn budget from patch complexity, compact and deduplicate only provider-visible evidence, and emit pass-tagged metrics for primary/review/correction cost attribution.
- SWE-bench no-patch recovery now starts from a bounded plan and inspected source context, enters edit-first mode immediately, rejects no-op edits and auxiliary inspection scripts, and assigns small destructive data/migration patches to the high-risk review budget.
- SWE-bench correction now starts edit-first from an independent plan plus current source context; final review receives bounded validation output and deterministic coverage facts for every named public setting, API, class, function, and template tag.
- SWE-bench candidate submission now applies deterministic semantic gates after both review stages and at export: destructive migration edits need successful focused validation, defensive optional-attribute guards cannot be removed, and shared public contracts cannot be implemented only in downstream adapters. Correction receives bounded reviewer-inspected source evidence.
- SWE-bench primary passes now receive a persisted, ranked AST repository map and framework-aware validation guide; three consecutive shell failures require an explicit strategy reflection; opt-in candidate counts up to three use isolated workspaces and deterministic selection without bypassing review or quality gates.
- Tool execution now has a four-layer evidence-memory baseline: raw tool output files, JSONL tool-call ledgers, Mermaid task canvases, and provider-visible evidence references.
- Four-layer evidence now has production hardening: redacted raw evidence, `inspect_evidence` retrieval, local/MySQL retention cleanup, and raw/reference/saved character metrics.
- Enterprise platform hardening priority is now narrowed to four highest-leverage tracks: Docker tool sandbox, tenant identity plus RBAC/audit, cost center plus skill quality metrics, and tenant/global Skill Factory.
- Docker tool sandbox has its first opt-in runtime baseline: `execute_shell` can run through a constrained `docker run` profile with network-off default, workspace bind mount, resource limits, timeout, and structured sandbox evidence.
- Tenant identity plus RBAC/audit has its enterprise governance baseline: tool execution passes through a pre-tool authorization hook, supports persistent tenant-backed RBAC/ABAC policy with environment fallback, exposes tenant/role/user policy CRUD through Dashboard API, `policy:tool`, and a Dashboard Governance page, blocks denied tools before side effects, records identity-aware audit evidence with resource action/type/sensitivity dimensions, persists long-retention MySQL authorization audit rows with pagination/aggregation/presets/CSV export, supports audit retention cleanup, and prevents cross-tenant `inspect_evidence` raw/ledger, SessionStore restore, TaskStore load/list, and long-term memory reads when identity conflicts.
- Cost center plus skill-quality metrics has its completed P2 enforcement baseline: provider usage, prompt estimates, tool-schema savings, evidence-reference savings, and budget decisions emit queryable CostEvents with tenant/workspace/user/provider/model/role/skill dimensions, optional price estimation, MySQL/local JSONL persistence, retention cleanup, per-tenant daily token/cost thresholds, per-model or per-turn token/cost thresholds, abnormal-turn alerts, and pre-provider-call blocking when a non-alert-only policy is exceeded.
- Dashboard P3 cost governance now includes operator-facing budget policy CRUD, budget alert inspection, reusable cost report presets, Skill/Role quality rollups, business KPI widgets, and opt-in external alert webhook delivery for token totals, estimated cost, provider-call counts, average tokens per provider call, budget warning/block counts, top role/skill/provider/model labels, and redacted alert payloads.
- P4 long-stability baseline now has a repeatable synthetic soak lane: `npm.cmd run p4:stability` drives multi-tenant concurrent turns through cost events, budget decisions, evidence-reference savings, and redacted alert delivery without calling a real model; quick mode is wired into `ops:health` and release gate summaries and writes JSON/Markdown reports under `data/p4-stability/**`.
- Skill Factory P0-P5 baseline is implemented: `docs/skills` defines the lifecycle, `config/skill-package.schema.json` defines package metadata, `SkillRegistry` scans base and role skills with legacy fallback, `skill:eval` turns skills into measurable scorecards, `skill:release` gates publish/rollback/deprecate state, `skill:metrics` reports quality events, `skill:improve` writes non-published improvement drafts, and Dashboard exposes `/api/skill-factory/*`.
- `RuntimeIdentityContext` now provides the shared identity contract for CLI/Feishu/Weixin/Pet/Dashboard Room entrypoints, tool execution, authorization audit evidence, session JSONL, task evidence raw/ledger records, SessionStore metadata, TaskStore metadata, MySQL long-term memory rows, and MySQL evidence metadata columns, with `tenantId=local` fallback for AgentSession/SubAgentSession.
- SWE-bench validation now distinguishes trusted tests/static checks from probes and inspection, interprets explicit failure output even when a process exits zero, excludes policy blocks from reflection streaks, and prevents model acceptance from overriding unresolved latest-generation validation or import/collection failures.
- SWE-bench M20 now isolates Python imports per candidate workspace, rejects editable installs and masked test commands, distinguishes tracked repository tests from agent-authored probes, verifies output workspace provenance, and blocks recovery when neither primary evidence nor the repository map can supply owning-source context.
- SWE-bench M21 is implemented and repository-verified: supporting probes are non-blocking, correction snapshots and rolls back degraded candidates, plan-derived owning-source context is injected before edit-first execution, Django source checkouts require their repository runner, migration conflicts require existing-target scenario evidence, and untracked candidate artifacts are removed after evidence capture.
- SWE-bench M22 is implemented and repository-verified: optional-attribute gates are attribute-specific, Git diff prefixes are normalized, inspection pipelines cannot create masked-validation blockers, correction plans are preflighted and may be replanned once toward shared owners or visible migration behavior, and late scenario probes/static compile checks remain available.
- SWE-bench M23 is implemented and repository-verified after a live 0/2 completed pilot exposed mixed runtime-policy versions and two source patches submitted without trusted validation. Generation now uses immutable run fingerprints, non-empty submissions require a passing trusted test, closing turns reserve validation and a tool-free response, the orchestrator can derive focused Django validation from inspected tests, and optional-attribute analysis covers resulting-hunk context.
- SWE-bench M24 is implemented and repository-verified after a live 0/3 empty-patch pilot. Source-to-test validation now falls back from inspected Django source files, shell validation masking is quote-aware, and SCRIPT_NAME/static/media recovery is locked to shared storage/settings owners instead of downstream template-only rewrites.
- SWE-bench M25 is implemented locally after the M24 regression run generated two patches, one empty patch, and 0/3 official resolutions. Permission-deleting migration conflict fixes, circular top-level storage URL imports, and broad unrelated storage rewrites are deterministic blockers; pilot generation can opt into official regression feedback from a prior run; reports classify official Harness errors separately from model patch failures.
- SWE-bench M26 is implemented locally after the M25 regression run still resolved 0/3. SCRIPT_NAME/static/media fixes now require prefix access owner coverage instead of storage-only edits, inspected `django/templatetags/static.py` derives `settings_tests.tests`, later passing Django runner evidence clears earlier generic-pytest attempts, and regression feedback carries hidden-test owner hints.
- SWE-bench M27 is implemented and repository-verified after the M26 regression run resolved `django__django-11422` but left `django__django-11283` as a Harness error and `django__django-11564` empty. Whole-model proxy-permission migration skips are now deterministic blockers, recovery prompts require per-codename migration handling, and a source-shape-checked deterministic fallback now applies the `django/conf/__init__.py` settings access fix for SCRIPT_NAME + STATIC_URL/MEDIA_URL when model recovery leaves no patch. The local Harness fallback builds missing Django env/instance layers from the official test spec when prebuilt instance images are unavailable; a rerun resolved 11283, and the updated 11564 settings-owner prediction is pending official rerun.
- The durable queue kernel provides FIFO enqueue/claim, atomic Redis worker ownership, retry visibility, dead-letter state, abandoned-work recovery, and a reusable heartbeat worker.
- EngineerTask submission can opt into durable queued dispatch while local/direct execution remains the default; queue workers start with EngineerCat role registration for restart recovery, and queued cancellation plus idempotent replay are covered by tests.
- EngineerCat now exposes bounded payload-free queue status and an atomic, queue-enabled-only requeue control for retry/dead-letter records.
- Queued EngineerTask starts now derive stable CodexJob ids before launch and recover matching shared-store jobs across process restarts instead of duplicating Codex execution.
- Controlled staging now exercises the live Redis queue with separate synthetic worker processes, retry, cancellation skipping, lease-expiry recovery, cleanup, and payload-free reports without launching real Codex.
- CI runs quick/full release gates and uploads release reports.
- Product benchmark has 21 cases, including CLI, AgentSession, role fixtures, Reviewer/Inspector tool execution, real CLI E2E, Dashboard/Pet service E2E, baseline diff, fixed baselines, manual baseline-refresh workflow, and readable product reports.

Partially completed:

- Structured runtime evidence exists through logs, replay traces, scorecards, reports, first-class `ToolResult` evidence fields, and explicit evidence from core file/delivery tools plus key ReviewerCat, CodexJob, EngineerTask, Inspector batch tools, Inspector pending-log dispatch, and Inspector log-analysis boundaries; some remaining specialized tools still depend on compatibility inference.
- Dashboard/Pet have service-level product E2E coverage; deeper user-visible Dashboard/Pet workflows remain future work.
- Long-term memory storage is conservative and on-demand, with optional MySQL persistence; explicit product UX for recall remains limited.
- Background job/subagent durability shares one asynchronous persistence model; EngineerTask is the first opt-in role path using the durable queue, while other role paths still use their existing execution model.

Not complete:

- Complete adoption of structured `ToolResult` and outbound delivery evidence across every role-specific and specialized tool path.
- Final provider transcript versus durable session split.
- Deeper Dashboard/Pet product E2E beyond status endpoints.
- Docker-based tool execution sandbox with physical separation from the agent process.
- Tenant-scoped identity propagation and enterprise RBAC/ABAC audit enforcement across sessions, tasks, evidence, memory, cost, and tools.
- Token cache-hit metadata and target-system-specific alert connectors beyond the current generic webhook contract.
- Tenant/global Skill Factory beyond the baseline: rich Dashboard visual editing, runtime activation version metrics, provider-backed replay cases, score/cost regression baselines, and tenant-scoped active pointers.

## Milestones

1. M0 - Spec/plan governance baseline: completed for root docs, top-level module docs, role docs, benchmark docs, and docs gate.
2. M1 - Permission and control-plane security boundary: completed baseline for path/.env safety, Dashboard token requirements, skill install trust checks, and non-loopback Dashboard protection.
3. M2 - Release readiness baseline: completed through docs gate, ops health, contract smoke, replay gates, build, release reports, CI quick/full gates, and release workflow preflight.
4. M3 - Replay and product evaluation: completed baseline through smoke replay, AgentSession replay, and 21-case product benchmark with quick/full/nightly lanes.
5. M4 - Product benchmark hardening: completed for fixed baselines, baseline diff, manual baseline refresh workflow, readable reports, real CLI E2E, Dashboard/Pet service E2E, role snapshots, and Reviewer/Inspector tool execution fixtures.
6. M5 - Ops and memory governance: partial through `ops:health`, `ops:health -- --services`, `memory:audit`, production process stability checks, and retention cleanup.
7. M6 - Structured evidence and durable runtime state: partial through externalization adapter baseline and opt-in live backend validation; deeper transcript separation remains.
8. M7 - Durable role dispatch adoption: completed baseline through opt-in EngineerTask queue submission and worker recovery; operations visibility and deterministic dispatch identity remain.
9. M8 - Queue operations and recovery: completed through bounded status, aggregate counts, atomic controlled requeue, retry-budget reset, and requeue audit metadata.
10. M9 - Deterministic external dispatch identity: completed for queued EngineerTask-to-CodexJob launch and cross-process recovery.
11. M10 - Controlled Redis staging: completed through real multi-process queue load, retry, cancellation skipping, expired-owner recovery, cleanup, and structured evidence.
12. M11 - Small real-Codex canary: in progress for three bounded read-only tasks through the live Redis queue and local Codex.
13. M12 - Real channel validation: completed with a provider-free Feishu WebSocket challenge/acknowledgement canary and passing external round-trip evidence.
14. M13 - Docker tool sandbox: started. `execute_shell` supports an opt-in Docker sandbox profile with workspace mount, network policy, CPU/memory/time limits, timeout, and sandbox evidence; remaining work is authorization integration, file-mutating tool coverage, and live Docker smoke validation.
15. M14 - Tenant identity and RBAC/audit: started. `RuntimeIdentityContext` is now a shared typed contract for CLI/Feishu/Weixin/Pet/Dashboard Room entrypoints, tool execution, authorization audit, session JSONL, task evidence raw/ledger records, SessionStore metadata, TaskStore metadata, MySQL long-term memory rows, and MySQL evidence metadata columns. `ToolManager` plus `AgentToolExecutor` enforce a pre-tool authorization hook with allowed/denied audit evidence, persistent tenant-backed RBAC/ABAC policy, environment fallback, Dashboard policy API routes, the `policy:tool` operator script, a Dashboard Governance page, and MySQL-backed authorization audit search with pagination, aggregation, and CSV export, while `inspect_evidence`, SessionStore, and TaskStore block cross-tenant reads when identity conflicts. Remaining work is memory query guards plus audit retention/report presets.
16. M15 - Cost center and skill quality observability: completed P2/P3 baseline. Provider/token/cost events, inference turns, phase/role/skill dimensions, budget decisions, per-tenant daily budgets, model/per-turn thresholds, abnormal-turn alerts, pre-provider-call blocking, Dashboard budget policy CRUD, alert inspection, CSV export, report presets, Skill/Role quality rollups, business KPI widgets, and opt-in external alert webhook delivery are implemented. Remaining work is cache-hit-specific provider metadata where providers expose it and target-system-specific alert connectors.
17. M16 - Tenant/global Skill Factory: completed baseline. Skill registry, deterministic Skill Eval scorecards, publish/rollback/deprecate state, metrics, improvement drafts, and Dashboard API routes are implemented. Remaining work is rich UI, runtime version attribution, provider-backed replay cases, regression baselines, and tenant-scoped active pointers.
18. M17 - P4 long stability and soak gates: completed baseline. `scripts/p4-stability-soak.ts` provides a deterministic, provider-free, multi-tenant stability lane for cost/budget/evidence/alert paths, produces machine-readable reports, has a targeted regression test, and is included in quick release gate summaries.
19. M18 - Skill Factory P0 registry: completed baseline. `docs/skills`, `SkillRegistry`, `skill.json` schema, `skill:list`, and `skill:audit` provide the first governed asset inventory while preserving legacy `SKILL.md` loading.
20. M19 - Skill Factory P1-P5 measurable asset loop: completed baseline. `benchmarks/skills`, `skill:eval`, scorecards, `skill:release`, `skill:metrics`, `skill:improve`, and Dashboard API routes make skills evaluable, publish-gated, observable, and improvable.
21. M20 - Test lanes and state readiness guard: completed baseline. `scripts/run-tests.mjs` now supports per-file timeout diagnostics plus `fast`, `dashboard`, `state`, `swebench`, and `e2e` lanes; `scripts/state-readiness.mjs` checks Redis, MySQL migrations, required state/evidence/audit/cost tables, and Cost schema round trips before production startup and can apply MySQL migrations with `--fix`.
22. M21 - Unified execution and limited workflow kernel: checkpoint/replay gate completed. Local durable `ExecutionRun` records, Room run identity, Issue-stage execution routes, workflow-eligible read-only tool metadata, native MySQL `run_id` cost/audit indexes, and a restricted ordered executor are covered by tests. `replay:execution-run` proves two-process checkpoint then resume without repeating the completed step. The next increment adds persisted read-only DAG templates and a human approval gate; write steps and concurrent ready batches remain blocked pending explicit approval plus durable idempotent-recovery evidence.
23. M22 - Evidence-aware staged context compression: bounded same-mode canary approved. The capsule covers all pre-request history, binds facts to task/source anchors, and resolves open items as active/completed/replaced. Three consecutive `deepseek-v4-pro` non-thinking runs passed every quality, token, and latency gate. Runtime policy allows explicit canary enablement only for the validated profile and fails closed for thinking mode, other models/endpoints, or backup providers.
24. M23 - Million-context trigger policy: completed. Known million-context models resolve their registered capacity, million profiles use 200K/400K optimization triggers plus a 92% capacity hard gate and 32K reserve, oversized payloads are bounded independent of window utilization, explicit overrides remain authoritative, and unknown models stay on conservative defaults. Focused regressions passed 40/40, build passed, and docs gate passed 141/141.
25. M24 - Conditional million-window semantic gate: completed. At 400K, semantic migration requires at least 15% repeated eligible transcript content, an explicit completed phase/checkpoint boundary, or at least two lifecycle-terminal items; without a signal it waits until 800K. Signal scanning is lazy, the existing 92% hard gate and Provider release boundary remain unchanged, focused regressions passed 43/43, build passed, and docs gate passed 141/141.

## Next Steps

- Complete M21 in order: Room run/checkpoint baseline, Issue-stage dispatch projection, tool workflow metadata, then a restricted execution engine. Do not introduce visual DAG editing or model-authored UI execution before those contracts have replay and authorization evidence.
- Start the M21 restricted DAG increment only for user-authored, read-only tool nodes after checkpoint/replay proof. Persist templates and pause at human approval gates before considering ready-batch concurrency. Keep write/external nodes, model-authored graph mutation, and generative UI outside this increment.

- Execute Tool Quality Control P1: normalize existing `ToolResult`/evidence-ledger facts into append-only inspection events, classify only deterministic failure categories, and route actionable findings into the existing Issue Tracker without changing tool execution semantics.
- Keep P2 quality scoring advisory-only until P1 emits real, reviewable findings; scorecards must not automatically retry, alter tool parameters, or mutate policy.
- Begin P3 task-decision memory only after P1/P2 show a concrete handoff or retrieval gap. Reuse the existing memory/evidence boundary; do not introduce a separate vector store or automatic deletion policy.
- Run the approved `deepseek-v4-nonthinking` profile as a bounded canary with explicit enablement and monitor drift. Expanding to thinking mode, another Provider/model, or backup failover requires its own three-run gate; keep the legacy policy available through `XIAOBA_CONTEXT_COMPRESSION_POLICY=legacy`.

- Continue M13 with a live Docker smoke test and a pre-tool authorization hook before expanding sandboxing beyond `execute_shell`.
- Continue M14 by adding guarded memory query APIs/tools plus audit retention cleanup and saved report presets.
- Extend M15 with cache-hit-specific provider metadata and custom downstream alert connectors only when a target system needs a non-generic webhook payload; active budget enforcement and P3 cost governance are complete at baseline level.
- Extend M17 from synthetic soak to deployment-specific long runs only when a real target environment is available; keep the quick synthetic lane in default release gates.
- Start M16 by defining the skill registry schema and release lifecycle while keeping existing repo-local skills as the default source.
- Continue M18/P1 by adding `benchmarks/skills` and a minimal `skill:eval` runner before implementing publish/rollback.
- Keep queue mode opt-in until repeated staging evidence and a separate small real-Codex canary justify deployment-specific promotion.
- Finish the three-case real-Codex canary, review its task/job/session evidence, and keep queue mode opt-in after the first pass.
- Add deeper Dashboard/Pet user-visible product E2E after service status E2E stays deterministic in nightly.
- Promote any nightly product case to `full` only after it remains deterministic and fast across repeated local/nightly runs.
- Continue promoting role-specific and specialized tool outputs from text-derived compatibility inference to explicit runtime facts.
- Split provider transcript, working trace, and durable session persistence so replay and crash recovery share one evidence model.
- Extend evidence retrieval/down-drill beyond local files once Redis/MySQL or object-storage evidence backends are introduced.
- Verify Docker Desktop's WSL disk image location points to `D:\DockerData\wsl`; Compose already pins Redis/MySQL persistent data to `D:\XiaoBaData`.
- Add an explicit long-term memory recall command/tool if product UX needs memory lookup beyond lifecycle extraction.
- Keep monitoring CI runtime and artifact retention after product benchmark growth.
- Continue hardening graceful shutdown toward per-session drain metrics and runtime event evidence.
- Run a fresh unseen three-case coding cohort and compare prompt-token categories before tuning role prompts or phase budgets.
- Keep full-test runs on the lane-aware runner so hangs identify the current test file; use `npm.cmd run test:lanes` to inspect coverage and `npm.cmd run test:e2e` for long-running external-condition tests.
- Run `npm.cmd run state:readiness` before promoting any Redis/MySQL/Cost-backed deployment; use `npm.cmd run state:readiness -- --fix` after starting local state services to apply missing MySQL migrations.

## Owners

- Runtime harness: `src/core/**`
- Surfaces: `src/commands/**`, `src/feishu/**`, `src/weixin/**`, `src/pet/**`, `src/dashboard/**`, `electron/**`, `dashboard/**`
- Provider adapters: `src/providers/**`
- Tool boundary: `src/tools/**`, `src/types/tool.ts`
- Roles: `roles/**`, `src/roles/**`
- Skills: `skills/**`, `src/skills/**`
- Evaluation: `benchmarks/**`, `tests/**`, `scripts/replay-*.mjs`, `scripts/replay-*.ts`
- Release and docs governance: `docs/**`, `.github/workflows/**`, `scripts/docs-gate.mjs`, `scripts/release-gate.mjs`
- Process stability: `Dockerfile`, `ecosystem.config.js`, `src/utils/graceful-shutdown.ts`, `scripts/clean-logs.mjs`
- State externalization: `src/utils/session-store.ts`, `src/utils/mysql-state-persistence.ts`, `src/utils/structured-log-sink.ts`, `src/utils/state-backend-config.ts`
- Four-layer evidence memory: `src/utils/task-evidence-recorder.ts`, `src/core/conversation-runner.ts`, `data/evidence/**`
- Evidence retrieval/down-drill: `src/tools/inspect-evidence-tool.ts`
- Durable task externalization: `src/utils/task-store.ts`, `src/core/sub-agent-manager.ts`, EngineerTask and CodexJob runtimes
- Live state backend lane: `scripts/state-backend-integration.mjs`, `.github/workflows/state-backend-integration.yml`
- Local state services: `compose.state-backends.yml`, `scripts/state-backends-up.mjs`
- Docker tool sandbox: future `src/tools/sandbox/**`, `Dockerfile`, Compose/runtime profile docs, shell/file tool adapters
- Tenant and permission governance: future identity context in `src/core/**`, `src/utils/session-store.ts`, `src/utils/task-store.ts`, `src/utils/task-evidence-store.ts`, `src/tools/**`, Dashboard APIs
- Cost center: `src/utils/metrics.ts`, provider adapters, SessionTurnLogger, MySQL persistence, future Dashboard cost views
- Skill Factory: `skills/**`, `roles/**/skills/**`, `src/skills/**`, `scripts/skill-registry.ts`, `scripts/skill-eval.ts`, `scripts/skill-release.ts`, `scripts/skill-metrics.ts`, `scripts/skill-improve.ts`, `config/skill-package.schema.json`, `benchmarks/skills/**`, future registry migrations

## Acceptance Criteria

- Tool Quality Control P1 records a redacted, linkable inspection event for every eligible structured tool result and is idempotent for repeated event delivery.
- P1 can classify at least `authorization_denied`, `invalid_input`, `timeout_or_unavailable`, `execution_failure`, and `unknown`; unknown remains reviewable rather than silently inferred.
- A high-severity actionable finding can create or link one Issue Tracker record with source evidence references, while duplicate findings do not create duplicate open issues.
- P2 scorecards display success rate, latency, retry, and repeat-failure inputs as advisory facts only; no automatic repair is enabled without explicit policy and replay evidence.
- P3 memory stores bounded task summaries, confirmed decisions, evidence references, and open risks with identity guards; it must not store secrets, raw tool arguments, or unconfirmed model claims as facts.

- `docs/SPEC.md` and `docs/PLAN.md` exist and stay in sync as the project-level source of truth.
- The five top-level module specs and plans stay discoverable from `docs/SPEC.md`.
- Every substantial long-lived module has `SPEC.md` and `PLAN.md`, or a documented reason why it is still a small utility.
- Every substantial `SPEC.md` includes `Current Architecture` and `Target Architecture` Mermaid diagrams.
- Any production architecture change updates the relevant current diagram and plan status in the same change.
- A milestone is marked complete only when code, docs, and verification evidence support it.
- Security-sensitive surfaces have explicit auth, permission, and command/path validation boundaries before being treated as network-ready.
- Release readiness has a single local gate: `npm.cmd run release:gate -- --quick` for fast checks and `npm.cmd run release:gate` for full test-backed checks.
- Full local tests are lane-aware and timeout-aware: `npm.cmd test` runs per-file with timeout diagnostics, while `test:fast`, `test:dashboard`, `test:state`, `test:swebench`, and `test:e2e` isolate likely hang sources.
- Production state startup readiness checks Redis connectivity, MySQL migrations, required state/evidence/audit/cost tables, and `xiaoba_cost_events` write/read/delete before starting prod Dashboard/Pet/Feishu scripts.
- CI release readiness uses the same gate scripts and uploads `data/release-gates/*.json` for later inspection.
- Release gate reports use structured evidence with environment metadata, parsed step summaries, and bounded stdout/stderr tails.
- P4 long-stability readiness has a deterministic local gate: `npm.cmd run p4:stability:quick` must pass, write JSON/Markdown reports under `data/p4-stability/**`, and prove cost events, budget decisions, evidence-reference metrics, and redacted alert delivery across multiple tenants.
- Skill Factory registry readiness requires `npm.cmd run skill:list` to return a deterministic inventory and targeted tests to prove valid manifests, invalid manifest fallback, role skill discovery, and legacy compatibility.
- Skill Factory measurable-asset readiness requires `skill:eval` scorecards, publish blocking on missing/failing scorecards, rollback pointer updates, metrics aggregation, improvement drafts, and Dashboard API coverage.
- Product benchmark reports include executive summary, quality-area summary, product-area summary, risk summary, blocking summary, case index, and per-case details.
- Dashboard/Pet service readiness can be checked through `npm.cmd run ops:health -- --services` and product-level service E2E.
- Provider-visible tool-result context can be reduced to evidence references while raw tool output remains recoverable from `data/evidence/**`.
- Context-compression adoption requires at least 95% deterministic task continuation, at least 99% key-information retention, 100% evidence-reference retention, 100% prompt-budget compliance, and no controlled-latency regression. Continuation includes availability of the next required tool schema; estimated-token results must be reported even when a lower-token baseline fails that quality floor.
- Agents can use `inspect_evidence` to inspect referenced raw evidence, ledger entries, or Mermaid canvases inside `data/evidence/**`.
- `clean-logs` can remove expired local and MySQL task evidence through `XIAOBA_EVIDENCE_RETENTION_DAYS`, and runtime logs emit `MetricsEvidenceRefs` when references save provider-visible context.
- Tool sandboxing blocks unapproved filesystem/network access by default and records sandbox execution evidence for every sandboxed tool call.
- Tenant identity is present on durable sessions, tasks, evidence, memory, cost events, audit logs, and Dashboard requests before enterprise mode can be called multi-tenant.
- RBAC/ABAC policy denies unauthorized tool execution before the tool starts, records the denial as audit evidence, and prevents cross-tenant evidence/session reads.
- Cost events are queryable by tenant, user, task, model, role, skill, and phase, and budget policy can warn or block provider calls.
- Production skills have versioned registry metadata, owner, visibility scope, evaluation evidence, release channel, and rollback path.
- State readiness failures print operator fix commands, including `npm.cmd run state-backends:up`, `npm.cmd run state:readiness -- --fix`, and `npm.cmd run state-backends:test`.

## Verification Log

- 2026-08-02: Removed redundant Node test-runner isolation on Node 22+ by defaulting to `--test-isolation=none`. `run-tests.mjs` already creates one bounded child process per file, so this preserves file-level failure isolation while avoiding an additional IPC layer that repeatedly exited before TAP output on GitHub-hosted runners. Older Node versions retain their supported default because the flag is applied conditionally.

- 2026-08-02: Fixed the Linux-specific failures exposed once deterministic CI diagnostics were available. Session evidence now redacts Linux `/tmp` and `/var/tmp` task roots as `[TEMP]`, and ripgrep always uses `--with-filename` so single-file content/count results match the Node fallback contract. The per-file runner now waits for child `close`, not only `exit`, before flushing captured streams.

- 2026-08-02: Made per-file test diagnostics deterministic by capturing bounded child stdout/stderr and flushing it after each file exits. This prevents GitHub Actions stream interleaving from hiding the TAP assertion behind only an exit-code summary; each stream is capped at 2 MiB to preserve runner memory and log budgets.

- 2026-08-02: Updated GitHub workflows from Node 20 to Node 24 after two clean-run CI attempts exposed nondeterministic Node 20 test-runner IPC failures (`Unable to deserialize cloned data due to invalid or unsupported version`) across otherwise passing test files. The same focused files passed locally under Node 20 outside the failing isolation path; Node 24 is the maintained workflow baseline used for the final full-suite rerun.

- 2026-08-02: Fixed clean-clone documentation verification by versioning the InspectorCat and ResearcherCat `SPEC.md`/`PLAN.md` files plus ReviewerCat `PLAN.md`; these files were required by `docs:gate` but previously excluded by `.gitignore`. Verification: the initial AgentPaw GitHub CI exposed the five missing files; local `npm.cmd run docs:gate` passed 141 checks before republishing.

- 2026-08-02: Rebranded the public repository, npm metadata, and desktop product presentation from XiaoBa-CLI to AgentPaw. Existing `XiaoBa`, `xiaoba`, and `XIAOBA_*` identifiers remain compatibility contracts. Added bilingual GitHub homepages and a new project hero asset. Verification: `npm.cmd run build` passed and `npm.cmd run docs:gate` passed 141 checks.

- 2026-08-02: Added a repeatable AgentSession end-to-end load benchmark with a deterministic Provider Stub and real ConversationRunner, ToolManager, session log, and filesystem EvidenceStore paths. Formal concurrency 1/4/8/16 run completed 600/600 sessions with zero errors, zero duplicate tool calls, and 100% raw/ledger/canvas evidence completeness; throughput peaked at 5.01 tasks/s at concurrency 4 and degraded to 3.73 tasks/s with P95 5.56 seconds at concurrency 16, making the high-concurrency local session/evidence I/O path the next profiling target.

- 2026-08-01: Added evidence-aware staged context pressure, priority/evidence indexes, selected-schema-first evaluation, output reserve, hard protocol-safe trimming, `context_pressure` cost evidence, and a repeatable 16-fixture A/B benchmark. Verification: TypeScript build passed; context-compression/token regressions passed 55/55 and the cost-budget regression passed 1/1. Five repeats (80 samples per strategy) produced candidate continuation 100%, key-information retention 100%, evidence-reference retention 100%, prompt-budget compliance 100% (P95 utilization 55%), controlled mean latency 18.13 ms versus 29.98 ms (-39.53%), and estimated total token cost 4040.88 versus 2739.75 (+47.49%). The legacy baseline's required-tool availability and continuation were 0%, so the candidate is approved only with token monitoring; provider-billed token and network-latency claims remain pending. Evidence: `data/context-compression/context-compression-final-5r/scorecard.json`.
- 2026-08-01: Added an uncompressed-versus-tiered question replay lane with 24 controlled cases, six labeled questions per case, cross-case evidence distractors, and five repeats (720 questions per strategy). Hard-constraint retention, unfinished-item recall, and evidence-reference accuracy were all 100% for both strategies. Mean final prompt fell from 10,742.88 to 3,273 estimated tokens (-69.53%); after adding 4,731 compaction tokens, estimated end-to-end tokens fell to 8,004 (-25.49%). Prompt-budget compliance was 100%. Evidence: `data/context-compression/context-compression-question-replay-final-5r/scorecard.json`. This is deterministic retrieval evidence, not a live-model or billed-token claim.
- 2026-08-01: Ran the configured OpenAI-compatible `deepseek-v4-pro` against three redacted real Agent Session traces after two diagnostic runs established that 120/512 completion tokens truncated every or nearly every JSON answer. In the final 2,048-token run, the uncompressed baseline answered 9/9 questions correctly; tiered compression answered 3/9 correctly (33.33%), with one semantic case wrong and one semantic case still unparseable at the output limit. Actual QA prompt tokens fell 74.78% and end-to-end tokens including compaction fell 21.55%, but mean total latency increased 212.82%. Live quality/latency gates failed, so M22 semantic compaction is not production-ready; lightweight payload compaction remains the only live-positive lane. Evidence: `data/context-compression/context-compression-live-trace-final-v3/scorecard.json`.
- 2026-08-01: Replaced default generative summarization with a deterministic Structured Task Capsule after the live failure. The revised 24-case, five-repeat deterministic replay retained hard constraints, unfinished items, and evidence references at 100% across 720 questions per strategy, reduced mean estimated prompt tokens from 10,742.88 to 3,699 (-65.57%), and made zero summary calls. A follow-up live A/B on the same three redacted traces scored 9/9 for both uncompressed and structured contexts; Provider-reported prompt tokens fell from 32,039 to 11,300 (-64.73%) and total tokens fell from 34,007 to 13,239 (-61.07%). Mean latency increased 10.40% on the three-trace sample, so quality/token gates pass while latency remains a canary metric. Evidence: `data/context-compression/context-compression-structured-replay-final2-5r/scorecard.json` and `data/context-compression/context-compression-structured-live-final/scorecard.json`.
- 2026-08-01: Expanded the structured-capsule live A/B from 3 to all 12 eligible distinct traces across 81 Session files, using deterministic length-stratified selection and 4,096 output tokens so 24/24 outputs were parseable. Uncompressed scored 36/36 (100%, Wilson 95% CI 90.36%-100%); compressed scored 23/36 (63.89%, CI 47.58%-77.52%), with hard/open-item/evidence accuracy of 83.33%/41.67%/66.67%. Provider prompt tokens fell 72.59% and total tokens 55.73%, but mean latency rose 157.92% (P50 +145.45%, P95 +209.56%); compressed was faster in 3/12 pairs. This supersedes the three-trace rollout decision: automatic semantic capsule compression remains held. Evidence: `data/context-compression/context-compression-structured-live-expanded-12-final/scorecard.json`.
- 2026-08-01: Repaired the expanded-live association defect by covering every pre-request turn and binding exact facts to task/source anchors; added independent fact-presence checks, unique distractors, alternating A/B order, complete usage accounting, Wilson intervals, and mean/P95/paired latency gates. Deterministic replay retained all categories at 100% with 57.56% estimated shortening. On 12 live traces, thinking mode reached 97.22% accuracy with 100% ground-truth presence and -54.94% prompt tokens but +46.21% mean latency; non-thinking JSON mode achieved -54.74% prompt tokens, -12.01% mean latency, and -13.14% P95 but only 88.89% accuracy. No single lane passes both quality and latency, so semantic rollout remains disabled. Evidence: `data/context-compression/context-compression-associated-replay-final/scorecard.json`, `data/context-compression/context-compression-associated-live-12-final/scorecard.json`, and `data/context-compression/context-compression-associated-unambiguous-live-12-final/scorecard.json`.
- 2026-08-01: Added deterministic active/completed/replaced open-item resolution and reran the same validated Provider mode three consecutive times on all 10 traces with an active item. Candidate accuracy and all three categories were 100% in every round; prompt/total tokens fell 55.48%/55.33% per round. Mean latency fell 16.70%, 11.86%, and 14.10%; aggregate mean -14.22% with 1.98pp standard deviation. A repeat-release scorecard verified identical fingerprints and all child gates. Added a fail-closed runtime release policy that permits only explicit `deepseek-v4-nonthinking` canary activation with no backup provider. Evidence: `data/context-compression/context-compression-state-live-3r-release/scorecard.json`.
- 2026-05-29: Created project-level `docs/SPEC.md` and `docs/PLAN.md`; aligned module-level governance and initial architecture diagrams.
- 2026-05-29: Unified explicit surface delivery for Feishu, Weixin, Pet, and Dashboard Room; targeted runner/session/surface tests and build passed.
- 2026-05-30: Refactored memory architecture so session context restore stays in `data/sessions`, while long-term notes live under `memory/sessions/*/MEMORY.md` and are not default-injected into provider prompts.
- 2026-05-30: Consolidated documentation roots under `docs/`, removed duplicate root-level spec/plan docs, and added top-level module specs/plans.
- 2026-06-02: Added SecurityCat and BenchCat roles, path/.env safety checks, contract smoke gate, and CI contract smoke baseline.
- 2026-06-02: Added OpsCat and MemoryCat roles, `ops:health`, `memory:audit`, and role doc health checks.
- 2026-06-02: Hardened Dashboard control plane and skill install security; full `npm test` passed 202/202 and `npm run build` passed.
- 2026-06-02: Added Dashboard token UX baseline and token-aware protected API/SSE calls; targeted Dashboard/Pet tests passed.
- 2026-06-03: Added docs gate and release gate; quick gate and full gate passed, including full `npm test` 203/203.
- 2026-06-03: Added CI quick/full release gate wiring and release workflow preflight; docs gate verified workflow wiring.
- 2026-06-03: Enhanced release gate report to version 2 with environment metadata, parsed summaries, bounded tails, and `--out` support.
- 2026-06-03: Added Dashboard/Pet service readiness endpoints and `ops:health -- --services`; targeted service readiness tests and build passed.
- 2026-06-03: Added deterministic replay smoke benchmark with scorecard/report artifacts and release gate wiring.
- 2026-06-03: Added AgentSession replay smoke benchmark with scripted provider and real session JSONL traces.
- 2026-06-04: Added product benchmark baseline with product cases, `scripts/replay-product.ts`, release gate summary parsing, and test coverage.
- 2026-06-04: Expanded product benchmark to 10 release-grade cases with validation-failed, missing-artifact, denied-path, review-reopen, quality areas, risk levels, blocking reasons, and recommended actions.
- 2026-06-04: Added product baseline diff, quick/full/nightly lanes, fixed quick/full baselines, and release gate product summaries.
- 2026-06-04: Added nightly product workflow and expanded nightly-only cases for multi-turn AgentSession, role chain, artifact validation reopen, mock tool artifact capture, role-aware tool snapshots, and Reviewer/Inspector tool execution fixtures.
- 2026-06-04: Added controlled product baseline refresh script and manual baseline refresh workflow; docs gate reached 111 checks and quick release gate passed.
- 2026-06-04: Added real CLI product E2E through `cli-role-skill-list-e2e`; nightly product replay passed 20/20 and quick release gate passed.
- 2026-06-04: Improved product benchmark report readability with executive summary, quality/product/risk tables, blocking summary, and case index.
- 2026-06-04: Added Dashboard/Pet service product E2E through `dashboard-pet-status-e2e`; nightly product replay passed 21/21, targeted product benchmark tests passed 57/57 loaded tests, `npm.cmd run build` passed, `npm.cmd run docs:gate` passed 111 checks, and `npm.cmd run release:gate -- --quick` passed with report `data/release-gates/2026-06-04T13-10-47-087Z.json`.
- 2026-06-05: Rewrote `docs/SPEC.md` to remove historical mojibake and restore a readable project-level architecture source of truth; `npm.cmd run docs:gate` passed 111 checks, `npm.cmd run build` passed, and `npm.cmd run release:gate -- --quick` passed with report `data/release-gates/2026-06-05T00-19-18-921Z.json`.
- 2026-06-05: Rewrote the `docs/` top-level module entry docs and `docs/README.md` to remove historical mojibake across Surfaces, Harness Runtime, Roles and Skills, State and Evidence, and Evaluation Gates; `npm.cmd run docs:gate` passed 111 checks, `npm.cmd run build` passed, and `npm.cmd run release:gate -- --quick` passed with report `data/release-gates/2026-06-05T00-34-24-431Z.json`.
- 2026-06-05: Added first-class `ToolResult.status`, `durationMs`, `artifactManifest`, and `deliveryEvidence` fields; `ConversationRunner` now exposes structured tool results to `AgentSession`, and session JSONL prefers structured artifact/delivery evidence before text inference. Verification: `npm.cmd run build` passed, `npm.cmd test` passed 214/214, `npm.cmd run docs:gate` passed 111 checks, and `npm.cmd run release:gate -- --quick` passed with report `data/release-gates/2026-06-05T01-09-03-888Z.json`.
- 2026-06-05: Promoted core tools to explicit structured evidence: `send_text` returns delivery evidence, `send_file` returns delivery evidence plus sent artifact manifest, and `write_file`/`edit_file` return created/updated artifact manifests. Verification: `npm.cmd run build` passed, targeted evidence/safety/logger/executor tests passed 64/64, full `npm.cmd test` passed 216/216, `npm.cmd run docs:gate` passed 111 checks, and `npm.cmd run release:gate -- --quick` passed with report `data/release-gates/2026-06-05T03-32-29-104Z.json`.
- 2026-06-05: Promoted ReviewerCat product-evaluation tools to explicit structured evidence: `reviewer_eval_prepare` returns manifests for eval profile, plan, boundary map, test matrix, task, and summary files; `reviewer_module_test` returns status plus report/stdout/stderr manifests. Verification: `npm.cmd run build` passed, targeted reviewer/evidence tests passed 70/70, full `npm.cmd test` passed 218/218, `npm.cmd run docs:gate` passed 111 checks, and `npm.cmd run release:gate -- --quick` passed with report `data/release-gates/2026-06-05T04-03-49-118Z.json`.
- 2026-06-05: Promoted CodexJob and EngineerTask durable runtime artifacts to explicit structured evidence: `codex_session_list` reports success, `codex_job_status` exposes `job.json` / `events.jsonl` / `stderr.log` / `last-message.txt`, and `engineer_task_status` exposes `task.json` / `plan.md` / `validation.md` / `final-summary.md`; `EngineerTaskRunner` now reads structured CodexJob output through its `content` field. Verification: `npm.cmd run build` passed, targeted evidence/engineer/role tests passed 74/74, full `npm.cmd test` passed 220/220, `npm.cmd run docs:gate` passed 111 checks, and `npm.cmd run release:gate -- --quick` passed with report `data/release-gates/2026-06-05T04-42-00-060Z.json`.
- 2026-06-05: Promoted Inspector batch tools to explicit structured blocked/success status and removed historical mojibake from their user-visible output. Verification: `npm.cmd run build` passed, targeted evidence/Inspector/role tests passed 71/71, full `npm.cmd test` passed 221/221, `npm.cmd run docs:gate` passed 111 checks, and `npm.cmd run release:gate -- --quick` passed with report `data/release-gates/2026-06-05T05-34-09-389Z.json`.
- 2026-06-05: Promoted `inspect_pending_logs` immediate dispatch results to explicit structured blocked/success status for AutoDev-not-configured, no-pending, background, and subagent-dispatch states. Verification: `npm.cmd run build` passed, targeted evidence/Inspector/role tests passed 69/69, full `npm.cmd test` passed 221/221, `npm.cmd run docs:gate` passed 111 checks, and `npm.cmd run release:gate -- --quick` passed with report `data/release-gates/2026-06-05T05-53-56-033Z.json`.
- 2026-06-05: Promoted `analyze_log` success and local boundary failures to structured output, including stable error codes for missing `log_source`, missing files, directory inputs, and analysis exceptions. Verification: `npm.cmd run build` passed, targeted AnalyzeLog/evidence/Inspector/role tests passed 72/72, full `npm.cmd test` passed 223/223, `npm.cmd run docs:gate` passed 111 checks, and `npm.cmd run release:gate -- --quick` passed with report `data/release-gates/2026-06-05T08-00-12-963Z.json`.
- 2026-06-05: Added production state backend configuration contract and process stability baseline. Verification: state-backend readiness passed with report `data/release-gates/2026-06-05T09-12-27-780Z.json`; process stability quick gate passed with report `data/release-gates/2026-06-05T09-46-06-598Z.json`.
- 2026-06-05: Added Phase 2 state externalization baseline: durable session store interface with filesystem and Redis adapter boundary, optional MySQL long-term memory/evidence persistence, stdout structured session-log export, env flags, ops-health adapter checks, and contract tests. Verification: `npm.cmd run build` passed, targeted state/session/logger/mysql tests passed 64/64, full `npm.cmd test` passed 234/234, `npm.cmd run docs:gate` passed 111 checks, `npm.cmd run ops:health` passed 57 checks, and `npm.cmd run release:gate -- --quick` passed with report `data/release-gates/2026-06-05T11-50-56-503Z.json`.
- 2026-06-05: Added opt-in live Redis/MySQL state backend integration lane with required-mode script, npm entry, manual GitHub workflow services, docs gate checks, and ops health checks. Verification: default local script mode skipped cleanly, `npm.cmd run build` passed, `npm.cmd run docs:gate` passed 117 checks, `npm.cmd run ops:health` passed 60 checks, and `npm.cmd run release:gate -- --quick` passed with report `data/release-gates/2026-06-05T13-33-20-477Z.json`. Required live mode was not run locally because Redis/MySQL services were not available in this workspace.
- 2026-06-07: Added D-drive-backed local Redis/MySQL Compose services and cross-platform start/test commands. Verification: Compose config resolved Redis/MySQL bind mounts to `D:/XiaoBaData`, `npm.cmd run build` passed, docs gate passed 120 checks, ops health passed 66 checks, and quick release gate passed with report `data/release-gates/2026-06-07T06-18-01-766Z.json`. Docker Desktop service startup and WSL disk-image migration remain a workstation administrator action.
- 2026-06-07: Activated the local hybrid state configuration and made `ops:health` load `.env` plus fail when no usable Redis runtime client exists. This initially exposed the missing package client and motivated the built-in RESP fallback below.
- 2026-06-07: Added a built-in Redis RESP client so hybrid durable sessions no longer depend on downloading an extra npm package. Targeted Redis/session/state tests passed 7/7, build passed, and hybrid ops health passed 67 checks; Docker API access still requires refreshing the current Windows login token.
- 2026-06-07: Separated deterministic release gates from live hybrid state and prevented asynchronous MySQL evidence failures from terminating the runtime. Targeted state tests and build passed, hybrid ops health passed 67 checks, and quick release gate passed with report `data/release-gates/2026-06-07T07-02-07-212Z.json`.
- 2026-06-07: Fixed the live state integration script initialization order and completed real Redis/MySQL verification against the local Docker services. All eight Redis/MySQL connectivity and round-trip checks passed.
- 2026-06-07: Implemented and live-verified P0 production state hardening: asynchronous durable sessions, renewable Redis session leases, inbound-message idempotency, optimistic session versions, authenticated loopback-only state services, production password validation, versioned MySQL migrations, bounded retrying MySQL persistence, and non-root container health checks. Verification: full tests passed 239/239, build passed, docs gate passed 120 checks, ops health passed 76 checks, and authenticated Docker-backed Redis/MySQL integration passed 9/9 after recreating both containers.
- 2026-06-08: Completed P1 distributed runtime proof and durable task externalization. SubAgent, EngineerTask, and CodexJob persistence now uses an asynchronous filesystem/Redis TaskStore; Redis task listing uses atomic type indexes instead of `KEYS`; Codex job event writes are serialized; distributed mode requires Redis durable tasks; and `deasync` was removed. Verification: full tests passed 242/242, build passed, docs gate passed 120 checks, ops health passed 81 checks, Docker-backed state integration passed 16/16 with real cross-process lease, idempotency, and task recovery checks, and quick release gate passed with report `data/release-gates/2026-06-08T01-15-58-888Z.json`.
- 2026-06-08: Completed P3 distributed task ownership and failover. Filesystem and Redis TaskStore adapters now support token-protected owner claims, renewal, and safe release; CodexJob workers heartbeat their ownership and stop when ownership is lost; expired claims can be recovered by another process. Verification: full tests passed 244/244, build passed, docs gate passed 120 checks, ops health passed 84 checks, Docker-backed state integration passed 19/19 including real cross-process owner exclusion and TTL failover, and quick release gate passed with report `data/release-gates/2026-06-08T01-48-19-464Z.json`.
- 2026-06-09: Completed P4 durable queue scheduling. TaskStore now provides FIFO queue records, atomic Redis next-task claims, retry visibility, dead-letter state, and expired-running recovery; `TaskQueueWorker` adds polling, heartbeat, completion/failure handling, and graceful stop with at-least-once semantics. Verification: full tests passed 249/249, build passed, docs gate passed 120 checks, ops health passed 88 checks, Docker-backed integration passed 30/30 including unique two-process claims, FIFO, expired-owner recovery, retry, and dead-letter behavior, and quick release gate passed with report `data/release-gates/2026-06-09T01-46-11-108Z.json`.
- 2026-06-11: Completed P5 opt-in EngineerTask queue adoption. Queued state is persisted before tool return, the worker starts when EngineerCat tools are registered, queued cancellation is honored, replay after durable dispatch is idempotent, and direct mode remains the default. Verification: full tests passed 253/253, build passed, Docker-backed state integration passed 30/30, docs gate passed 120 checks, ops health passed 89 checks, and quick release gate passed with report `data/release-gates/2026-06-11T01-16-54-022Z.json`.
- 2026-06-11: Completed P6 queue operations and recovery controls. EngineerCat now has bounded payload-free queue inspection and role-only controlled requeue, while TaskStore provides atomic filesystem/Redis reset for retry/dead-letter work with retry-budget and audit metadata. Verification: full tests passed 257/257, build passed, Docker-backed state integration passed 32/32, docs gate passed 120 checks, ops health passed 91 checks, and quick release gate passed with report `data/release-gates/2026-06-11T01-44-24-115Z.json`.
- 2026-06-11: Completed P7 deterministic Codex dispatch identity. Queued EngineerTask routes derive a stable CodexJob id before launch, recover matching shared-store jobs across processes, and reject manual duplicate or mismatched bindings. Verification: full tests passed 259/259, build passed, Docker-backed state integration passed 34/34, docs gate passed 120 checks, ops health passed 92 checks, and quick release gate passed with report `data/release-gates/2026-06-11T02-27-29-607Z.json`.
- 2026-06-11: Completed P8 controlled Redis staging. The new opt-in lane drives the queue with separate synthetic worker processes, validates retry/cancel/lease-expiry recovery and exactly-once terminal completion, writes payload-free reports, cleans its Redis records, and remains separate from real Codex canaries. Verification: live staging passed 12/12 tasks with 4 workers and report `data/staging/engineer-task/staging-2026-06-11T02-45-10-636Z-b28177e2/report.json`; full tests passed 261/261; build passed; Docker-backed state integration passed 34/34; docs gate passed 123 checks; ops health passed 97 checks; and quick release gate passed with report `data/release-gates/2026-06-11T02-58-10-736Z.json`.
- 2026-06-11: Implemented the Feishu real-channel validation lane without provider inference. It waits for an exact external challenge over the real WebSocket, sends a strict acknowledgement through the Feishu API, records message/chat/sender transport evidence, times out safely, and closes the WebSocket during teardown. Verification: full tests passed 264/264, build passed, docs gate passed 126 checks, ops health passed 103 checks, and quick release gate passed with report `data/release-gates/2026-06-11T03-37-18-726Z.json`. Live execution is blocked until `FEISHU_APP_ID` and `FEISHU_APP_SECRET` are configured; blocked evidence is at `data/canary/channels/feishu-2026-06-11T03-30-24-885Z-7176784b/report.json`.
- 2026-06-11: Completed M12 real channel validation. Added gateway preflight/retry, Feishu/Lark domain selection, verified WebSocket `OPEN` readiness, and strict canary isolation for unrelated messages. A real private-message event and outbound acknowledgement passed with report `data/canary/channels/feishu-2026-06-11T07-44-08-021Z-97c1f8b8/report.json`.
- 2026-06-13: Added task-aware provider tool-schema selection and measurable full-versus-selected estimates without reducing executor permissions. Verification: full tests passed 304/304, product nightly replay passed 21/21, build passed, and docs gate passed 126 checks.
- 2026-06-13: Completed the EngineerCat role-prompt budget baseline. The durable prompt fell from 8,300 to 3,042 characters; a focused two-turn Feishu Engineer fixture reduced estimated system-prompt volume from 11,226 to 5,756 tokens while retaining correct `engineer_task_run` routing. Verification: targeted tests passed 21/21, full tests passed 305/305, product nightly replay passed 21/21, TypeScript build passed, and docs gate passed 126 checks.
- 2026-06-14: Hardened SWE-bench token efficiency after the fresh 2/3 Lite run exposed 567,543 provider tokens across 81 calls. Added adaptive reviewer budgets, relative closing windows, benchmark-only provider evidence compaction, repeated-evidence references, and phase-tagged report metrics. Verification: targeted tests passed 32/32, full tests passed 313/313, TypeScript build passed, and the historical report regenerated successfully.
- 2026-06-14: Fixed recovery-control failures exposed by Lite generation run `xiaoba-deepseek-heldout-20260614-163808`: plan-seeded recovery now receives inspected source excerpts and is edit-first from turn one; identical edits and auxiliary inspection scripts are rejected; phase-policy failures produce corrective hints; destructive migration/data patches receive high-risk review depth. Verification: focused tests passed 34/34, full tests passed 316/316, TypeScript build passed, and docs gate passed 126 checks. Live model and official Harness reruns remain pending.
- 2026-06-14: Analyzed official 1/3 regression-development run `xiaoba-deepseek-heldout-20260614-171939`. Added plan-seeded edit-first correction, an edit-before-validation runtime guard, bounded validation-result evidence, and deterministic public-contract coverage facts to prevent downstream-only patches from satisfying shared setting/storage/configuration/API issues. Verification: focused tests passed 36/36, full tests passed 318/318, TypeScript build passed, and docs gate passed 126 checks. Live DeepSeek and official Harness reruns remain pending.
- 2026-06-14: Analyzed official 0/3 regression-development run `xiaoba-deepseek-heldout-20260614-182945`. Added deterministic semantic gates for destructive unvalidated migrations, removed optional-attribute defenses, and downstream-only shared-contract fixes; model acceptance can no longer bypass these gates, and correction receives bounded reviewer-inspected evidence. Verification: focused tests passed 40/40, full tests passed 322/322, TypeScript build passed, and docs gate passed 126 checks. Live DeepSeek and official Harness reruns remain pending.
- 2026-06-14: Implemented M18 SWE-bench orientation and variance controls: ranked AST repo maps, repository-supported validation guidance, a three-shell-failure reflection gate, and opt-in isolated multi-candidate selection. Real 11564 source verification surfaces both `StaticFilesStorage` and core `FileSystemStorage` within the context budget. Verification: focused tests passed 34/34, full tests passed 327/327, TypeScript build passed, and docs gate passed 126 checks. Live model and official Harness comparison remains pending.
- 2026-06-15: Implemented M19 SWE-bench trusted validation and evidence-bound review after official run `xiaoba-deepseek-heldout-20260614-203411` resolved 0/3. Source-reading probes no longer count as validation, exit-zero scripts with explicit `FAIL` remain failures, unresolved import/syntax/collection failures and all-failed latest-generation validation block export, and policy-blocked shell actions do not trigger reflection. Historical replay correctly blocks all three failed candidates. Verification: focused tests passed 38/38, full tests passed 331/331, TypeScript build passed, and docs gate passed 126 checks.
- 2026-06-15: Implemented M20 after official regression-development run `xiaoba-deepseek-heldout-20260615-085607` resolved 1/3. SWE-bench commands now use workspace-scoped Python imports; editable installs, pipelines, and redirected validation are blocked; direct test scripts require tracked repository provenance; output from another candidate workspace is rejected; no-patch recovery falls back to ranked repo-map source context and otherwise stops; migration guidance covers conflict warnings and reverse behavior. Historical evidence replay blocks all three untrustworthy local validation trails. Verification: focused tests passed 45/45, full tests passed 336/336, TypeScript build passed, and docs gate passed 126 checks.
- 2026-06-15: Implemented M22 after regression-development run `xiaoba-deepseek-heldout-20260615-113733` exported 0/3. Fixed the false optional-attribute rejection of 11422, Git-prefixed correction paths, inspection-pipeline masking, late probe/static-check policy dead ends, stale deterministic review blockers, silent migration conflict skipping, and correction plans that failed to leave downstream adapters. Historical reanalysis now accepts 11422 while preserving the real blockers for 11283 and 11564. Verification: targeted tests passed 53/53, full tests passed 353/353, TypeScript build passed, and docs gate passed 126 checks. Live DeepSeek and official Harness reruns remain pending.
- 2026-06-15: Implemented M23 after pilot `xiaoba-deepseek-pilot-2026-06-15T08-47-52-841Z` resolved 0/2 completed instances and exported one empty patch. The pilot overlapped benchmark-policy edits, and both non-empty candidates lacked passing test evidence. Added immutable runtime fingerprints, mandatory passing-test export gates, validation-only closing turns, orchestrator-derived Django validation, and resulting-hunk optional-attribute checks. Historical reanalysis now blocks all three unsafe candidates for their actual semantic or validation defects. Verification: targeted affected tests passed 57/57, full tests passed 357/357, TypeScript build passed, and docs gate passed 126 checks. Live DeepSeek and official Harness reruns remain pending.
- 2026-06-16: Implemented M24 after pilot `xiaoba-deepseek-pilot-2026-06-16T00-51-25-759Z` officially submitted 3 empty patches. 11283 was correctly blocked for destructive silent migration-conflict behavior; 11422 exposed missing source-to-test derived validation; 11564 exposed recovery drift into downstream template-only editing. Added Django source-to-test validation fallback, quote-aware shell masking detection, and storage/settings owner locks for empty-patch recovery. Verification: targeted affected tests passed 47/47, full tests passed 359/359, TypeScript build passed, and docs gate passed 126 checks. Live DeepSeek and official Harness reruns remain pending.
- 2026-06-17: Added the four-layer task evidence-memory baseline. Tool calls now persist raw evidence, JSONL summaries, and Mermaid canvases, while provider transcripts receive lightweight evidence references and repeated-evidence dedupe uses stable summaries. Verification: `npm.cmd run build` passed and targeted token/harness/logger tests passed 34/34.
- 2026-06-17: Added `inspect_evidence` retrieval for four-layer evidence references and registered it in the default tool catalog plus dynamic schema selector. The tool is safe-read limited to `data/evidence/**` and bypasses recursive evidence wrapping. Verification: `npm.cmd run build` passed and targeted `tool-evidence` tests passed 9/9 with `--test-force-exit`.
- 2026-06-17: Added local production hardening for four-layer evidence: redaction before raw evidence persistence, retention cleanup for `data/evidence/**`, and evidence-reference metrics. Verification: `npm.cmd run build` passed and targeted clean-logs/token/tool-evidence tests passed 25/25.
- 2026-06-17: Added release-gate hardening for four-layer evidence: `contract:smoke` now scans local `data/evidence/**` when present, validates raw/ledger schema, requires raw evidence redaction markers, and blocks common secret/private-host/local-path leaks. Verification: `npm.cmd run build` passed and targeted `contract-smoke` tests passed 2/2.
- 2026-06-17: Added the task-evidence `EvidenceStore` boundary as the next production/multi-instance step. Recording and retrieval now share filesystem backend resolution, evidence references include backend metadata, configured evidence roots outside the workspace are supported, and `ops:health` rejects unsupported `XIAOBA_EVIDENCE_BACKEND` values. Verification: `npm.cmd run build` passed, `npm.cmd run ops:health` passed 105 checks, and targeted state-backend/token/tool-evidence tests passed 32/32.
- 2026-06-17: Implemented the real shared MySQL task-evidence backend. `XIAOBA_EVIDENCE_BACKEND=mysql` stores raw evidence JSON, tool ledgers, and Mermaid canvases in `xiaoba_task_evidence_objects`; `inspect_evidence` can read `mysql://evidence/...` references; and live Docker-backed state integration verifies the table. Verification: `npm.cmd run build` passed, targeted state-backend/token/tool-evidence/mysql tests passed 37/37, `npm.cmd run ops:health` passed 107 checks, `npm.cmd run state-backends:test` passed 35 live checks, and direct `MysqlEvidenceStore` round trip passed against local Docker MySQL.
- 2026-06-17: Added MySQL task-evidence retention cleanup. `clean-logs` now applies `XIAOBA_EVIDENCE_RETENTION_DAYS` to `xiaoba_task_evidence_objects` when MySQL evidence cleanup is enabled, with dry-run support. Verification: `npm.cmd run build` passed, targeted `clean-logs` tests passed 2/2, local dry-run passed, and MySQL dry-run against Docker-backed MySQL passed.
- 2026-06-17: Selected the four highest-leverage enterprise hardening tracks from the ten-point platform roadmap and updated the project architecture/plan: Docker tool sandbox, tenant identity plus RBAC/audit, cost center plus skill quality metrics, and tenant/global Skill Factory. Verification: docs-only planning update; run `npm.cmd run docs:gate` after this change.
- 2026-06-17: Implemented the first opt-in Docker tool sandbox for `execute_shell`. Verification: `npm.cmd run build` passed; `tests/docker-tool-sandbox.test.ts`, `tests/swebench-tool-hardening.test.ts`, `tests/safety-boundary.test.ts`, and `tests/agent-tool-executor.test.ts` passed.
- 2026-06-17: Implemented the first pre-tool authorization audit hook. `ToolManager` and `AgentToolExecutor` now evaluate allow/deny policy before concrete tool execution, return blocked results for denied tools, redact sensitive argument previews, and persist audit evidence through session JSONL and task evidence. Verification: `npm.cmd run build` passed; targeted authorization/logger/executor/safety/sandbox/SWE-bench tool tests passed.
- 2026-06-17: Added shared `RuntimeIdentityContext` baseline for tool/evidence paths. AgentSession and SubAgentSession now provide local fallback identity, authorization audit uses normalized identity, and task evidence raw/ledger records include identity. Verification: `npm.cmd run build` passed and targeted runtime-identity/authorization/logger/executor/safety/sandbox/SWE-bench tool tests passed.
- 2026-06-18: Extended `RuntimeIdentityContext` into durable storage metadata. SessionStore saves identity beside filesystem sessions and inside Redis envelopes; TaskStore writes filesystem sidecar metadata and Redis `:meta` keys; MySQL structured evidence and task-evidence objects expose identity columns plus JSON metadata through migration `003_identity_metadata.sql`. Verification: `npm.cmd run build` passed and targeted SessionStore/TaskStore/MySQL state tests passed 18/18.
- 2026-06-18: Extended `RuntimeIdentityContext` into maintained session-producing surfaces. CLI, Feishu, Weixin, Pet, and Dashboard Room derive identity at the adapter boundary and pass it into `AgentSession`, so durable session metadata and downstream audit/evidence paths can use real surface facts. Verification: `npm.cmd run build` passed, and targeted runtime identity plus AgentSession log tests passed 8/8 with local state backends.
- 2026-06-18: Added MySQL long-term memory identity metadata. Memory finalization now carries runtime identity from AgentSession into `xiaoba_long_term_memory` tenant/workspace/user/agent/task/role columns plus `metadata_json`, with migration `004_memory_identity_metadata.sql` and live integration coverage. Verification: `npm.cmd run build` passed and targeted MySQL persistence plus memory-finalizer tests passed 10/10.
- 2026-06-18: Added the first cross-tenant read guard. `inspect_evidence` now denies raw and ledger reads when evidence `tenantId` or `workspaceId` conflicts with the caller context and does not return the protected payload. Verification: `npm.cmd run build` passed and targeted tool-evidence/runtime-identity tests passed 17/17.
- 2026-06-18: Extended cross-tenant read guards into durable session and task state. SessionStore restore rejects conflicting identity metadata, AgentSession passes runtime identity during restore, and TaskStore load/list rejects or filters conflicting filesystem/Redis task metadata. Verification: `npm.cmd run build` passed and targeted SessionStore/TaskStore/runtime-identity tests passed 22/22.
- 2026-06-20: Added tenant-backed tool RBAC/ABAC policy. Authorization now evaluates persistent JSON policy from `XIAOBA_TOOL_POLICY_PATH` or `data/policies/tool-rbac.json` before env fallback, supports global/tenant/role/user allow-deny and resource-scoped ABAC rules, records persistent policy ids in audit evidence, and includes `config/tool-rbac.example.json`. Verification: `npm.cmd run build` passed and targeted authorization/executor/runtime-identity tests passed 18/18.
- 2026-06-20: Added policy CRUD/API surfaces for tenant-backed tool governance. Operators can manage policies with `npm.cmd run policy:tool`, Dashboard can use `/api/policies/tools` and `/api/policies/tools/tenants/:tenantId`, and policy route tests cover create/read/update/delete plus validation failures. Verification: `npm.cmd run build` passed and targeted Dashboard policy API plus authorization tests passed 9/9.
- 2026-06-20: Added the Dashboard Governance page and recent authorization audit view. Operators can manage tenant policies from the browser, preserve advanced role/user/resource JSON rules, and inspect recent `tool_authorization` events from session JSONL through `/api/policies/tools/audit/events`. Verification: `npm.cmd run build` passed, targeted Dashboard policy API plus authorization tests passed 10/10, and Dashboard inline scripts parsed successfully.
- 2026-06-20: Added MySQL-backed long-retention authorization audit. Runtime evidence persistence now derives audit rows into `xiaoba_tool_authorization_audit` through migration `005_tool_authorization_audit.sql`; Dashboard audit queries prefer MySQL, support pagination, aggregate counts, and CSV export, and fall back to bounded JSONL inspection. Verification: `npm.cmd run build` passed, targeted MySQL persistence/Dashboard policy/authorization tests passed 18/18, and the state-backend integration lane now checks MySQL audit round-trip.
- 2026-06-20: Added P4 long-stability soak baseline. The new `p4:stability` lane runs synthetic multi-tenant concurrent turns through cost events, budget policy evaluation, evidence-reference savings, and redacted webhook alert delivery, writes JSON/Markdown reports, is checked by `ops:health`, and is summarized by release gate. Verification: `npm.cmd run build` passed; `npm.cmd run p4:stability:quick` passed with report `data/p4-stability/p4-stability-2026-06-20T13-29-06-538Z-dfa29f0b/report.json`; targeted `p4-stability-soak` test passed 1/1; `npm.cmd run docs:gate` passed 126 checks; `npm.cmd run ops:health` passed 113 checks; P4-only release gate passed with report `data/release-gates/2026-06-20T13-30-51-206Z.json`. The default quick release gate is currently blocked before P4 by historical `contract:smoke` session-log violations.
- 2026-06-20: Added Skill Factory P0 registry baseline. Verification: `npm.cmd run build` passed; targeted Skill Registry/Skill Manager/Skill Core tests passed 14/14; `npm.cmd run skill:list -- --json` returned 30 registry records; `npm.cmd run skill:audit` completed with expected legacy warnings for 30 skills missing `skill.json`; `npm.cmd run docs:gate` passed 132 checks; `npm.cmd run ops:health` passed 117 checks.
- 2026-06-20: Added Skill Factory P1-P5 measurable-asset baseline: `benchmarks/skills`, deterministic Skill Eval scorecards, publish/rollback/deprecate state, quality metrics JSONL, non-published improvement drafts, Dashboard Skill Factory API, and docs/ops gates. Verification: `npm.cmd run build` passed; targeted Skill Factory/Skill Registry/Dashboard Skill Factory API tests passed 6/6; `skill:eval` and `skill:eval:all` passed for `remember` with score 300/300; `skill:release publish` published `remember@1.0.0`; `skill:metrics` returned eval/release/improvement events; `skill:improve` wrote an improvement draft; `docs:gate` passed 141 checks; `ops:health` passed 128 checks. Full `npm.cmd test` was started but later suites stopped emitting output for several minutes, so the run was terminated and is not counted as a full-suite pass.
- 2026-06-21: Added lane-aware full-test runner and state readiness guard. `run-tests.mjs` now runs selected test lanes per file with timeout diagnostics; `state-readiness.mjs` checks Redis, MySQL migration/table readiness, and Cost schema round trips, and prod start scripts run it before launching services.

## Homepage Verification Log

- 2026-08-02: Refined the public AgentPaw GitHub homepage in Chinese and English, replaced the README Mermaid architecture sketch with the branded `assets/agentpaw-platform-architecture.svg`, and aligned the diagram with the existing Surfaces → Runtime → Roles/Tools → Evidence/Evaluation boundaries in `docs/SPEC.md`. Verification: SVG XML parse and raster visual review passed, `npm.cmd run build` passed, and `npm.cmd run docs:gate` passed 141 checks.

## Risks / Open Questions

- Tool-call inspection must consume the existing structured result/evidence boundary rather than create a second, incompatible event log.
- Issue creation is an operator workflow action; automatic remediation and automatic policy changes are explicitly out of scope for P1/P2.
- Long-term semantic recall, vector search, reranking, and automatic forgetting remain deferred until measured P3 retrieval requirements justify their cost and audit risk.

- Product benchmark runtime will grow as more E2E cases are added; quick/full/nightly lane boundaries must stay disciplined.
- Deterministic product cases prove evidence contracts, not live model quality.
- Multi-instance readiness now has controlled staging evidence; broader role-level queue adoption and deeper provider transcript versus durable session separation remain.
- First remote CI runs can still reveal platform-specific dependency/cache behavior despite local gates passing.

## Status Maintenance Rules

- Update this file whenever `docs/SPEC.md` adds, removes, or changes a top-level module, contract, or boundary.
- Module owners update their own `PLAN.md` when module `SPEC.md` changes.
- Do not use a single root Mermaid diagram to hide module-level complexity; module specs should carry implementation details.
- Do not mark release readiness from README claims alone; use verification evidence from tests, benchmarks, logs, scorecards, reports, or explicit blocked reasons.
