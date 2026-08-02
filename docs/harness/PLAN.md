# Harness Runtime PLAN

Status: Active
Last updated: 2026-06-17
Owner: Runtime maintainers

This plan tracks execution status for the shared agent harness runtime. Architecture boundaries live in `SPEC.md`.

## Current Status

`AgentSession`, `ConversationRunner`, provider adapters, `ToolManager`, and `ContextCompressor` form the shared runtime path. The main remaining work is promoting tool results, delivery evidence, runtime events, and retry behavior from log-derived observations into structured facts. Tool execution now records raw output into a four-layer evidence memory before building provider-visible tool messages: raw evidence file, JSONL ledger, Mermaid canvas, and lightweight transcript reference. Runtime evidence writes and reads now go through `EvidenceStore`; filesystem is the default backend, and MySQL is the shared backend for multi-instance evidence references. `execute_shell` has an opt-in Docker sandbox baseline via `XIAOBA_TOOL_SANDBOX=docker`, with local execution still the default. Tool execution now also passes through a pre-tool authorization hook that emits audit evidence for allowed or denied actions. The release contract smoke gate scans local evidence files when present so raw evidence privacy/schema regressions fail before release.

```mermaid
flowchart LR
    subgraph Done["Done"]
        Session["AgentSession"]
        Runner["ConversationRunner"]
        Providers["provider adapters"]
        Tools["ToolManager + src/tools"]
        Compressor["ContextCompressor"]
        TokenBudget["token breakdown and savings gate"]
        ToolCompactor["bounded tool-result transcript"]
        EvidenceRecorder["raw evidence recorder"]
        EvidenceStore["EvidenceStore boundary"]
        DockerSandbox["opt-in Docker shell sandbox"]
        PermissionAudit["pre-tool authorization audit"]
        SchemaSelector["task-aware tool schemas"]
        PromptBudget["bounded role prompts"]
    end

    subgraph Partial["Partial"]
        Transcript["transcript completeness"]
        Delivery["channel delivery fallback"]
        Logs["session JSONL"]
        SubAgents["sub-agent runtime"]
        Shutdown["graceful shutdown"]
    end

    subgraph Next["Next"]
        DockerSandbox["Docker tool sandbox"]
        PermissionAudit["pre-tool permission audit"]
        StructuredResult["structured ToolResult"]
        StateSplit["durable / working / transcript split"]
        RetryBudget["retry budget contract"]
        ContractGate["contract invariant tests"]
    end

    Session --> Runner
    Runner --> Providers
    Runner --> Tools
    Session --> Compressor
    Compressor --> TokenBudget
    Tools --> ToolCompactor
    Tools --> EvidenceRecorder
    EvidenceRecorder --> EvidenceStore
    Tools --> DockerSandbox
    Tools --> PermissionAudit
    EvidenceRecorder --> ToolCompactor
    Runner --> SchemaSelector
    Session --> PromptBudget
    Runner --> Transcript
    Runner --> Delivery
    Session --> Logs
    Runner --> Shutdown
    Tools --> StructuredResult
    Tools --> DockerSandbox
    Tools --> PermissionAudit
    Logs --> StateSplit
    StructuredResult --> ContractGate
    RetryBudget --> ContractGate
```

## Milestones

0. Unified ExecutionRun and checkpoint kernel: MySQL/hybrid durable repository, read-only DAG template, and human-approval baseline implemented. Approval-gated templates resume the same run without replaying completed nodes; real MySQL replay covers pause, cross-process approval, resume, and verifier evidence. Write-step idempotency registration and parallel ready batches remain blocked.

1. Runtime module spec baseline: completed.
2. Shared `AgentSession` plus `ConversationRunner` loop: completed.
3. Channel delivery fallback integrated into runtime: completed.
4. Graceful shutdown drain baseline: completed for process signals and active `ConversationRunner` operations.
5. Structured `ToolResult` with status, error code, retryability, duration, artifact manifest, and delivery evidence: partial baseline implemented.
6. Explicit durable session, working trace, and provider transcript split: partial.
7. Retry budget and blocked-reason hard contract: in progress through the SWE-bench bounded solver, reviewer, and submission-gate lane.
8. Contract invariant gate for runtime: partial through smoke/product gates; deeper runtime-specific cases remain.
9. Token-efficiency baseline: completed for per-category prompt estimates, provider-only tool-result compaction, a 20% compaction savings gate, and compression-enabled sub-agents.
10. Task-aware tool schemas: completed baseline for conservative general-runtime and active-skill schema selection while preserving the full executor catalog and explicit SWE-bench phase contracts.
11. Role prompt budget: completed baseline for EngineerCat responsibility/tool-routing compaction, module-level token observability, and regression limits.
12. SWE-bench adaptive phase budget: completed baseline for complexity-based reviewer turns, provider-only duplicate evidence references, and explicit phase metrics.
13. SWE-bench edit-first recovery hardening: implemented and repository-verified; live model regression rerun remains pending.
14. SWE-bench edit-first correction and public-contract coverage: implemented and repository-verified; live model regression rerun remains pending.
15. SWE-bench deterministic semantic candidate gates and reviewer-evidence correction handoff: implemented and repository-verified; live model regression rerun remains pending.
16. SWE-bench AST repository orientation, framework-aware validation, failure reflection, and isolated multi-candidate selection: implemented and repository-verified; live cost/quality comparison remains pending.
17. Four-layer task evidence memory: shared backend baseline implemented. Tool results are recorded through `EvidenceStore` to redacted raw evidence plus JSONL ledgers and Mermaid canvases before the provider transcript receives a compact evidence reference; `inspect_evidence` can retrieve filesystem references or MySQL `mysql://evidence/...` references on demand; `clean-logs` covers local and MySQL task evidence retention; metrics record raw/reference/saved evidence characters; and `contract:smoke` validates local evidence privacy/schema fields when evidence exists.
18. Docker tool sandbox: started. `execute_shell` can opt into Docker execution through `XIAOBA_TOOL_SANDBOX=docker`; the default profile uses network-off, workspace-scoped bind mounts, CPU/memory/time limits, and structured sandbox evidence. Remaining work is authorization policy integration, file-mutating tool coverage, image lifecycle guidance, and live Docker smoke tests.
19. Permission audit preflight: started. `ToolManager` and `AgentToolExecutor` now call a shared pre-tool authorization hook after argument parsing and before concrete tool execution. The baseline supports environment deny/allow lists, `RuntimeIdentityContext`-aware audit evidence, sensitive argument redaction, and blocked results before side effects. AgentSession and SubAgentSession provide local fallback identity. Remaining work is tenant-backed RBAC/ABAC policy storage, resource-scope rules, and Dashboard/audit query surfaces.
20. Evidence-aware staged context compression: conditional million-window refinement completed. The runtime resolves Provider/model capacity, bounds oversized payloads independently, observes pressure at 200K, uses 400K only as a signal-gated semantic candidate, defaults to semantic migration at 800K, and hard-protects at 92%. Signal scanning runs only inside the 400K candidate zone. Semantic release scope remains the previously validated Provider mode only.

## Next Steps

- Repair the held Structured Task Capsule by building it from all history before the current request and binding every constraint, open item, recovery marker, artifact, and evidence reference to its nearest user-task anchor. Acceptance requires exact pre/post fact-presence checks plus non-inferior results on the same 12-trace live lane before the opt-in gate can change.
- Add deterministic open-item lifecycle resolution with `active`, `completed`, and `replaced` states. Release requires the same Provider mode to pass quality, prompt/total-token, mean/P95 latency, and paired-latency gates in three consecutive 12-trace runs; one failed run keeps semantic compression disabled.

- Move local `ExecutionRun` and DAG-template records behind a durable backend adapter before treating restart recovery as production-ready.
- `write_execution_receipt` is the sole graylisted write node. It is fail-closed behind `XIAOBA_WRITE_RECEIPT_ENABLED=true`, bounded by `XIAOBA_WRITE_RECEIPT_MAX_PER_DAY` (default 10), requires approval-bound arguments, durable idempotency/recovery, verifier evidence, and MySQL authorization audit. All other writes and ready-batch concurrency remain disabled.

- Add live Docker smoke coverage for the opt-in shell sandbox after the deterministic unit fixture stays stable.
- Extend sandbox policy to file-mutating tools after the authorization hook can classify resource scope.
- Replace the environment-only authorization policy with a tenant-aware RBAC/ABAC policy source after `RuntimeIdentityContext` becomes first-class.
- Add resource-scope checks for file/evidence/session/task reads and writes.
- Record sandbox startup, command, resource policy, exit status, timeout, and cleanup result as structured evidence.
- Continue promoting remaining specialized tool execution results from string-derived observations to explicit tool-owned structured facts, especially remaining tool-local error returns and runtime-event/retry-budget paths.
- Move tool-local blocked/error returns into structured `ToolResult` records.
- Make artifact and delivery evidence explicit runtime outputs.
- Define and test retry-budget behavior for repeated tool/provider failures.
- Enforce solver, recovery, and review phase availability at execution time, including hard edit deadlines and a single reviewer decision-only turn.
- Keep rejected benchmark candidates bounded to one corrector pass and one final independent review.
- Emit structured candidate-analysis evidence for benchmark coding runs.
- Add runtime metrics for raw-output bytes avoided in provider-visible transcripts.
- Add token-level calibration for evidence-reference savings after the next fresh benchmark cohort.
- Add retrieval support for future non-file evidence backends once raw evidence leaves local `data/evidence/**`.
- Emit explicit runtime events for shutdown start, drain completion, and drain timeout.
- Add contract cases for transcript completeness, timeout/cancel, JSONL compatibility, and context continuity.
- Measure the new token categories on a fresh unseen benchmark cohort before changing prompt or tool budgets further.
- Measure full-catalog versus selected tool-definition estimates and retain a full-catalog fallback for unclassified or explicitly configured runs.

## Owners

- Session lifecycle: `src/core/agent-session.ts`
- Agent loop: `src/core/conversation-runner.ts`
- Context compression: `src/core/context-compressor.ts`
- Provider adapters: `src/providers/**`
- Tool boundary: `src/tools/**`, `src/types/tool.ts`
- Sub-agent runtime: `src/core/sub-agent-*`
- Process shutdown: `src/utils/graceful-shutdown.ts`, `src/index.ts`, long-running surface commands

## Acceptance Criteria

- Every assistant tool call has a matching tool result before the next provider request.
- Tool failures, timeouts, and cancels become observable structured facts.
- Provider transcript, working trace, and durable session state have documented boundaries.
- Runtime contract tests fail fast on dangling tool calls, malformed JSONL, privacy leaks, and missing artifact evidence.
- Raw tool output remains available to callbacks and referenced evidence files when provider-visible transcript uses a lightweight evidence reference.
- Task evidence record/retrieval uses `EvidenceStore`; filesystem and MySQL backends are explicit, and unsupported evidence backend names fail readiness checks instead of silently falling back.
- `inspect_evidence` is available as a safe read-only tool for referenced evidence and does not get recursively replaced by a new evidence reference.
- Evidence reference metrics expose raw, reference, and saved character counts for observability.
- Contract smoke fails when local raw evidence lacks `privacy.redacted=true` or contains common credential, private host, or local user-path leaks.
- High-risk tools can run in a Docker sandbox with workspace-scoped mounts, network-off default, resource limits, timeout, and cleanup evidence.
- Tool execution authorization happens before side effects, denies unauthorized tool/resource combinations, and records an audit event with redacted arguments.

## Verification Log

- 2026-08-02: Added the deterministic AgentSession end-to-end load lane. The formal filesystem run covered concurrency 1/4/8/16 with 600 total unique sessions; all completed with zero errors, zero duplicate tool execution, and 100% raw/ledger/canvas evidence completeness. Throughput peaked at 5.01 tasks/s at concurrency 4, while concurrency 16 reached P95/P99 5.56/6.52 seconds, establishing a correctness pass but not a high-concurrency performance promotion.

- 2026-08-01: Refined the million-window semantic gate: 400K is now candidate-only and requires at least 15% repeated eligible transcript content, an explicit completed phase/checkpoint boundary, or at least two lifecycle-terminal items. Without a signal, semantic migration waits until 800K; hard protection remains projected 92% with a 32K reserve. Signal evaluation is lazy and runs only in the candidate zone. Final focused regression group passed 43/43, build passed, and docs gate passed 141/141.

- 2026-08-01: Implemented the million-context trigger policy. DeepSeek V4 now resolves to 1M instead of the 120K fallback; million profiles use 200K/400K optimization triggers, a 92% projected-capacity hard gate, and a 32K reserve. Oversized tool payloads are bounded on every turn, and AgentSession boundary compaction now respects structured/generative release gates. Focused policy, Runner, release, state-resolver, token, and Provider regressions passed 40/40; build passed; docs gate passed 141/141.

- 2026-08-01: Verified the staged context-compression policy with 16 fixed fixtures repeated five times per strategy. Candidate results: task continuation 100%, key-information retention 100%, evidence-reference retention 100%, prompt-budget compliance 100% (P95 utilization 55%), estimated total token cost 4040.88 versus 2739.75 (+47.49%), and controlled mean latency 18.13 ms versus 29.98 ms (-39.53%). The legacy baseline had 0% required-tool availability after compaction, so rollout is quality-approved with token monitoring rather than claimed as a cost reduction. Build passed; related regressions passed 55/55 and the cost-budget regression passed 1/1. Scorecard: `data/context-compression/context-compression-final-5r/scorecard.json`.
- 2026-08-01: Added a no-compression question replay comparison: 24 cases, six questions per case, five repeats, and 720 exact-answer checks per strategy. Tiered compression matched the uncompressed 100% hard-constraint retention, 100% unfinished-item recall, and 100% evidence-reference accuracy. Mean final prompt tokens decreased 69.53%; estimated end-to-end tokens decreased 25.49% after compaction cost was included. Scorecard: `data/context-compression/context-compression-question-replay-final-5r/scorecard.json`.
- 2026-08-01: The first real-Provider trace A/B failed the production gate. Against three redacted Session traces, uncompressed context scored 9/9 while tiered compression scored 3/9 conservatively; actual QA prompt tokens fell 74.78% and end-to-end tokens fell 21.55%, but mean total latency rose 212.82%. The only fully correct candidate trace used lightweight compaction without a semantic summary. One semantic trace returned wrong associations and one exhausted the 2,048-token QA limit. Keep semantic compaction gated pending fixes and repeated live evidence. Scorecard: `data/context-compression/context-compression-live-trace-final-v3/scorecard.json`.
- 2026-08-01: Replaced the failed default semantic summary with a source-preserving Structured Task Capsule. Deterministic replay passed 720/720 exact questions per strategy with 100% constraint/open-item/evidence retention and 65.57% mean estimated token reduction. The same three real traces then scored 9/9 before and after compression; actual prompt tokens fell 64.73% and total tokens fell 61.07%, with no summary-model calls. Mean latency was 10.40% higher in this small sample and remains monitored. Scorecards: `data/context-compression/context-compression-structured-replay-final2-5r/scorecard.json`, `data/context-compression/context-compression-structured-live-final/scorecard.json`.
- 2026-08-01: Expanded live validation to all 12 eligible distinct traces found across 81 Session files and corrected accounting so truncated/unparseable provider calls still count toward usage and latency. With a 4,096-token output cap, all 24 calls were parseable: uncompressed answered 36/36, while the structured capsule answered 23/36 (63.89%), despite prompt-token reduction of 72.59% and total-token reduction of 55.73%. Open-item accuracy fell to 41.67%, evidence accuracy to 66.67%, and mean latency increased 157.92%. The expanded result supersedes the three-trace pass; hold semantic capsule rollout and retain only lightweight payload externalization as live-eligible. Scorecard: `data/context-compression/context-compression-structured-live-expanded-12-final/scorecard.json`.
- 2026-08-01: Fixed the capsule's recent-turn omission and added direct task/source bindings. Deterministic replay retained all fact categories at 100%. The 12-trace thinking lane restored compressed accuracy to 97.22% with 100% fact presence and -54.94% prompt tokens, but mean latency remained +46.21%. An official non-thinking JSON lane reduced mean/P95 latency 12.01%/13.14% and prompt tokens 54.74%, but unfinished-item accuracy was only 66.67%. Semantic compression therefore stays fail-closed behind `XIAOBA_CONTEXT_STRUCTURED_COMPRESSION_ENABLED=true`; no release claim is made until one repeated lane passes both quality and latency. Scorecards: `data/context-compression/context-compression-associated-live-12-final/scorecard.json`, `data/context-compression/context-compression-associated-unambiguous-live-12-final/scorecard.json`.
- 2026-08-01: Added active/completed/replaced task-state resolution with conservative terminal linkage and source evidence. Three consecutive 10-trace `deepseek-v4-pro` non-thinking rounds passed every child gate: candidate quality 100% per round, prompt/total tokens -55.48%/-55.33%, mean latency -16.70%/-11.86%/-14.10%, and paired wins 7/10, 10/10, 9/10. The aggregate release gate passed and runtime now permits explicit canary activation only for the matching endpoint/model/mode without backups. Scorecard: `data/context-compression/context-compression-state-live-3r-release/scorecard.json`.
- 2026-07-19: Fixed structured tool-result classification so explicit success cannot be overwritten by historical `429`/`RATE_LIMIT` text in file or evidence content. Real thrown 429 failures remain retryable; focused regression covers both boundaries.
- 2026-07-19: Hardened Room execution after real cross-role sampling exposed two runtime blockers. Filesystem `ExecutionRunStore` now serializes complete read-modify-write transactions across independent store instances and publishes JSON by temporary-file rename; bounded Room tasks reject repository-root grep with `ROOM_GREP_TOO_BROAD`, while permitted native grep uses an asynchronous child process. Focused verification: 15/15 tests passed, including 20 concurrent creates, 20 concurrent updates, pre-execution root rejection, and targeted-subdirectory allowance.
- 2026-05-30: Added `harness/SPEC.md` and `harness/PLAN.md` as one of the five top-level module specs.
- 2026-06-02: `ToolManager` classifies policy-denied and common tool-error text returns as failed `ToolResult` values with `errorCode`; full structured tool result contract remains partial.
- 2026-06-05: Rewrote this module docs pair to remove historical mojibake while preserving current/target architecture, milestones, and verification status.
- 2026-06-05: Added `ToolResult.status`, `durationMs`, `artifactManifest`, and `deliveryEvidence`; `ToolManager` and `AgentToolExecutor` populate the baseline fields, and `ConversationRunner` forwards structured results through callbacks. Verification: `npm.cmd run build` passed, `npm.cmd test` passed 214/214, and `npm.cmd run release:gate -- --quick` passed.
- 2026-06-05: Core file/delivery tools now return structured output directly: `send_text`, `send_file`, `write_file`, and `edit_file` no longer rely only on executor-side inference for their evidence fields. Verification: `npm.cmd run build` passed, targeted evidence/safety/logger/executor tests passed 64/64, full `npm.cmd test` passed 216/216, `npm.cmd run docs:gate` passed 111 checks, and `npm.cmd run release:gate -- --quick` passed with report `data/release-gates/2026-06-05T03-32-29-104Z.json`.
- 2026-06-05: ReviewerCat eval preparation and module-test tools now return tool-owned structured artifact manifests and explicit pass/fail/blocked status. Verification: `npm.cmd run build` passed, targeted reviewer/evidence tests passed 70/70, full `npm.cmd test` passed 218/218, `npm.cmd run docs:gate` passed 111 checks, and `npm.cmd run release:gate -- --quick` passed with report `data/release-gates/2026-06-05T04-03-49-118Z.json`.
- 2026-06-05: CodexJob and EngineerTask status tools now return tool-owned structured artifact manifests for durable job/task state files, while `EngineerTaskRunner` remains compatible with direct CodexJob tool calls by extracting structured `content`. Verification: `npm.cmd run build` passed, targeted evidence/engineer/role tests passed 74/74, full `npm.cmd test` passed 220/220, `npm.cmd run docs:gate` passed 111 checks, and `npm.cmd run release:gate -- --quick` passed with report `data/release-gates/2026-06-05T04-42-00-060Z.json`.
- 2026-06-05: Inspector batch tools now return structured blocked/success status and stable ASCII output for AutoDev-not-configured, subagent-boundary, skipped, and processed states. Verification: `npm.cmd run build` passed, targeted evidence/Inspector/role tests passed 71/71, full `npm.cmd test` passed 221/221, `npm.cmd run docs:gate` passed 111 checks, and `npm.cmd run release:gate -- --quick` passed with report `data/release-gates/2026-06-05T05-34-09-389Z.json`.
- 2026-06-05: `inspect_pending_logs` now returns structured blocked/success status for immediate dispatch outcomes before background Inspector work continues asynchronously. Verification: `npm.cmd run build` passed, targeted evidence/Inspector/role tests passed 69/69, full `npm.cmd test` passed 221/221, `npm.cmd run docs:gate` passed 111 checks, and `npm.cmd run release:gate -- --quick` passed with report `data/release-gates/2026-06-05T05-53-56-033Z.json`.
- 2026-06-05: `analyze_log` now returns structured success/blocked/failure status while preserving its JSON analysis payload in `content`. Verification: `npm.cmd run build` passed, targeted AnalyzeLog/evidence/Inspector/role tests passed 72/72, full `npm.cmd test` passed 223/223, `npm.cmd run docs:gate` passed 111 checks, and `npm.cmd run release:gate -- --quick` passed with report `data/release-gates/2026-06-05T08-00-12-963Z.json`.
- 2026-06-05: Added graceful shutdown coordinator and active `ConversationRunner` operation tracking for SIGTERM/SIGINT drain. Verification pending in current change.
- 2026-06-12: Hardened the SWE-bench harness with phase-specific execution enforcement, a minimal coding-tool schema, bounded file reads, structured reviewer decisions, source-only prediction export, candidate blocking reasons, and explicit internal-skill opt-in. Verification: `npm.cmd run build` passed, targeted benchmark/runtime tests passed 24/24, and full `npm.cmd test` passed 282/282.
- 2026-06-12: Fixed SWE-bench `HandleMessageResult` adaptation, pass-failure evidence persistence, malformed decision retry, fresh-context tool-free review decisions, and validation-command classification. The recovered Astropy official run completed 3/3 instances and resolved 2/3 with no empty patches or Harness errors.
- 2026-06-12: Added hard solver/recovery edit deadlines, restored the reviewer's second correction turn, and added one bounded fresh-context corrector plus final independent review for `REVISE` candidates. Verification: targeted tests passed 26/26, full tests passed 290/290, build passed, and docs gate passed 126 checks. Live correction verification remains pending provider execution capacity.
- 2026-06-12: Added a deterministic reconstruction invariant for callable `FilePathField.path` candidates, reran the bounded correction flow, and evaluated all three Django predictions with the official Docker Harness. Result: 3/3 resolved, 0 empty patches, and 0 Harness errors. Final repository verification: targeted tests passed 23/23, full tests passed 291/291, build passed, and docs gate passed 126 checks.
- 2026-06-13: Added provider-only tool-result compaction, per-request token category estimates, an AI-compaction net-savings gate, compression-enabled sub-agents, and token-efficiency contract tests. Raw tool evidence remains available to callbacks and durable logging.
- 2026-06-13 verification: token/context/SWE-bench targeted tests passed 63/63 across split lanes, full tests passed 297/297, TypeScript build passed, and docs gate passed 126 checks.
- 2026-06-13: Added task-aware provider tool schemas with bilingual task classification, active-skill execution defaults, prior-tool continuity, role-action prioritization, unknown extension-tool preservation, a disable/full-catalog fallback, and full-versus-selected token estimates. A focused Feishu Engineer fixture retained `engineer_task_run` while reducing two-turn estimated tool definitions from 11,918 to 1,374 tokens.
- 2026-06-13 verification: token optimization contracts passed 12/12, product nightly replay passed 21/21, full tests passed 304/304, TypeScript build passed, and docs gate passed 126 checks.
- 2026-06-13: Compacted the EngineerCat durable role prompt from 8,300 to 3,042 characters, separated base/behavior/runtime prompt accounting, and added a provider-budget regression test. In the focused two-turn Feishu Engineer fixture, estimated system-prompt volume fell from 11,226 to 5,756 tokens while preserving `engineer_task_run` routing. Verification: targeted prompt/runtime/EngineerCat tests passed 21/21, full tests passed 305/305, product nightly replay passed 21/21, TypeScript build passed, and docs gate passed 126 checks.
- 2026-06-14: Added adaptive 6/8/12-turn SWE-bench reviewer budgets, relative edit/validation closing windows, tighter benchmark-only provider evidence compaction, repeated-evidence references, and explicit pass-tagged metrics. Verification: targeted tests passed 32/32, full tests passed 313/313, TypeScript build passed, and the historical 2/3 report regenerated without changing official results.
- 2026-06-14: Hardened no-patch recovery after the 16:38 Lite generation run. Recovery now starts from the planner plus previously inspected source excerpts, permits only edit/write/focused validation from turn one, rejects identical edits and auxiliary inspection scripts, and emits corrective hints after phase-policy failures. Small destructive migration/data patches receive the high-risk twelve-turn review budget. Verification: targeted tests passed 34/34, full tests passed 316/316, TypeScript build passed, and docs gate passed 126 checks; live DeepSeek regression remains pending.
- 2026-06-14: Analyzed regression-development run `xiaoba-deepseek-heldout-20260614-171939` (official 1/3). The resolved autoreload case confirmed edit-first recovery, while the migration case exposed correction rereads and the SCRIPT_NAME case exposed downstream-only review acceptance. Correction now receives its plan plus current source and must edit before any validation; tool-result previews are retained; a deterministic public-contract coverage brief drives reviewer ownership checks. Verification: targeted tests passed 36/36, full tests passed 318/318, TypeScript build passed, and docs gate passed 126 checks. Live DeepSeek regression remains pending.
- 2026-06-14: Analyzed regression-development run `xiaoba-deepseek-heldout-20260614-182945` (official 0/3). Added deterministic rejection for destructive migration edits without a passing focused test, removed optional-attribute guards, and downstream-only implementations of shared public contracts. Initial review, final review, and prediction export use the same invariants; correction receives bounded reviewer-inspected evidence. Verification: targeted tests passed 40/40, full tests passed 322/322, TypeScript build passed, and docs gate passed 126 checks. Live DeepSeek and official Harness reruns remain pending.
- 2026-06-14: Added a source-only ranked Python AST repo map, repository-marker-based Django/pytest validation guidance, a pass-local reflection tool after three consecutive shell failures, and opt-in `1..3` isolated candidate generation with deterministic selection. The real 11564 workspace map surfaces both staticfiles and core storage ownership within budget. Verification: focused tests passed 34/34, full tests passed 327/327, TypeScript build passed, and docs gate passed 126 checks. Live DeepSeek/Harness comparison remains pending.
- 2026-06-17: Added `TaskEvidenceRecorder` and provider-visible evidence references. `ConversationRunner` now writes raw tool output, JSONL ledger entries, and Mermaid canvases for tool calls before compacting the provider transcript; SWE-bench repeated-evidence dedupe keys on stable summaries rather than unique evidence paths. Verification: `npm.cmd run build` passed and targeted token/harness/logger tests passed 34/34.
- 2026-06-17: Added `inspect_evidence` to the default tool catalog and dynamic schema selector. It safely drills into local `data/evidence/**` raw, ledger, and canvas references and is excluded from recursive evidence recording. Verification: `npm.cmd run build` passed and targeted `tool-evidence` tests passed 9/9 with `--test-force-exit`.
- 2026-06-17: Added evidence production hardening: raw evidence is redacted before persistence, `MetricsEvidenceRefs` records raw/reference/saved character counts, and `clean-logs` covers `data/evidence/**`. Verification: `npm.cmd run build` passed and targeted clean-logs/token/tool-evidence tests passed 25/25.
- 2026-06-17: Extended contract smoke to scan local `data/evidence/**` for raw/ledger schema and privacy leaks. Verification: `npm.cmd run build` passed and targeted `contract-smoke` tests passed 2/2.
- 2026-06-17: Added the `EvidenceStore` filesystem boundary and routed task-evidence recording/retrieval through it. Configured evidence roots outside the workspace are supported, references carry backend metadata, and unsupported backend names fail `ops:health`. Verification: `npm.cmd run build` passed, `npm.cmd run ops:health` passed 105 checks, and targeted state-backend/token/tool-evidence tests passed 32/32.
- 2026-06-17: Implemented the shared MySQL task-evidence backend behind `EvidenceStore`. `ConversationRunner` awaits evidence writes before returning references, and `inspect_evidence` reads `mysql://evidence/...` references through the same backend. Verification: `npm.cmd run build` passed, targeted state-backend/token/tool-evidence/mysql tests passed 37/37, `npm.cmd run ops:health` passed 107 checks, live `npm.cmd run state-backends:test` passed 35 checks, and a direct `MysqlEvidenceStore` class round trip passed against local Docker MySQL.
- 2026-06-17: Added MySQL task-evidence retention cleanup through `clean-logs` and `XIAOBA_EVIDENCE_RETENTION_DAYS`. Verification: `npm.cmd run build` passed, targeted `clean-logs` tests passed 2/2, local dry-run passed, and MySQL dry-run against Docker-backed MySQL passed.
- 2026-06-17: Added the first Docker tool sandbox baseline for `execute_shell`. The sandbox is opt-in through `XIAOBA_TOOL_SANDBOX=docker`, builds a constrained `docker run` command with network-off/resource limits/workspace bind mount, and returns structured sandbox evidence through `ToolResult`. Verification: `npm.cmd run build` passed, `tests/docker-tool-sandbox.test.ts` passed 3/3, `tests/swebench-tool-hardening.test.ts` passed 8/8, `tests/safety-boundary.test.ts` passed 4/4, and `tests/agent-tool-executor.test.ts` passed 7/7.
- 2026-06-17: Added pre-tool authorization audit baseline. `ToolManager` and `AgentToolExecutor` now block denied tools before side effects, record allowed/denied audit evidence with identity context and redacted arguments, and propagate audit evidence into session JSONL and four-layer task evidence. Verification: `npm.cmd run build` passed; targeted authorization/logger/executor/safety/sandbox/SWE-bench tool tests passed.
- 2026-06-17: Added shared `RuntimeIdentityContext` for tool and evidence paths. AgentSession/SubAgentSession now provide local fallback identity, authorization audit uses normalized identity, and task evidence raw/ledger records include identity. Verification: `npm.cmd run build` passed and targeted runtime-identity/authorization/logger/executor/safety/sandbox/SWE-bench tool tests passed.

## Risks / Open Questions

- Some existing evidence still depends on log inference rather than structured runtime facts.
- Provider-specific response shapes make transcript normalization subtle; maintained providers need contract coverage.

## Status Maintenance Rules

- Any change to `AgentSession`, `ConversationRunner`, provider transcript handling, or tool result semantics must update this plan and `SPEC.md` when boundaries change.
- Role or surface behavior should not weaken harness-level contracts.
