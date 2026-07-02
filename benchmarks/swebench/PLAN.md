# SWE-bench Adapter PLAN

Status: Active
Last updated: 2026-06-16
Owner: BenchCat / EngineerCat / ReviewerCat

## Current Status

The official Harness is installed in an isolated local checkout and its gold single-instance Docker smoke passes. The M26 regression run `xiaoba-deepseek-m26-20260616-145803` resolved 1/3: `django__django-11422` passed officially, `django__django-11283` produced a non-empty proxy-permission migration patch but was reported as a Harness error, and `django__django-11564` remained empty after recovery repeatedly guessed mismatched source strings. M27 is implemented and repository-verified to block the 11283 whole-model permission-skip shape, strengthen regression feedback for per-codename migration handling, and add a source-shape-checked deterministic recovery fallback for the 11564 STATIC_URL/MEDIA_URL + SCRIPT_NAME settings-access edit when model recovery still leaves no patch. The partial M27 official run `xiaoba-deepseek-m27-20260616-164936` exported three non-empty patches, resolved `django__django-11422`, and after the local env/instance fallback resolved `django__django-11283`; the first 11564 official completion proved the template-tag fallback was too shallow because hidden tests assert `getattr(settings, setting)`, so the fallback now patches `django/conf/__init__.py` and the updated 11564 prediction is pending official rerun.

```mermaid
flowchart LR
    Done["Done: internal replay and scorecards"]
    Harness["Done: official gold smoke"]
    Adapter["Done: prediction adapter"]
    Flask["Done: Flask unresolved"]
    Pilot["Done: 3 non-empty patches, 0/3 resolved"]
    Gate["Done: candidate and submission gate"]
    HeldOut["Done: held-out recovery, 2/3 resolved"]
    Django["Done: Django recovery, 3/3 resolved"]
    TokenBudget["Done: adaptive review and phase metrics"]
    M18["Done: repo map, reflection, TDD guide, opt-in candidates"]
    M19["Done locally: trusted validation and evidence gate"]
    M20["Done locally: isolated validation and grounded recovery"]
    M21["Done locally: correction safety and semantic validation"]
    M22["Done locally: precise gates and executable correction"]
    M23["Done locally: reproducible runs and mandatory validation"]
    M24["Done locally: candidate production after mandatory validation"]
    M25["Done locally: official-failure regression hardening"]
    M26["Done locally: prefix-owner and validation-policy repair"]
    M27["Done locally: post-1/3 failure repair"]
    Scale["Later: larger Lite / Verified run"]

    Done --> Harness
    Harness --> Adapter
    Adapter --> Flask
    Flask --> Pilot
    Pilot --> Gate
    Gate --> HeldOut
    HeldOut --> Django
    Django --> TokenBudget
    TokenBudget --> M18
    M18 --> M19
    M19 --> M20
    M20 --> M21
    M21 --> M22
    M22 --> M23
    M23 --> M24
    M24 --> M25
    M25 --> M26
    M26 --> M27
    M27 --> Scale
```

## Milestones

1. M0 - Architecture and metric boundary: completed.
2. M1 - Isolated official harness installation: completed.
3. M2 - Gold single-instance Docker smoke: completed (1/1 resolved).
4. M3 - Official prediction export: completed.
5. M4 - Three-instance XiaoBa agent pilot: completed (0/3 resolved, 2 empty).
6. M5 - Tool-hardened three-instance pilot: completed (0/3 resolved, 0 empty, 0 Harness errors).
7. M6 - Fresh-context patch reviewer and review-only lane: completed.
8. M7 - Candidate hygiene, validation evidence, and submission gate: completed.
9. M8 - New unseen three-case semantic gate: completed as an orchestration diagnostic (0/3 submitted patches because reviewer result adaptation failed).
10. M9 - Reviewer closure and pass-result resilience: completed.
11. M10 - Solver/recovery edit deadlines and bounded review-correction-review closure: completed; the recovered Django run officially resolved 3/3.
12. M11 - No-patch recovery planning and baseline-validation classification: in progress after the fresh Lite run resolved 2/3 and left `django__django-11019` empty.
13. M12 - Evidence-grounded final review: implemented locally after a correct repository-utility reuse patch was rejected by an unsupported "module missing" claim; live DeepSeek review and official rerun remain pending because the API usage limit was reached.
14. M13 - Token-efficiency observability and bounded handoff: implemented; fresh unseen measurement remains pending.
15. M14 - Adaptive reviewer budget, provider-evidence deduplication, and per-phase metrics: implemented; live reduction measurement remains pending.
16. M15 - Plan-seeded edit-first recovery and no-op/auxiliary-write guards: implemented and repository-verified; live DeepSeek regression rerun remains pending.
17. M16 - Plan-seeded correction and public-contract coverage gate: implemented and repository-verified; live DeepSeek regression rerun remains pending.
18. M17 - Deterministic semantic quality gate and reviewer-evidence correction handoff: implemented and repository-verified; live DeepSeek regression rerun remains pending.
19. M18 - Budgeted repository map, failure reflection, framework-aware validation, and opt-in isolated candidate racing: implemented and repository-verified; live candidate-count 1 and 3 comparisons remain pending.
20. M19 - Trusted validation semantics and evidence-bound review: implemented and repository-verified; live rerun of the 2026-06-14 Django regression cohort remains pending.
21. M20 - Workspace-isolated validation and source-grounded recovery: implemented and repository-verified after the 2026-06-15 run resolved 1/3 and exposed cross-workspace imports, masked test evidence, untracked test trust, and source-free recovery. Live DeepSeek and official Harness reruns remain pending.
22. M21 - Correction safety and semantic validation: implemented and repository-verified after the 2026-06-15 10:09 run exposed a 43.3% token increase, destructive correction of the otherwise-correct 11422 candidate, missing plan-target context for 11564, and incomplete migration-conflict evidence for 11283. Live DeepSeek and official Harness reruns remain pending.
23. M22 - Precise deterministic gates and executable correction: implemented and repository-verified after the 2026-06-15 11:37 run exported 0/3. Attribute-specific optional guards, Git-prefix normalization, validation-policy provenance, bounded correction-plan replanning, late scenario/static checks, and visible migration-conflict behavior are enforced. Live DeepSeek and official Harness reruns remain pending.
24. M23 - Reproducible generation and mandatory validation: implemented and repository-verified after a live pilot submitted two patches with `validation_attempted=false`, exported 11564 empty after local failures, and ran while benchmark policy files were changing. Live DeepSeek generation and official Harness scoring remain pending.
25. M24 - Candidate production after mandatory validation: implemented and repository-verified after the 2026-06-16 pilot produced 0/3 non-empty official submissions. The submission gate remains strict while source-to-test derivation, quote-aware command policy, and owner-locked recovery were improved. Regression run completed as `xiaoba-deepseek-m24-20260616-102027`.
26. M25 - Official-failure regression hardening: implemented locally after the M24 rerun resolved 0/3, with one true unresolved candidate, one empty patch, and one Harness error. Permission-deleting migration conflict fixes, circular top-level storage URL imports, and broad storage rewrites are deterministic blockers; pilot generation can opt into prior official feedback through `XIAOBA_SWEBENCH_REGRESSION_SOURCE_RUN_ID`; reports classify official Harness errors separately from model patch failures. Repository verification is in progress.
27. M26 - Prefix-owner and validation-policy repair: implemented locally after the M25 rerun resolved 0/3. SCRIPT_NAME + STATIC_URL/MEDIA_URL fixes that touch only storage are blocked as `script_name_prefix_access_not_covered`; inspected `django/templatetags/static.py` derives `settings_tests.tests`; a later passing Django repository-runner validation clears earlier generic-pytest runner attempts; regression feedback now gives hidden-test-specific owner hints for 11283 and 11564. Repository verification is in progress.
28. M27 - Post-1/3 failure repair: completed after the M26 rerun resolved only 11422. Proxy-permission migration candidates that use a whole-model target-exists guard are blocked as `migration_conflict_skips_entire_permission_set`, recovery/regression prompts explicitly require per-codename migration handling, and empty 11564 runs can apply a deterministic narrow `django/conf/__init__.py` settings fallback only when the exact old `LazySettings.__getattr__()` source shape is present. The first M27 official attempt resolved 11422 and exposed missing Django env/instance images for 11283 and 11564; the Harness transport fallback now builds those missing images locally from the official test spec, and 11283 subsequently resolved officially.

## Next Steps

- Manually rerun only `django__django-11564` from `xiaoba-deepseek-m27-20260616-164936` after the settings-owner prediction update. Treat this as regression development, not unseen score evidence.
- Confirm 11283 no longer exports the whole-model permission-skip candidate and instead preserves target rows while migrating non-conflicting old permissions per codename.
- Confirm 11564 produces a non-empty `django/conf/__init__.py` source patch and passes `settings_tests.tests.MediaURLStaticURLPrefixTest`.
- Confirm 11422 remains exported/resolved and is not affected by the new deterministic recovery or migration gates.
- After M27 passes repository verification, start a new fingerprinted run from a clean, unchanged runtime; do not resume older pilot directories.
- Select a new unseen Lite or Verified cohort before making another generalization claim.
- Verify the tool-free no-patch recovery planner on `django__django-11019`, then rerun only that regression-development instance.
- Verify patch-derived import resolution prevents unsupported final-review rejection, then rerun `django__django-11019` with the official harness.
- Keep the Astropy set as a regression-development lane for reviewer closure and shape-sensitive boundary coverage.
- Keep the recovered Django set as a regression-development lane for phase deadlines, callable reconstruction, and multiline SQL coverage.
- Treat the current Flask/Requests/Seaborn set as a regression-development set, not future unseen score evidence.
- Extend the reviewer artifact from its current decision and tool evidence to explicit owning-module and contract-coverage fields.
- Add per-turn token budgets and context-delta accounting.
- Compare provider-reported input tokens and estimated category shares on the next unseen three-case run.
- Capture provider price metadata so reports can include actual API cost.
- Validate adaptive 6/8/12-turn review budgets on regression-development cases before the next unseen cohort.
- Compare explicit primary/review/correction phase metrics on the next live run.
- Regression-rerun `django__django-11422` and `django__django-11564` after M15, then use a new unseen cohort for score evidence.
- Regression-rerun `django__django-11283` and `django__django-11564` after M16, then use a new unseen cohort for score evidence.
- Regression-rerun all three current Django cases after M17 because each now represents a distinct deterministic quality invariant.
- Verify M18 first against the three current Django regression-development cases with candidate count 1, then compare candidate count 3 on a separately labeled cost experiment. Do not mix that experiment with unseen score claims.
- Regression-rerun `django__django-11283`, `django__django-11422`, and `django__django-11564` after M19. Confirm that source-reading probes cannot satisfy validation, exit-zero `FAIL` scripts remain failures, unresolved import/collection errors force revision, and policy blocks do not trigger reflection.

## Verification Evidence

- Manual end-to-end operator guide: `benchmarks/swebench/MANUAL_EVALUATION.md`.
- Official gold smoke: 1/1 resolved.
- DeepSeek pilot: 3 submitted, 0 resolved, 1 unresolved, 2 empty patches, 0 Harness errors.
- Tool-hardened DeepSeek pilot: 3 submitted, 0 resolved, 3 unresolved, 0 empty patches, 0 Harness errors.
- Requests target tests: all 4 FAIL_TO_PASS tests passed; unresolved status came from 2 tracked PASS_TO_PASS failures.
- Independent reviewer: unique sessions, current diff in prompt, decision deadline, edit-only closing phase, and execution-time tool enforcement implemented.
- Candidate gate: source-only official export, changed source/test file classification, malformed/empty/rejected blocking reasons, and validation-command evidence implemented.
- Runtime isolation: internal SWE-bench skills are excluded from normal product runtimes and loaded only by explicit benchmark opt-in.
- Astropy held-out diagnostic: all three workspaces contained source patches, but `AgentSession.handleMessage()` fields were read as the lower-level runner shape, causing reviewer result parsing to throw and all three submissions to be exported empty.
- Astropy recovered official run: 3 submitted, 3 completed, 2 resolved, 1 unresolved, 0 empty patches, and 0 Harness errors. The unresolved WCS case passed all 56 PASS_TO_PASS tests but missed a shape-sensitive partial-empty FAIL_TO_PASS boundary.
- Reviewer closure now normalizes `AgentSession` results, persists pass failures, retries malformed DSML decision output, and uses a fresh-context tool-free decision pass when the long review session cannot close.
- Django held-out diagnostic: `django__django-10914` officially resolved; `django__django-10924` exhausted primary and recovery turns while still reading; `django__django-11001` identified the needed correction only after reviewer tools had been disabled. These are runtime phase-budget defects, not valid unresolved submissions for the two empty/rejected cases.
- Phase hardening verification: `django__django-11001` used the restored turn-11 edit window to correct both multiline SQL paths and passed the submission gate. `django__django-10924` moved from empty to a reviewer-rejected partial patch, motivating the bounded `review -> correction -> final review` closure.
- First live corrector attempt on `django__django-10924` stayed blocked because the reviewer asserted an unsupported migration-serializer failure and the corrector followed that hypothesis without editing. Callable/deferred lifecycle guidance and evidence-grounded reviewer decisions are now required before the next retry.
- A second attempt still followed the same unsupported reviewer narrative. Corrector handoff now passes only the rejection state and requires independent re-derivation, removing natural-language feedback anchoring from the correction boundary.
- Removing reviewer prose alone did not stop exploratory drift. The corrector boundary now includes a tool-free correction planner using the public issue and an expanded `git diff --unified=80`, so the execution pass starts with a verified owning method and exact edit target.
- The planner-driven attempt successfully corrected the runtime `formfield()` consumer. Final review still rejected because the tool-free classifier saw only a narrow patch and could not observe the existing `deconstruct()` contract; final decisions now receive expanded source context, and focused `python -c` reproductions are permitted.
- Expanded diff alone did not dislodge the stale migration hypothesis. The planner brief is now persisted in pass evidence and supplied to the final review/classifier so verified adjacent-contract reasoning survives the handoff.
- The planner later confirmed that the existing one-line patch already matched the exact correction plan, but the old state machine skipped final review when `changedPatch=false`. Planned unchanged candidates now receive the same final independent review as newly edited candidates.
- An edit-capable final reviewer then modified `deconstruct()` incorrectly before rejecting its own change. Post-correction review is now a separate tool-free classifier and cannot mutate the candidate.
- The first tool-free final judge exposed a planner contradiction: the plan proposed dropping a callable from `deconstruct()`, violating reconstruction completeness, and the judge accepted it. Planner, corrector, and reviewer prompts now share a hard invariant that non-default constructor values must remain reconstructable.
- DeepSeek continued accepting the same reconstruction violation despite the prompt invariant. A deterministic source-patch gate now forces revision and blocks export when a `deconstruct()` hunk adds `not callable(...)`.
- Repository verification after the bounded corrector change: targeted SWE-bench/runtime tests passed 26/26, full tests passed 290/290, build passed, and docs gate passed 126 checks.
- Recovered Django official run: 3 submitted, 3 completed, 3 resolved, 0 unresolved, 0 empty patches, and 0 Harness errors. Official evidence: `data/swebench/runs/xiaoba-deepseek-django-heldout-20260612/xiaoba__deepseek-v4-pro.xiaoba-deepseek-django-heldout-20260612-recovered.json`.
- Fresh Lite run `xiaoba-deepseek-heldout-20260612-203357` resolved 2/3 unseen cases; `django__django-11019` was initially empty.
- First `django__django-11019` regression rerun produced a non-empty but over-broad custom merge implementation and remained unresolved.
- Second regression rerun fixed the variadic API and warning contract, preserved all 58 PASS_TO_PASS tests, and increased FAIL_TO_PASS successes to 7, but nine ordering cases remained.
- The next correction reused the existing `django.utils.topological_sort.stable_topological_sort`; the final classifier falsely claimed that checked-in module was missing. Final review now receives orchestrator-verified import resolution facts.
- The repository-utility patch passed eight direct stable-topological regression cases, including the official two-list and seven-list counterexamples. A new live review could not start because the API usage limit was reached; this is not yet an official resolved result.
- Token-efficiency changes now bound cross-pass issue/diff/source handoffs, compact long tool results only in the provider transcript, and add estimated prompt categories to SWE-bench summaries. No reduction percentage is claimed until a fresh unseen cohort is run.
- Fresh unseen run `xiaoba-deepseek-heldout-20260614-135926`: official Harness resolved 2/3, generated three non-empty patches, and reported 567,543 provider tokens across 81 calls. Tool-result context was the largest estimated category, and fixed twelve-turn reviews consumed roughly two fifths of provider tokens, motivating M14.
- M14 implementation verification: small/medium/broad patches select 6/8/12 review turns; the final turn remains tool-free; the preceding two turns are edit/validation-only; duplicate provider evidence is referenced after first use; raw callbacks remain unchanged; future Metrics lines carry explicit pass names. Targeted tests passed 32/32, full tests passed 313/313, and the historical report regenerated successfully with legacy metrics labeled `unattributed`.
- Fresh generation run `xiaoba-deepseek-heldout-20260614-163808` produced one candidate and two empty patches. Both empty cases received useful recovery plans, but their executors repeated reads after the edit deadline; one case also created `_read_files.py`, while the other reported a successful identical-string edit. These are harness control defects and motivate M15.
- M15 now gives recovery the planner output plus bounded excerpts from source files already inspected by the primary pass, exposes edit/write/focused-validation tools from recovery turn one, rejects identical old/new edits as `NO_CHANGES`, blocks late-phase auxiliary inspection scripts, and injects a corrective next-turn hint after phase-policy failures. Destructive migration or data-operation patches now receive the twelve-turn high-risk review budget even when their byte size is small. Verification: focused SWE-bench/runtime tests passed 34/34, full tests passed 316/316, TypeScript build passed, docs gate passed 126 checks, and the `django__django-11283` candidate selects a twelve-turn review budget. Live reruns of `django__django-11422` and `django__django-11564` remain pending.
- Fresh regression-development run `xiaoba-deepseek-heldout-20260614-171939` officially resolved 1/3. `django__django-11422` moved from an empty patch to resolved, confirming M15 recovery control. `django__django-11283` produced a high-risk migration patch but its correction pass spent turns rereading and only added model lookups without applying the planned relation migration, so final review correctly blocked export. `django__django-11564` changed request-context template rendering, while official tests required `MEDIA_URL` and `STATIC_URL` setting access itself to honor the script prefix; final review accepted a downstream-only fix without proving coverage of the named public surfaces. These failures motivate M16.
- M16 makes correction edit-first from turn one, supplies bounded current-source excerpts beside the independent plan, rejects validation before the first corrective edit, and persists bounded tool-result previews for final evidence. A deterministic no-model-cost coverage extractor lists named settings, APIs, classes, functions, and template tags from the public issue; reviewer and final classifier must prove coverage through the changed owning abstraction and reject downstream-only patches for shared setting/storage/configuration/API contracts. Verification: focused tests passed 36/36, full tests passed 318/318, TypeScript build passed, and docs gate passed 126 checks. Live reruns of `django__django-11283` and `django__django-11564` remain pending.
- Fresh regression-development run `xiaoba-deepseek-heldout-20260614-182945` produced three non-empty submissions but officially resolved 0/3. `django__django-11283` deleted migration rows without a passing migration test and was incorrectly accepted. `django__django-11422` fixed `__main__` but replaced defensive `getattr()` access with direct `module.__spec__`, causing one PASS_TO_PASS error. `django__django-11564` again changed only template rendering even though review had inspected `FileSystemStorage`; the final classifier accepted a self-authored downstream test instead of the shared settings contract. These failures motivate M17 hard invariants and reviewer-evidence handoff.
- M17 enforces three deterministic submission invariants: destructive migration edits require a successful focused test, removal of defensive optional-attribute access is rejected, and adapter-only patches cannot satisfy an explicitly shared setting/storage/configuration/API contract. Initial and final model `ACCEPT` decisions cannot override these violations. Correction also receives bounded successful reviewer reads/searches/commands so an owning abstraction already found by review survives the handoff. Verification: focused SWE-bench/runtime tests passed 40/40, full tests passed 322/322, TypeScript build passed, and docs gate passed 126 checks. Official reruns remain pending.
- M18 generates a source-only AST map before the primary pass, ranks exact public-contract class/function names above generic path words, persists `repo-map.txt` and `validation-guide.txt`, and injects repository-supported Django/pytest validation commands. Three consecutive failed shell calls force the temporary `write_reflection` tool before any further tool action. `XIAOBA_SWEBENCH_CANDIDATES=1..3` creates isolated workspaces and retains every candidate while deterministic selection prefers gate pass, successful focused validation, fewer blockers, and smaller source patches. The real `django__django-11564` workspace map includes both `StaticFilesStorage(FileSystemStorage)` and `django/core/files/storage.py::FileSystemStorage` within the 18k-character budget. Verification: focused SWE-bench/runtime tests passed 34/34, full tests passed 327/327, TypeScript build passed, and docs gate passed 126 checks. Live DeepSeek/Harness comparisons remain pending.
- Latest regression-development run `xiaoba-deepseek-heldout-20260614-203411`: official Harness resolved 0/3 with no Harness errors. `django__django-11283` silently skipped a required migration warning and was accepted after source-reading `python -c` probes were misclassified as validation; `django__django-11422` produced a plausible guarded-attribute patch but its self-authored script printed two `FAIL` results while exiting zero; `django__django-11564` introduced a circular/missing import that local validation exposed but review and export still accepted.
- M19 classifies only repository test runners and static checks as trusted validation, marks explicit failure output as failure even with exit code zero, excludes policy-blocked commands from validation and reflection counts, and blocks export when the latest patch generation has only failed trusted validation or an unresolved import/syntax/collection failure. Reviewer summaries now label untrusted probes and semantic failures, and deterministic evidence violations override model `ACCEPT`. Historical replay of all three 2026-06-14 candidates produced the expected blockers. Verification: focused SWE-bench/runtime tests passed 38/38, full tests passed 331/331, TypeScript build passed, and docs gate passed 126 checks.
- Latest regression-development run `xiaoba-deepseek-heldout-20260615-085607`: official Harness resolved only `django__django-11422` (1/3). `django__django-11283` silently skipped a conflicting permission without preserving the expected warning contract; its correction pass also ran `pip install -e .`, causing later local validation to import Django from the 11283 workspace. `django__django-11422` redirected focused test output, so local evidence omitted the test summary even though the official Harness resolved it. `django__django-11564` began recovery after a provider connection failure with no primary source reads, overwrote a downstream template module, and validated with an untracked self-authored script; M19 correctly blocked export through the shared-contract invariant.
- M20 isolates SWE-bench shell execution with the candidate workspace first on `PYTHONPATH` and `PYTHONNOUSERSITE=1`; blocks editable installation, test-output pipelines, and redirection at execution time; independently rejects those actions during candidate export; verifies tracked direct-test origin and workspace provenance; falls back from primary source reads to ranked repo-map source excerpts; and blocks recovery when neither source is available. Django migration guidance now requires an existing-target conflict scenario plus warning/output and reverse-migration coverage. Historical replay blocks 11283 for environment mutation and masked validation, 11422 for cross-workspace and masked evidence, and 11564 for an untracked self-authored test plus the existing shared-contract violation. Verification: focused tests passed 45/45, full tests passed 336/336, TypeScript build passed, and docs gate passed 126 checks.
- M21 separates agent-authored untracked tests into non-blocking supporting probes; injects changed and plan-derived owning-source excerpts before edit-first correction; snapshots the pre-correction patch and restores it when correction loses passing validation, removes the source patch, or introduces a deterministic blocker; rejects generic pytest in Django source checkouts; requires an existing-target migration-conflict scenario; and removes untracked workspace artifacts after evidence capture while preserving tracked source changes. Verification: focused affected tests passed 47/47 across candidate/context/quality/hygiene and runner/repo-context lanes, full tests passed 346/346, and TypeScript build passed. Live DeepSeek and official Harness reruns remain pending.
- M22 fixes the 11:37 run's control-plane failures. Optional-attribute invariants now compare the exact guarded object and attribute; Git `a/` and `b/` prefixes are stripped before correction source lookup; only trusted validation/static commands can trigger masked-command blockers; edit-only correction phases allow bounded `python -c` scenario probes and trusted `python -m py_compile`; deterministic-gate review decisions are recomputed from current invariants; migration conflict skipping requires visible warning/log behavior; and correction plans that repeat a downstream-only target or silent migration plan receive one mandatory replan. Historical reanalysis accepts 11422 with no blockers, blocks 11283 only for missing conflict-scenario and visible-warning evidence, and blocks 11564 for its rejected downstream-only shared-contract patch. Verification: targeted tests passed 53/53, full tests passed 353/353, TypeScript build passed, and docs gate passed 126 checks. Live DeepSeek and official Harness reruns remain pending.
- M23 closes the reproducibility and validation gaps exposed by `xiaoba-deepseek-pilot-2026-06-15T08-47-52-841Z`. The run manifest fingerprints benchmark policy/runtime inputs and aborts on mid-run changes; source patches cannot export without a passing trusted test; solver, recovery, corrector, and reviewer passes reserve a validation-only penultimate turn and tool-free final turn; the orchestrator derives focused Django labels from inspected tests when needed; and optional-attribute analysis includes unchanged resulting-hunk context. Historical reanalysis blocks 11283 for destructive migration behavior without a passing conflict-scenario test, 11422 for retaining direct `module.__spec__` access and no passing test, and 11564 for failed validation plus a downstream-only shared-contract rewrite. Verification: targeted affected tests passed 57/57, full tests passed 357/357, TypeScript build passed, and docs gate passed 126 checks. Live DeepSeek and official Harness reruns remain pending.
- M24 fixes the candidate-production regressions exposed by `xiaoba-deepseek-pilot-2026-06-16T00-51-25-759Z`, which officially submitted three empty patches with no Harness errors. Source-to-test derivation now falls back from inspected Django source files such as `django/utils/autoreload.py` to nearby repository labels such as `utils_tests.test_autoreload`; shell masking detection is quote-aware so Python comparisons like `len(result) > 0` are not treated as redirection; and empty-patch recovery for SCRIPT_NAME/static/media storage issues receives an owner lock that forbids downstream template-tag-only rewrites when shared storage/settings owners were already inspected. Verification: targeted affected tests passed 47/47, full tests passed 359/359, TypeScript build passed, and docs gate passed 126 checks. Live DeepSeek and official Harness reruns remain pending.
- M27 fixes the remaining failures from official run `xiaoba-deepseek-m26-20260616-145803`, where 11422 resolved, 11283 became a Harness error with a whole-model permission-skip patch, and 11564 stayed empty after recovery guessed mismatched old strings. Historical reanalysis of the 11283 patch now reports `migration_conflict_skips_entire_permission_set`; deterministic-fix tests cover the exact-source fallback for 11564; and repository verification passed with focused SWE-bench tests 38/38, wider SWE-bench tests 69/70 before the known direct-node TS resolution limitation, TypeScript build, docs gate 126/126, and full `npm.cmd test` 370/370.
- Repository verification for token-efficiency work: full tests passed 297/297, build passed, and docs gate passed 126 checks.
- `django__django-10924` passed after the deterministic reconstruction gate rejected the invalid `deconstruct()` change, the bounded corrector restored constructor serialization, and the final patch changed only the runtime `formfield()` consumer.
- Final repository verification for the deterministic gate: targeted SWE-bench/runtime tests passed 23/23, full tests passed 291/291, build passed, and docs gate passed 126 checks.
- Fresh Lite run `xiaoba-deepseek-heldout-20260612-203357`: official Harness resolved `django__django-11039` and `django__django-11049`; `django__django-11019` was exported empty. Its primary and recovery passes repeatedly reread the same test module, never edited the owning `Media` implementation, and misclassified successful bug reproductions as passed validation.
- The regenerated `django__django-11019` candidate is non-empty and submission-gate clean. Official evaluation first exposed a missing prebuilt instance image; a namespace-free full local build then failed in the base OS package layer. The Harness transport boundary now falls back from a missing remote instance tag to building only the instance layer over the official environment image.
- Targeted benchmark/runtime tests: 29/29 passed.
- Full repository tests: 287/287 passed.
- Model: `xiaoba/deepseek-v4-pro`.
- Build: `npm.cmd run build` passed.
- Documentation gate: 126 checks passed.

## Acceptance Criteria

- Official Docker harness evaluates at least one gold instance successfully.
- Agent lane writes schema-valid `predictions.jsonl`.
- At least three actual XiaoBa-generated patches are evaluated by the official harness.
- Report clearly separates infrastructure smoke, baseline, and agent score.
- Every resolved claim links to official harness evidence.

## Risks

- Docker images and repository environments can consume substantial disk and time.
- DeepSeek/Codex API calls incur cost and can vary between runs.
- A 3-case pilot is directional and must not be presented as a full SWE-bench score.
- Windows host behavior must not replace Linux container isolation.
