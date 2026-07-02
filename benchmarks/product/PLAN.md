# Product Benchmark PLAN

Status: Active
Last updated: 2026-06-04
Owner: Evaluation maintainers / BenchCat / ReviewerCat

## Current Status

Product benchmark includes 21 cases:

- CLI basic delivery
- AgentSession artifact evidence
- tool error observability
- InspectorCat product routing
- EngineerCat product handoff
- ReviewerCat product gate decision
- validation-failed ReviewerCat blocked decision
- missing-artifact blocked decision
- denied-path runtime failure evidence
- review-reopen decision
- baseline scorecard diff
- committed quick/full baselines
- controlled quick/full baseline refresh script
- manual baseline refresh workflow
- quick/full/nightly lanes
- release gate product summary
- product report executive summaries
- nightly workflow automation
- nightly-only real CLI role command E2E flow
- nightly-only Dashboard/Pet service status E2E flow
- nightly-only multi-turn AgentSession flow
- nightly-only InspectorCat -> EngineerCat -> ReviewerCat role chain
- nightly-only artifact validation reopen flow
- nightly-only AgentSession mock tool artifact capture flow
- nightly-only role fixture runtime tool snapshot flows for EngineerCat, ReviewerCat, and InspectorCat
- nightly-only ReviewerCat eval-preparation tool execution fixture
- nightly-only InspectorCat log-analysis tool execution fixture

```mermaid
flowchart LR
    subgraph Done["Done"]
        Docs["SPEC/PLAN"]
        Cases["21 product cases"]
        Failure["failure evidence cases"]
        Scorecard["quality scorecard"]
        Baseline["baseline diff"]
        FixedBaseline["quick/full baseline files"]
        RefreshBaseline["baseline refresh script"]
        RefreshWorkflow["baseline refresh workflow"]
        Lanes["quick/full/nightly lanes"]
        ReleaseSummary["release gate product summary"]
        ReportSummary["product report summary"]
        NightlyWorkflow["nightly workflow"]
        NightlyCases["nightly heavy cases"]
        MockToolCase["mock tool artifact capture"]
        RoleFixtureCase["EngineerCat role fixture"]
        ReviewerFixture["ReviewerCat role fixture"]
        InspectorFixture["InspectorCat role fixture"]
        ToolExecution["Reviewer/Inspector tool execution"]
        CliE2E["real CLI role E2E"]
        ServiceE2E["Dashboard/Pet service E2E"]
    end

    subgraph Next["Next"]
        Runner["replay:product"]
        Tests["product benchmark tests"]
        GateSummary["release report summary"]
        Gate["release/nightly gate wiring"]
    end

    Docs --> Cases
    Cases --> Failure
    Failure --> Scorecard
    Scorecard --> Baseline
    Baseline --> FixedBaseline
    FixedBaseline --> RefreshBaseline
    RefreshBaseline --> RefreshWorkflow
    RefreshWorkflow --> Lanes
    Lanes --> ReleaseSummary
    ReleaseSummary --> ReportSummary
    ReportSummary --> NightlyWorkflow
    NightlyWorkflow --> NightlyCases
    NightlyCases --> MockToolCase
    MockToolCase --> RoleFixtureCase
    RoleFixtureCase --> ReviewerFixture
    ReviewerFixture --> InspectorFixture
    InspectorFixture --> ToolExecution
    ToolExecution --> CliE2E
    CliE2E --> ServiceE2E
    ServiceE2E --> Runner
    Runner --> Tests
    Tests --> GateSummary
    GateSummary --> Gate
```

## Milestones

1. SPEC/PLAN baseline: completed.
2. 21 product cases: completed, with 10 release-grade cases and 11 nightly-only heavy/E2E cases.
3. `replay:product`: completed baseline.
4. product verifier expansion: partial through pass/fail validation, file presence/missing checks, denied-path observability, and reopen/blocked decision samples.
5. baseline diff: completed for missing cases, status regressions, verifier regressions, and duration regressions.
6. product lane split: completed for quick/full/nightly scripts and release gate routing.
7. fixed lane baselines: completed for quick/full release gates.
8. controlled baseline refresh: completed for quick/full lanes through `scripts/refresh-product-baseline.mjs`.
9. manual baseline refresh workflow: completed for artifact-only quick/full baseline review through `.github/workflows/product-baseline-refresh.yml`.
10. release gate product summary: completed for lane, baseline status, quality areas, risk levels, and baseline diff.
11. product report readability: completed for executive summary, quality/product/risk tables, blocking summary, case index, and per-case details.
12. nightly product evaluation workflow: completed for scheduled/manual replay and artifact upload.
13. nightly-only heavy/E2E cases: completed for multi-turn AgentSession, role-chain, artifact-validation-reopen, real CLI role command, Dashboard/Pet service status, mock tool artifact capture, and role fixture snapshot flows.
14. AgentSession mock tool artifact capture: completed for workspace-scoped artifact writes, trace artifact manifests, and validation-command evidence.
15. AgentSession role fixture snapshot: completed for EngineerCat, ReviewerCat, and InspectorCat role-aware ToolManager composition, workspace snapshot artifacts, and role-specific tool availability verifiers.
16. ReviewerCat and InspectorCat tool execution fixtures: completed for no-external-service `reviewer_eval_prepare` and `analyze_log` AgentSession tool calls.

## Next Steps

- Add deeper Dashboard/Pet user-visible workflow replay after service status E2E stays deterministic in nightly.
- Promote any nightly case to `full` only after it stays deterministic and fast across several local/nightly runs.
- Keep nightly runtime bounded as more E2E-like tool execution cases are added.

## Acceptance Criteria

- Cases run without live model credentials.
- Each run writes trace, report, manifest, and scorecard.
- Each case has at least one hard verifier.
- Product benchmark does not depend on external services.
- Optional baseline diff detects removed cases, status regressions, verifier regressions, and duration regressions.
- Quick lane runs a bounded core subset; full lane runs all release-grade product cases; nightly lane is reserved for slower future cases.
- Fixed quick/full baselines exist and are used by quick/full release gates.
- Baseline refresh runs the selected lane before writing and refuses to update baseline files unless replay status and decision both pass.
- Manual baseline refresh workflow produces review artifacts only and does not commit baseline changes automatically.
- Release gate reports expose product lane, baseline status, baseline diff, quality areas, and risk levels.
- Product Markdown reports expose executive summary, quality-area summary, product-area summary, risk summary, blocking summary, and a case index before per-case details.
- Nightly workflow runs `replay:product:nightly` on schedule/manual dispatch and uploads replay artifacts.
- Nightly lane includes slower/heavier cases that are excluded from quick/full release gates.
- Real CLI E2E cases launch the XiaoBa CLI entrypoint, capture stdout/stderr/exit code, and avoid live model credentials or external services.
- Dashboard/Pet service E2E cases launch real local services, probe loopback HTTP endpoints, stop child processes, and avoid live model credentials or external services.
- AgentSession mock tool cases write only inside the case workspace and expose artifact manifests plus real file evidence.
- AgentSession role fixture cases use the existing role-aware ToolManager composition and expose EngineerCat, ReviewerCat, and InspectorCat runtime tool snapshots as trace and file evidence.
- AgentSession tool execution fixture cases use workspace-local `fixtureFiles`, record successful role-tool calls, and avoid external services.

## Verification Log

- 2026-06-04: Added initial product benchmark plan and 3 case specs.
- 2026-06-04: Added `scripts/replay-product.ts`, `npm run replay:product`, scorecard/report output, release gate summary parsing, and test coverage.
- 2026-06-04: Added product-grade hard verifiers for turn budget, duration budget, and real file existence; deterministic artifact cases now materialize workspace files.
- 2026-06-04: Added product verifiers for role activation, visible delivery, and local validation command success.
- 2026-06-04: Added `engineer-task-product-flow` as the first EngineerCat-style product workflow case.
- 2026-06-04: Added `reviewer-gate-product-flow` as the first ReviewerCat-style product gate case.
- 2026-06-04: Added `inspector-routing-product-flow` as the first InspectorCat-style product routing case.
- 2026-06-04: Added `validation-failed-product-flow` plus `command_failed` and `file_missing` verifiers so expected validation failures and missing handoff files are product evidence.
- 2026-06-04: Verification passed for the 7-case product suite. Evidence: `npm run replay:product` wrote `data/replay-product/2026-06-04T03-28-50-307Z` with 7/7 passing; targeted product benchmark tests passed 52/52 loaded tests; `npm run docs:gate` passed 92 checks; `npm run release:gate -- --quick` passed and wrote `data/release-gates/2026-06-04T03-31-26-329Z.json`.
- 2026-06-04: Added `missing-artifact-product-flow`, `tool-denied-path-product-flow`, and `review-reopen-product-flow`; scorecards now include quality areas, risk level, blocking reasons, and recommended actions.
- 2026-06-04: Verification passed for the 10-case product suite. Evidence: `npm run replay:product` wrote `data/replay-product/2026-06-04T04-16-43-120Z` with 10/10 passing; targeted product benchmark tests passed 52/52 loaded tests; `npm run docs:gate` passed 92 checks; `npm run release:gate -- --quick` passed and wrote `data/release-gates/2026-06-04T04-20-31-802Z.json`.
- 2026-06-04: Added optional product scorecard baseline diff through `--baseline <scorecard.json>` for missing cases, new cases, status regressions, verifier regressions, and duration regressions.
- 2026-06-04: Verification passed for baseline diff. Evidence: `npm run replay:product` wrote `data/replay-product/2026-06-04T04-40-19-959Z` with 10/10 passing; `npm run replay:product -- --baseline data\replay-product\2026-06-04T04-40-19-959Z\scorecard.json` passed with `baseline_status=pass`; targeted product benchmark tests passed 53/53 loaded tests; `npm run docs:gate` passed 92 checks; `npm run release:gate -- --quick` passed and wrote `data/release-gates/2026-06-04T04-44-27-208Z.json`.
- 2026-06-04: Added product benchmark lane split. `replay:product:quick` runs 6 core cases, `replay:product:full` runs all 10 release-grade cases, and `replay:product:nightly` currently mirrors full for future scheduled expansion; quick release gate now uses quick lane and full release gate uses full lane.
- 2026-06-04: Verification passed for product lane split. Evidence: `npm run replay:product:quick` passed 6/6 and wrote `data/replay-product/2026-06-04T05-01-34-510Z`; `npm run replay:product:full` passed 10/10 and wrote `data/replay-product/2026-06-04T05-01-55-363Z`; `npm run replay:product:nightly` passed 10/10 and wrote `data/replay-product/2026-06-04T05-02-22-353Z`; targeted product benchmark tests passed 54/54 loaded tests; `npm run docs:gate` passed 95 checks; quick release gate passed with `replay_product_quick` 6/6 and wrote `data/release-gates/2026-06-04T05-06-50-244Z.json`; full release gate passed with `replay_product_full` 10/10 and full tests 210/210, writing `data/release-gates/2026-06-04T05-07-42-670Z.json`.
- 2026-06-04: Added committed quick/full baseline scorecards under `benchmarks/product/baselines`, plus `replay:product:quick:baseline` and `replay:product:full:baseline`; release gates now use fixed baselines by default.
- 2026-06-04: Verification passed for fixed quick/full baselines. Evidence: `npm run replay:product:quick:baseline` passed 6/6 with `baseline_status=pass` and wrote `data/replay-product/2026-06-04T05-47-21-864Z`; `npm run replay:product:full:baseline` passed 10/10 with `baseline_status=pass` and wrote `data/replay-product/2026-06-04T05-47-45-521Z`; targeted product benchmark tests passed 55/55 loaded tests; `npm run docs:gate` passed 99 checks; quick release gate passed with fixed quick baseline and wrote `data/release-gates/2026-06-04T05-51-46-424Z.json`.
- 2026-06-04: Enhanced release gate product summaries. Release reports now parse product lane, baseline status/run, baseline regression counts, scorecard quality areas, risk-level counts, and baseline diff from the product scorecard.
- 2026-06-04: Verification passed for release gate product summaries. Evidence: targeted release gate report tests passed 52/52 loaded tests; `npm run docs:gate` passed 99 checks; `npm run release:gate -- --quick` passed and wrote `data/release-gates/2026-06-04T06-25-38-811Z.json`; the report contains `lane=quick`, `baselineStatus=pass`, `baselineMissingCases=0`, `baselineVerifierRegressions=0`, delivery quality counts, and risk-level counts.
- 2026-06-04: Added nightly product evaluation workflow at `.github/workflows/nightly.yml` with scheduled/manual triggers, `npm run replay:product:nightly`, and replay artifact upload.
- 2026-06-04: Verification passed for nightly product evaluation automation. Evidence: `npm run docs:gate` passed 104 checks including nightly workflow schedule/manual/product replay/artifact upload checks; `npm run replay:product:nightly` passed 10/10 and wrote `data/replay-product/2026-06-04T06-39-00-956Z`.
- 2026-06-04: Added 3 nightly-only heavy cases: `multi-turn-agent-session-product-flow`, `role-chain-product-flow`, and `artifact-validation-reopen-product-flow`; added `assistant_text_contains_all` verifier for multi-step product evidence.
- 2026-06-04: Verification passed for nightly-only heavy cases. Evidence: `npm run replay:product` passed 13/13 and wrote `data/replay-product/2026-06-04T06-52-12-713Z`; `npm run replay:product:nightly` passed 13/13 and wrote `data/replay-product/2026-06-04T06-53-26-196Z`; quick/full fixed baselines still passed 6/6 and 10/10; targeted product benchmark tests passed 56/56 loaded tests; `npm run docs:gate` passed 104 checks; quick release gate passed with fixed quick baseline and wrote `data/release-gates/2026-06-04T06-58-43-799Z.json`.
- 2026-06-04: Added `mock-tool-artifact-product-flow` and AgentSession mock tool support. The runner now supports per-turn `responses`, workspace-scoped `product_write_artifact`, and synthetic artifact-capture trace events for real files created during AgentSession replay.
- 2026-06-04: Verification passed for AgentSession mock tool artifact capture. Evidence: `npm run replay:product:nightly` passed 14/14 and wrote `data/replay-product/2026-06-04T07-26-06-007Z`; targeted product benchmark tests passed 56/56 loaded tests; `npm run docs:gate` passed 104 checks; `npm run build` passed; `npm run release:gate -- --quick` passed and wrote `data/release-gates/2026-06-04T07-31-04-604Z.json`.
- 2026-06-04: Added `role-fixture-tool-snapshot-product-flow`, `roleFixture.toolManager=role_aware`, `runtime_snapshot_present`, and `role_tool_available`. Product replay now captures role-aware runtime tool snapshots as trace and workspace artifact evidence.
- 2026-06-04: Verification passed for role fixture runtime snapshots. Evidence: `npm run replay:product:nightly` passed 15/15 and wrote `data/replay-product/2026-06-04T07-55-19-691Z`; targeted product benchmark tests passed 56/56 loaded tests; `npm run build` passed; `npm run docs:gate` passed 104 checks; `npm run release:gate -- --quick` passed and wrote `data/release-gates/2026-06-04T10-59-58-728Z.json`.
- 2026-06-04: Added ReviewerCat and InspectorCat role fixture snapshot cases. Nightly product role coverage now checks role-aware runtime tool snapshots for EngineerCat, ReviewerCat, and InspectorCat.
- 2026-06-04: Verification passed for ReviewerCat and InspectorCat role fixture snapshots. Evidence: `npm run replay:product:nightly` passed 17/17 and wrote `data/replay-product/2026-06-04T11-11-41-255Z`; targeted product benchmark tests passed 56/56 loaded tests; `npm run build` passed; `npm run docs:gate` passed 104 checks; `npm run release:gate -- --quick` passed and wrote `data/release-gates/2026-06-04T11-14-21-817Z.json`.
- 2026-06-04: Added `fixtureFiles`, `tool_call_succeeded`, `reviewer-tool-execution-product-flow`, and `inspector-tool-execution-product-flow`. ReviewerCat now executes `reviewer_eval_prepare` against a tiny local Node fixture; InspectorCat executes `analyze_log` against a local runtime log fixture.
- 2026-06-04: Verification passed for ReviewerCat and InspectorCat tool execution fixtures. Evidence: `npm run replay:product:nightly` passed 19/19 and wrote `data/replay-product/2026-06-04T11-33-57-981Z`; targeted product/Logger/AnalyzeLogTool tests passed 60/60 loaded tests; `npm run build` passed; `npm run docs:gate` passed 104 checks; `npm run release:gate -- --quick` passed and wrote `data/release-gates/2026-06-04T11-41-19-710Z.json`.
- 2026-06-04: Added controlled baseline refresh automation. `scripts/refresh-product-baseline.mjs` runs quick/full replay first, refuses to write unless status and decision pass, writes normalized stable baseline JSON, and supports `--baseline-out` for review/test paths.
- 2026-06-04: Verification passed for baseline refresh automation. Evidence: `node scripts\refresh-product-baseline.mjs --lane quick --baseline-out data\replay-product-baseline-refresh\manual-quick-scorecard.json` passed and wrote a 6-case baseline from `data/replay-product-baseline-refresh/2026-06-04T12-08-54-577Z-quick-baseline-refresh`; targeted product benchmark tests passed 57/57 loaded tests; `npm.cmd run docs:gate` passed 105 checks; `npm.cmd run build` passed; `npm.cmd run release:gate -- --quick` passed and wrote `data/release-gates/2026-06-04T12-12-23-182Z.json`.
- 2026-06-04: Added the first real CLI product E2E case, `cli-role-skill-list-e2e`. Product replay now supports `mode: "cli_e2e"` by launching a real XiaoBa CLI child process, capturing stdout/stderr/exit code/duration into trace evidence, and verifying `cli_exit_zero`; the case runs `src/index.ts --role reviewer-cat skill list` without live model credentials.
- 2026-06-04: Verification passed for real CLI product E2E. Evidence: `npm.cmd run replay:product:nightly` passed 20/20 and wrote `data/replay-product/2026-06-04T12-27-59-556Z`; targeted product benchmark tests passed 57/57 loaded tests; `npm.cmd run build` passed; `npm.cmd run docs:gate` passed 105 checks; `npm.cmd run release:gate -- --quick` passed and wrote `data/release-gates/2026-06-04T12-31-32-880Z.json`.
- 2026-06-04: Added manual product baseline refresh workflow. `.github/workflows/product-baseline-refresh.yml` lets maintainers manually choose `quick` or `full`, runs `npm run replay:product:refresh-baseline`, writes review output to `data/replay-product-baseline-refresh/review/<lane>-scorecard.json`, and uploads refreshed baseline plus replay evidence as artifacts without committing changes.
- 2026-06-04: Verification passed for manual baseline refresh workflow. Evidence: `npm.cmd run docs:gate` passed 111 checks including workflow dispatch, lane choices, refresh command, `--baseline-out`, and artifact upload checks; `node scripts\refresh-product-baseline.mjs --lane quick --baseline-out data\replay-product-baseline-refresh\review\quick-scorecard.json` passed with 6 cases; `npm.cmd run build` passed; `npm.cmd run release:gate -- --quick` passed and wrote `data/release-gates/2026-06-04T12-43-22-720Z.json`.
- 2026-06-04: Improved product Markdown report readability. Reports now start with executive summary, quality-area table, product-area table, risk table, blocking summary, and case index before per-case verifier details.
- 2026-06-04: Verification passed for product report readability. Evidence: `npm.cmd run replay:product:nightly` passed 20/20 and wrote `data/replay-product/2026-06-04T12-55-13-402Z`, whose report includes the new summary sections; targeted product benchmark tests passed 57/57 loaded tests; `npm.cmd run build` passed; `npm.cmd run docs:gate` passed 111 checks; `npm.cmd run release:gate -- --quick` passed and wrote `data/release-gates/2026-06-04T12-57-49-460Z.json`.
- 2026-06-04: Added Dashboard/Pet service product E2E. Product replay now supports `mode: "service_http"` by starting real loopback services, probing expected endpoints, recording HTTP status/JSON evidence, and stopping child processes; `dashboard-pet-status-e2e` verifies Dashboard and Pet `/status` plus `/api/status` without live model credentials.
- 2026-06-04: Verification passed for Dashboard/Pet service product E2E. Evidence: `npm.cmd run replay:product:nightly` passed 21/21 and wrote `data/replay-product/2026-06-04T13-07-51-716Z`; targeted product benchmark tests passed 57/57 loaded tests; `npm.cmd run build` passed; `npm.cmd run docs:gate` passed 111 checks; `npm.cmd run release:gate -- --quick` passed and wrote `data/release-gates/2026-06-04T13-10-47-087Z.json`.

## Risks / Open Questions

- Product benchmark should not become too slow for PR quick gates.
- Deterministic product cases prove evidence contracts, not model quality.
- AgentSession product cases now have basic mock tool artifact capture, role fixture snapshots for EngineerCat/ReviewerCat/InspectorCat, and deterministic ReviewerCat/InspectorCat tool execution fixtures; next risk is keeping nightly runtime bounded as more E2E-like cases are added.
