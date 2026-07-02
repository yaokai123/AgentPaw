# EngineerCat Plan

## Current Status

EngineerCat is now a role-specific engineering agent on XiaoBa runtime. Its first durable runtime path is implemented as `engineer_task_*` tools over `EngineerTaskRunner`, with Codex CLI as the first real coding-agent backend.

```mermaid
flowchart LR
    subgraph Inputs["Inputs：需求入口"]
        Feishu["Feishu session"]
        Chat["CLI / Pet chat"]
        AutoDev["AutoDev case"]
    end

    subgraph Runtime["Runtime：EngineerCat 执行面"]
        Tools["engineer_task_* tools"]
        Dispatch["direct / queued dispatch"]
        Queue["durable queue worker"]
        Runner["EngineerTaskRunner"]
        CodexJobs["codex_job_* tools"]
    end

    subgraph Outputs["Outputs：证据和产物"]
        Task["data/engineer-tasks/<task-id>"]
        Codex["data/codex-jobs/<job-id>"]
        Summary["plan.md / validation.md / final-summary.md"]
    end

    Feishu --> Tools
    Chat --> Tools
    AutoDev --> Runner
    Tools --> Dispatch
    Dispatch --> Runner
    Dispatch --> Queue
    Queue --> Runner
    Runner --> CodexJobs
    CodexJobs --> Codex
    Runner --> Task
    Task --> Summary
```

Done:

- EngineerCat's provider-visible role prompt is treated as a bounded stable contract; architecture history remains in `SPEC.md`/`PLAN.md`, while user engineering preferences remain in `prompts/behavior.md`.
- `engineer_task_run` / `engineer_task_status` / `engineer_task_resume` / `engineer_task_cancel` are registered for `engineer-cat`.
- `EngineerTaskRunner` creates `task.json`, `plan.md`, and `final-summary.md` under `data/engineer-tasks/<task-id>/`.
- EngineerCat can query Codex sessions and can start/resume Codex jobs through the shared `codex_job_*` tools.
- Feishu `MessageSessionManager` surface can expose engineer tools and route a user message to `engineer_task_run`.
- A locally simulated Feishu E2E can route a Feishu-style message through real `engineer_task_run`, start the PATH-local Codex CLI, query `engineer_task_status`, and run validation.
- Actual `FeishuBot.onMessage` can accept an `im.message.receive_v1` shaped event, expose EngineerCat tools, run a real local Codex-backed task, and reply to the originating chat when SDK/network dependencies are injected for local testing.
- The same FeishuBot event-entry path can run an editable Codex maintenance task against an isolated temporary git workspace, verify the file change, and cleanly tear down the bot.
- Real local Codex smoke passed on 2026-05-23 for both start and resume.
- `engineer_task_run` / `engineer_task_resume` can carry `validation_commands`; `engineer_task_status` runs them after Codex completion and writes `validation.md`.
- `engineer-quality-gates` can infer basic Node/TypeScript validation commands from `package.json` when `validation_commands` are omitted, while preserving explicit commands and skipping inference for read-only tasks.
- Failed validation marks the task `failed` instead of letting a Codex-completed job masquerade as verified delivery.
- AutoDev default execution path uses `EngineerTaskExecutionExecutor`, which delegates case execution to `EngineerTaskRunner` and uploads `engineer-task.md` / `validation.md` alongside handoff artifacts.
- Opt-in durable dispatch is implemented through `XIAOBA_ENGINEER_TASK_QUEUE_ENABLED=true`: submission persists `status=queued`, a durable worker dispatches the task, cancellation before dispatch is honored, replay is idempotent after a Codex job is recorded, and direct execution remains the default.
- `engineer_task_queue_status` exposes bounded aggregate/record metadata without persisted request payloads, while `engineer_task_queue_requeue` atomically resets only retry/dead-letter dispatch records and requires queue mode to be enabled.
- Queued starts derive `engineer-dispatch-<task-id>-<route>` before launching Codex; recovery reuses a matching persisted CodexJob, while manual duplicate ids and kind/cwd mismatches remain rejected.

Partially done:

- Quality gate registry exists for basic Node/TypeScript build/test inference and change-aware `git diff --check` validation; deeper targeted test selection by changed files and task type is still pending.
- OMC/Claude/tmux routing is specified but not proven in the same runtime loop as Codex.
- AutoDev has runner-backed unit coverage, but live AutoDev service smoke is not proven yet.

Not started:

- PR preparation loop.
- ReviewerCat automated end-to-end test of EngineerCat through the same Feishu/CLI interaction surface.
- Live Feishu WebSocket smoke with an external Feishu message through Lark servers.

## Milestones

1. Runner control plane MVP: completed.
2. Real local Codex start/resume smoke: completed.
3. AutoDev case adapter to shared runner: completed for default local path; live service smoke pending.
4. Validation command loop: completed; basic quality gate registry and diff gate: completed; targeted changed-file matrix: pending.
5. FeishuBot event-entry E2E: completed locally with injected SDK/network dependencies; live external WebSocket smoke pending.
6. ReviewerCat tests EngineerCat as an agent-under-test: pending.
7. PR handoff loop: pending.
8. Opt-in durable EngineerTask queue dispatch: completed with queued-state persistence, worker recovery, pre-dispatch cancellation, idempotent replay, and direct-mode compatibility.
9. Queue operations visibility and controlled recovery: completed with bounded payload-free status, aggregate counts, atomic retry/dead-letter requeue, retry-budget reset, and role-only tools.
10. Deterministic Codex dispatch identity: completed for queued start/resume routes with shared-store existing-job recovery and duplicate/mismatch rejection.
11. Controlled Redis staging workload: completed for synthetic multi-process load, retry, cancellation, lease-expiry recovery, cleanup, and structured release evidence without real Codex dispatch.
12. Small real-Codex canary: in progress for three sequential read-only Redis-queued tasks with stable dispatch ids, session evidence, output markers, validation, and a promotion report.

## Next Steps

- Extend the quality gate registry with changed-file-aware targeted tests and blocked-reason gates.
- Teach EngineerCat to include gate rationale in user-facing progress and final summaries.
- Run a real AutoDev service smoke with a safe case and confirm uploaded artifacts/state transitions.
- Run a live Feishu WebSocket smoke with an external Feishu message and compare it with the local FeishuBot event-entry E2E trace.
- Add ReviewerCat agent-to-agent eval cases that behave like a human user testing EngineerCat.
- Keep queued EngineerTask opt-in until repeated staging reports and a separate small real-Codex canary establish deployment-specific confidence.
- Complete the three-case real-Codex canary; keep queue mode opt-in after one successful run and require repeated evidence before production-default promotion.

## Owners

- EngineerCat runtime owner: `src/roles/engineer-cat/**`
- Shared Codex job owner: `src/roles/reviewer-cat/tools/codex-job-tools.ts`
- Feishu surface owner: `src/feishu/**` and `src/core/message-session-manager.ts`
- Review/eval owner: `roles/reviewer-cat/**`

## Acceptance Criteria

- `npm run build` passes.
- Role-specific tool tests prove `engineer-cat` receives `engineer_task_*` and `codex_job_*` tools.
- Feishu surface test proves a Feishu message can route to `engineer_task_run` and reply to the channel.
- Real local Feishu-style E2E proves the same message surface can trigger `engineer_task_run`, wait on `engineer_task_status`, and complete a real Codex-backed task with validation.
- Real local FeishuBot event-entry E2E proves `im.message.receive_v1` shaped input can pass through `FeishuBot.onMessage`, use EngineerCat tools, call the local Codex CLI, run validation, and reply to the source chat.
- Real local FeishuBot editable E2E proves EngineerCat can allow Codex to modify a workspace file, validate the change, persist task/job/session evidence, and cleanly tear down the bot without touching XiaoBa-CLI source files.
- Real local Codex smoke proves `engineer_task_run` starts Codex and records session/job artifacts.
- Real local Codex resume smoke proves `engineer_task_resume` continues the same session.
- Validation tests prove passing commands write `validation.md` and failed commands turn the task `failed`.
- Quality gate tests prove editable Node/TypeScript tasks infer build/test commands when omitted, and read-only tasks do not run inferred validation unexpectedly.
- Change-aware gate tests prove editable tasks with real git changes add `git diff --check && git diff --cached --check`, while runner trace files are ignored as implementation noise.
- AutoDev runner-backed tests prove default AutoDev execution uses `EngineerTaskRunner`, keeps required handoff files, and blocks runner failures.
- AutoDev path does not mark a case `reviewing` without structured output and human-readable handoff.
- Queue mode persists `status=queued` before returning, starts work through a durable worker, and does not duplicate Codex dispatch after retry or recovery.
- Direct mode remains the default when the queue feature flag is absent or false.
- Queue startup recovery does not require a new user message after process restart.
- Queue status returns aggregate counts and bounded metadata without request payloads, results, or claim tokens.
- Queue requeue rejects pending/running/completed records and atomically resets only retry/dead-letter records.
- Queue recovery binds to the same persisted CodexJob id after a process restart and does not start another Codex process.
- Controlled staging uses real Redis and separate worker processes, completes every synthetic task exactly once, proves retry/cancel/recovery behavior, writes payload-free evidence, and cleans up its queue records.
- Real-Codex canary runs three read-only tasks through Redis queue mode, and every case must complete with one stable CodexJob id, a session id, its expected output marker, passed validation, and no workspace edits.

## Verification Log

- 2026-05-23: `npm run build` passed.
- 2026-05-23: `npm test -- tests/engineer-task-runner.test.ts` ran the full suite: 168 pass, 0 fail.
- 2026-05-23: `EngineerTaskRunner` validation tests cover both `validation_status=passed` and validation failure turning the task `failed`.
- 2026-05-23: AutoDev tests prove the default task executor uses `EngineerTaskRunner` for handoff/validation and blocks cases when runner summary is blocked even if `engineer-output.json` asks for reviewing.
- 2026-05-23: Real `engineer_task_run` smoke used PATH-local Codex CLI, task `codex-smoke-20260523-1715`, job `codex-20260523-172014-ae8f9c2a`, session `019e5422-9c34-7930-b411-9c68a15fd0bb`, last message `engineer-task-codex-smoke-ok`.
- 2026-05-23: Real `engineer_task_resume` smoke reused session `019e5422-9c34-7930-b411-9c68a15fd0bb`, job `codex-resume-20260523-172203-68c36429`, last message `engineer-task-codex-resume-ok`.
- 2026-05-23: Real `codex_session_list` found the same session under the current project cwd with `match_mode=exact`.
- 2026-05-23: Real `engineer_task_run` plus `validation_commands` smoke passed, task `codex-validation-smoke-20260523-1735`, job `codex-20260523-173529-d2067b25`, session `019e5430-94cd-7bf1-9e29-8990b47a8cd5`, `validation_status=passed`.
- 2026-05-23: `XIAOBA_REAL_CODEX_E2E=1 node --import tsx --test tests/e2e/feishu-engineer-real-codex.e2e.ts` passed. It simulated a Feishu session, called real `engineer_task_run`, waited through `engineer_task_status`, started Codex job `codex-20260523-175107-9fe5b76c`, recorded session `019e543e-e801-77a3-aaa0-85081823c2d1`, and wrote `validation_status=passed`.
- 2026-05-23: `EngineerTaskRunner` quality gate tests prove omitted `validation_commands` infer `npm run build` / `npm run test` for editable XiaoBa-style Node tasks, while read-only tasks remain `not_configured`.
- 2026-05-23: `EngineerTaskRunner` change-aware gate test proves real git changes append `git diff --check && git diff --cached --check`; runner-owned trace files under `data/engineer-tasks`, `data/codex-jobs`, and `data/sessions` are excluded from the changed-file signal.
- 2026-05-23: Real Feishu-style Codex E2E was rerun after quality gate integration and passed again, task `feishu-real-codex-1779530282264`, job `codex-20260523-175802-34e2f4e8`, session `019e5445-37a5-7911-94cc-f0f5a931bebd`.
- 2026-05-23: Real Feishu-style Codex E2E was rerun after change-aware diff gate integration and passed again, task `feishu-real-codex-1779530562098`, job `codex-20260523-180242-1e68e04f`, session `019e5449-7de1-7980-aca9-9725398d7942`.
- 2026-05-23: `XIAOBA_REAL_CODEX_E2E=1 node --import tsx --test tests/e2e/feishu-bot-engineer-real-codex.e2e.ts` passed both real FeishuBot event-entry cases. Read-only XiaoBa-CLI cwd smoke: task `feishu-bot-real-codex-1779531157656`, job `codex-20260523-181237-b0408e57`, session `019e5452-92a4-7230-a4a5-1c40d6f50d58`, `validation_status=passed`. Editable temporary git workspace smoke: task `feishu-bot-edit-codex-1779531167770`, job `codex-20260523-181247-e4c98834`, session `019e5452-b851-7e71-bdfd-ea6f0e291633`, `README.md` marker validated, `validation_status=passed`. Both bots destroyed cleanly and the test process exited with 2 pass / 0 fail.

- 2026-06-02: Hardened inferred Node validation on Windows by executing simple current-Node inline package scripts directly instead of relying on npm/cmd quote handling. Verification: `npm test` passed 202/202; `npm run build` passed.
- 2026-06-05: `codex_job_status` and `engineer_task_status` now expose durable CodexJob and EngineerTask state files as structured artifact manifests; `EngineerTaskRunner` remains compatible with structured CodexJob tool output by parsing the `content` field. Verification: `npm.cmd run build` passed, targeted evidence/engineer/role tests passed 74/74, full `npm.cmd test` passed 220/220, `npm.cmd run docs:gate` passed 111 checks, and `npm.cmd run release:gate -- --quick` passed with report `data/release-gates/2026-06-05T04-42-00-060Z.json`.
- 2026-06-11: Completed P5 opt-in durable EngineerTask dispatch. `EngineerTaskRunTool` starts the queue worker during role registration, queued tasks persist before returning, retries do not duplicate an already-recorded Codex dispatch, cancellation can stop queued work, and direct execution remains the default. Verification: `npm.cmd test` passed 253/253, `npm.cmd run build` passed, Docker-backed state integration passed 30/30, docs gate passed 120 checks, ops health passed 89 checks, and quick release gate passed with report `data/release-gates/2026-06-11T01-16-54-022Z.json`.
- 2026-06-11: Completed P6 queue operations and recovery controls. Added payload-free bounded status, aggregate queue counts, role-only controlled requeue, atomic filesystem/Redis state reset, retry-budget replacement, and requeue audit counters. Verification: `npm.cmd test` passed 257/257, `npm.cmd run build` passed, Docker-backed state integration passed 32/32 including dead-letter requeue and a fresh worker claim, docs gate passed 120 checks, ops health passed 91 checks, and quick release gate passed with report `data/release-gates/2026-06-11T01-44-24-115Z.json`.
- 2026-06-11: Completed P7 deterministic Codex dispatch identity. Queued EngineerTask routes derive a stable CodexJob id before launch; internal recovery reuses matching shared-store jobs, while manual duplicates and kind/cwd mismatches are rejected. Verification: `npm.cmd test` passed 259/259, `npm.cmd run build` passed, Docker-backed state integration passed 34/34 including separate-process dispatch persistence/reuse, docs gate passed 120 checks, ops health passed 92 checks, and quick release gate passed with report `data/release-gates/2026-06-11T02-27-29-607Z.json`.
- 2026-06-11: Completed P8 controlled Redis staging without real Codex dispatch. Four separate workers processed 12 synthetic tasks and proved unique completion, retry-once success, cancelled-work skipping, expired-owner recovery, zero dead letters/stranded work, and Redis cleanup. Verification: report `data/staging/engineer-task/staging-2026-06-11T02-45-10-636Z-b28177e2/report.json`; full tests passed 261/261; build passed; Docker-backed state integration passed 34/34; docs gate passed 123 checks; ops health passed 97 checks; and quick release gate passed with report `data/release-gates/2026-06-11T02-58-10-736Z.json`.
- 2026-06-13: Replaced the historical EngineerCat provider prompt with a bounded stable contract while preserving EngineerTask, Codex continuity, OMC collaboration, AutoDev handoff, subtask, safety, and delivery rules. Prompt text fell from 8,300 to 3,042 characters; a focused two-turn Feishu Engineer fixture reduced estimated system-prompt volume from 11,226 to 5,756 tokens and still selected `engineer_task_run`. Verification: targeted tests passed 21/21, full tests passed 305/305, product nightly replay passed 21/21, TypeScript build passed, and docs gate passed 126 checks.

## Risks / Open Questions

- Live Feishu WS behavior through Lark servers is not yet proven by an external Feishu message, although the local `FeishuBot.onMessage` event-entry path is proven with injected SDK/network dependencies.
- Codex warning logs mention missing optional plugin cache and a `thread_goals` table warning; smoke still completed successfully, but these should be monitored.
- Long-running implementation tasks can infer basic Node gates and run a diff whitespace/conflict-marker gate, but still need changed-file-aware targeted tests and external diff review gates.
- AutoDev and chat now share the runner on the default local path, but live AutoDev service smoke is still missing.
- Deterministic identity closes duplicate launch recovery after CodexJob persistence; failures before CodexJob persistence remain ordinary retryable pre-launch failures.

## Status Maintenance Rules

- If `SPEC.md` changes runtime concepts or state contracts, update this `PLAN.md`.
- If a milestone is marked complete here, add evidence to `Verification Log`.
- If implementation deviates from this plan, update the plan in the same change.
- Do not claim EngineerCat can replace daily work until live Feishu, live AutoDev service, targeted validation gates, external review, and PR handoff have evidence.
