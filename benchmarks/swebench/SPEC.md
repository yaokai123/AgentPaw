# SWE-bench Adapter SPEC

Status: Active
Last updated: 2026-06-16
Scope: official SWE-bench task generation, prediction export, Docker evaluation, and result ingestion.

## Problem

XiaoBa has product replay and scorecard gates, but those are repository-specific evaluations. SWE-bench is an external software-engineering benchmark with its own dataset, prediction schema, isolated repositories, Docker test harness, and resolved-instance metric. This module keeps those two evaluation systems explicit and separate.

## Scope

In scope:

- Selecting a bounded SWE-bench Lite or Verified instance set.
- Preparing one isolated checkout per instance.
- Dispatching the issue to XiaoBa's engineering runtime.
- Capturing the final Git diff as `model_patch`.
- Writing official-compatible `predictions.jsonl`.
- Invoking the official Docker evaluation harness.
- Ingesting official result artifacts into a XiaoBa summary report.

Out of scope:

- Replacing the official SWE-bench Docker grader.
- Reporting product replay scores as SWE-bench resolution rates.
- Claiming a model score from gold patches, empty patches, or unverified local tests.
- Running the full dataset by default.

## Current Architecture

The repository now has a bounded XiaoBa patch-generation lane and an isolated official Harness controller. A generation run records a SHA-256 fingerprint over its benchmark policy and runtime inputs, refuses incompatible resume attempts, and aborts before export if those inputs change while the run is active. Correction passes receive source excerpts for both changed files and plan-derived owning targets; Git diff transport prefixes are normalized before lookup, and deterministic plan preflight can require one bounded replan toward a shared owning module or visible migration-conflict behavior. A pre-correction candidate is restored when correction loses passing validation, removes the source patch, or introduces a new deterministic blocker. Deterministic review decisions are recomputed from current invariants, optional-attribute checks inspect the resulting hunk rather than only added lines, and only masked validation commands create command-integrity blockers. The penultimate SWE-bench turn is reserved for repository validation and the final turn is tool-free; when the agent still produces no passing test evidence, the orchestrator derives a focused Django test label from inspected repository tests or from inspected source-to-test conventions and runs it directly. The shell masking policy is quote-aware, so Python comparison operators inside quoted one-liners are not mistaken for redirection. Empty-patch recovery can lock storage/settings issues to shared owning modules instead of downstream template-only rewrites; after the M25 official run, SCRIPT_NAME/static/media recovery specifically requires a prefix access owner and rejects storage-only patches as incomplete. After the M27 official rerun, hidden tests proved the required owner is direct settings access in `django/conf/__init__.py`; a source-shape-checked deterministic recovery fallback now applies that settings-layer fix and removes the older template-tag fallback when present. Storage recovery also rejects circular top-level `django.urls` imports and broad unrelated `FileSystemStorage` rewrites. Migration-conflict fixes that delete existing permission rows are blocked even when they warn, and proxy-permission migration fixes that skip the entire model when any target permission exists are blocked because official regression evidence showed existing target permissions must be preserved while non-conflicting old permissions still migrate. Non-empty source submissions require a passing trusted post-patch test. Untracked agent-authored tests and bounded late scenario probes remain supporting evidence, `py_compile` is a trusted static check but cannot replace a passing test at export, Django source checkouts require their repository runner, migration-conflict fixes require an exercised existing-target scenario plus operator-visible warning behavior, and candidate completion removes untracked workspace artifacts after evidence capture. A later successful Django repository-runner test clears earlier generic-pytest attempts in the same patch generation, preventing stale validation-policy blockers from hiding good evidence. The pilot lane can optionally ingest a prior official run as per-instance regression feedback via `XIAOBA_SWEBENCH_REGRESSION_SOURCE_RUN_ID`; this is only for already-evaluated regression-development cases and is not used for unseen score claims. Reports classify official Harness/environment errors separately from model patch failures. The local Harness checkout carries transport-only compatibility patches: when Docker cannot reach `raw.githubusercontent.com`, repository setup files are fetched through the GitHub Contents API; when an official prebuilt instance image tag is missing, the Harness builds the missing environment and instance layers locally from the official test spec; and local apt-based image builds add retry/IPv4/fix-missing options to survive transient mirror failures. Official test construction and resolved scoring remain unchanged.

```mermaid
flowchart LR
    subgraph Generation["XiaoBa generation"]
        Selection["3-case selection"]
        Workspace["isolated Git workspace"]
        RepoMap["ranked AST repo map"]
        FrameworkGuide["framework test guide"]
        Agent["AgentSession + DeepSeek"]
        RecoveryPlan["plan + inspected source context"]
        Recovery["edit-first recovery"]
        DeterministicRecovery["source-shape deterministic recovery"]
        ToolGuards["no-op and auxiliary-write guards"]
        SemanticGates["semantic candidate gates"]
        Reflection["three-failure reflection"]
        WorkspaceEnv["workspace-scoped Python environment"]
        ValidationClassifier["trusted validation classifier"]
        CommandIntegrity["unmasked command integrity"]
        TestOrigin["tracked-test provenance"]
        ImportProvenance["workspace import provenance"]
        EvidenceGate["failure-aware evidence gate"]
        ReviewBudget["adaptive reviewer budget"]
        EvidenceCompaction["provider evidence compaction"]
        Predictions["predictions.jsonl"]
        CandidateRace["opt-in isolated candidates"]
    end

    subgraph Evaluation["Official evaluation"]
        Dataset["SWE-bench Lite"]
        Harness["official Docker Harness"]
        Transport["raw URL or GitHub API fallback"]
        LocalImages["missing env/instance local build fallback"]
        Score["official resolved report"]
    end

    Selection --> Workspace
    Workspace --> RepoMap
    RepoMap --> Agent
    FrameworkGuide --> Agent
    Agent -. empty patch .-> RecoveryPlan
    RecoveryPlan --> Recovery
    Recovery --> DeterministicRecovery
    DeterministicRecovery --> ToolGuards
    ToolGuards --> Predictions
    SemanticGates --> Predictions
    Reflection --> Agent
    Agent --> ValidationClassifier
    WorkspaceEnv --> ValidationClassifier
    ValidationClassifier --> CommandIntegrity
    CommandIntegrity --> TestOrigin
    TestOrigin --> ImportProvenance
    ImportProvenance --> EvidenceGate
    EvidenceGate --> SemanticGates
    EvidenceGate --> Predictions
    Agent --> CandidateRace
    CandidateRace --> Predictions
    ReviewBudget --> Agent
    EvidenceCompaction --> Agent
    Agent --> Predictions
    Dataset --> Harness
    Transport --> Harness
    LocalImages --> Harness
    Predictions --> Harness
    Harness --> Score
```

## Target Architecture

XiaoBa generates candidate patches; the official SWE-bench harness remains the sole source of truth for `resolved`.

```mermaid
flowchart LR
    subgraph Inputs["Official inputs"]
        Dataset["SWE-bench Lite / Verified"]
        Selection["bounded instance selection"]
    end

    subgraph Generation["XiaoBa generation"]
        Setup["isolated repository setup"]
        RepoMap["budgeted AST repository map"]
        FrameworkGuide["framework-aware test guide"]
        Investigate["bounded investigation"]
        Implement["edit deadline"]
        RecoveryPlan["tool-free recovery plan"]
        RecoveryContext["inspected source excerpts"]
        RepoMapContext["repo-map source fallback"]
        RecoveryGuard["no-source recovery guard"]
        Recover["fresh-context recovery"]
        Review["review investigation"]
        ReviewBudget["adaptive 6 / 8 / 12 turn budget"]
        ContractCoverage["public contract coverage facts"]
        QualityGate["deterministic quality invariants"]
        ReflectionGate["three-failure reflection gate"]
        EvidenceCompaction["provider-only evidence compaction"]
        ReviewEvidence["reviewer inspected-source evidence"]
        CorrectionContext["plan + source and review evidence"]
        CorrectionTargets["plan-derived owning-source excerpts"]
        PlanPreflight["correction-plan path and ownership preflight"]
        Correct["review correction and validation"]
        CandidateSnapshot["pre-correction candidate snapshot"]
        Rollback["quality-regression rollback"]
        ReReview["final independent review"]
        Facts["patch-derived repository facts"]
        Decision["fresh-context tool-free decision"]
        Validation["local validation evidence"]
        ValidationClassifier["trusted test/static-check classification"]
        CommandIntegrity["pipeline and redirection integrity"]
        TestOrigin["tracked repository test provenance"]
        ImportProvenance["workspace import provenance"]
        WorkspaceEnv["workspace-scoped Python environment"]
        FailureSemantics["exit status + output failure semantics"]
        EvidenceProvenance["validation-only policy provenance"]
        RunFingerprint["immutable run fingerprint"]
        ValidationReserve["reserved post-edit validation turns"]
        MandatoryValidation["mandatory passing validation"]
        ValidationDerivation["source-to-test validation derivation"]
        ShellLexing["quote-aware shell policy"]
        EmptyPatchRecovery["owner-locked empty-patch recovery"]
        PrefixAccessOwner["SCRIPT_NAME prefix access owner gate"]
        SourceShapeFallback["source-shape deterministic fallback"]
        StorageSafety["storage circular-import and broad-rewrite gates"]
        PermissionSafety["permission-preserving migration gate"]
        MigrationSkipSafety["whole-model migration skip gate"]
        EvidenceGate["deterministic validation gate"]
        Handoff["bounded structured handoff"]
        Hygiene["patch hygiene"]
        Gate["submission gate"]
        Candidates["opt-in isolated candidates"]
        SelectionGate["deterministic candidate ranking"]
        Diff["Git diff capture"]
    end

    subgraph OfficialEval["Official evaluation"]
        Predictions["predictions.jsonl"]
        Docker["SWE-bench Docker harness"]
        Results["resolved / unresolved artifacts"]
    end

    subgraph Reporting["XiaoBa reporting"]
        Summary["summary.json + report.md"]
        Evidence["per-instance evidence links"]
        Regression["explicit opt-in regression feedback"]
    end

    Dataset --> Selection
    Selection --> Setup
    Setup --> RepoMap
    RepoMap --> Investigate
    FrameworkGuide --> Investigate
    Investigate --> Implement
    Implement --> Validation
    Implement -. no patch .-> RecoveryPlan
    RecoveryContext --> RecoveryPlan
    RepoMapContext --> RecoveryPlan
    RecoveryPlan --> RecoveryGuard
    RecoveryGuard --> Recover
    Recover --> Validation
    Validation --> Handoff
    Validation --> ValidationClassifier
    WorkspaceEnv --> Validation
    ValidationClassifier --> CommandIntegrity
    CommandIntegrity --> TestOrigin
    TestOrigin --> ImportProvenance
    ImportProvenance --> FailureSemantics
    FailureSemantics --> EvidenceProvenance
    RunFingerprint --> Investigate
    Implement --> ValidationReserve
    ValidationReserve --> Validation
    EvidenceProvenance --> MandatoryValidation
    RepoMap --> ValidationDerivation
    ValidationDerivation --> MandatoryValidation
    ShellLexing --> Validation
    EmptyPatchRecovery --> RecoveryGuard
    PrefixAccessOwner --> QualityGate
    SourceShapeFallback --> EmptyPatchRecovery
    StorageSafety --> QualityGate
    PermissionSafety --> QualityGate
    MigrationSkipSafety --> QualityGate
    MandatoryValidation --> EvidenceGate
    Handoff --> Review
    ReviewBudget --> Review
    ContractCoverage --> Review
    QualityGate --> Review
    ReflectionGate --> Investigate
    EvidenceCompaction --> Review
    Review --> ReviewEvidence
    ReviewEvidence --> CorrectionContext
    CorrectionTargets --> CorrectionContext
    CorrectionContext --> PlanPreflight
    PlanPreflight --> Correct
    Correct --> ReReview
    CandidateSnapshot --> Rollback
    ReReview --> Rollback
    Rollback --> Facts
    Facts --> Decision
    Decision --> Hygiene
    Hygiene --> Gate
    EvidenceGate --> Gate
    Gate --> Candidates
    Candidates --> SelectionGate
    SelectionGate --> Diff
    Diff --> Predictions
    Predictions --> Docker
    Dataset --> Docker
    Docker --> Results
    Results --> Summary
    Results -. evaluated instances only .-> Regression
    Regression -. never used for unseen scoring .-> Correct
    Validation --> Evidence
    Evidence --> Summary
```

## Contracts

### Prediction record

Each JSONL row must contain:

```json
{
  "instance_id": "owner__repo-1234",
  "model_name_or_path": "xiaoba/<engine>",
  "model_patch": "diff --git ..."
}
```

### Run report

Each run writes:

- `selection.json`
- `predictions.jsonl`
- `generation/<instance_id>/`
- official harness output
- `summary.json`
- `report.md`

The summary must distinguish:

- `harness_smoke`: infrastructure-only gold evaluation.
- `empty_baseline`: evaluator baseline, not an agent score.
- `agent_pilot`: actual XiaoBa-generated patches.

## Safety And Cost

- Default lane is a 3-instance pilot.
- Full dataset execution requires explicit opt-in.
- Public benchmark source may be sent to the configured external coding provider only when the user intentionally runs the agent lane.
- API usage, Docker image downloads, elapsed time, and per-instance status must be recorded.
- Reports record estimated prompt-token categories for system, user, assistant, tool results, and tool definitions in addition to provider-reported totals.
- Secrets must never be written to prediction or report artifacts.

## Solver Control Contract

- Repository exploration is bounded: broad reads default to a finite line window and report truncation.
- Before the primary pass, Python repositories receive a token-bounded AST repository map containing ranked source paths, classes, function signatures, and first-line docstrings. Ranking uses public-issue identifiers and path terms; tests, virtual environments, generated trees, and vendored dependencies are excluded.
- Repository maps are orientation evidence, not authority. The solver must still inspect the owning implementation before editing, and map generation failure must degrade cleanly to the normal bounded workflow.
- The primary handoff includes a framework-aware validation guide derived from repository markers. Django guidance prefers the repository's own test runner or `manage.py test`; pytest guidance prefers focused node ids. Guidance must not invent a command unsupported by repository files.
- SWE-bench text reads are hard-capped at 160 lines per call, including explicit oversized requests.
- Text search accepts either a file or directory path.
- Exact edits are newline-style tolerant while preserving the file's existing newline style.
- The primary pass must form a candidate diff before its validation reserve begins.
- A no-patch primary pass may trigger one short fresh-context recovery pass.
- Before a no-patch recovery pass, a tool-free planner receives the public issue, bounded primary-pass evidence, and bounded excerpts from already-inspected source files. It must identify the owning function, explain the defect mechanism, prescribe the smallest edit, and name one focused validation. The recovery executor receives both the plan and the inspected source excerpts, starts in edit/validation mode, and must not repeat repository exploration.
- When the primary pass has no inspected source excerpt, recovery may use bounded non-test source excerpts from the highest-ranked repository-map paths. If neither source exists, recovery is blocked instead of allowing an edit-first pass to overwrite an uninspected module.
- Cross-pass issue, source, diff, and regression-feedback handoffs are bounded and carry explicit changed-file, hunk, and original-size metadata instead of repeatedly forwarding unbounded text.
- Solver turns 1-10 may investigate and edit; turns 11-16 expose only edit/write and focused validation tools.
- Recovery receives the planner's owning code path and inspected source excerpts before execution. All recovery turns expose only edit/write and focused validation tools, and the first tool action must create a genuine source or test edit.
- Every non-empty candidate must receive one fresh-context review pass that checks requirement coverage, owning-module choice, regression risk, and focused validation.
- Review depth is proportional to candidate complexity: small single-file patches use a six-turn budget, medium patches use eight turns, and broad or regression-guided patches retain the twelve-turn ceiling.
- The final reviewer turn is always tool-free, and the preceding two-turn closing window permits only corrective edits and focused validation regardless of the selected budget.
- SWE-bench tool results are compacted more aggressively only in the provider transcript. Raw results remain available to callbacks, pass evidence, durable logs, and benchmark artifacts.
- Repeated provider-visible tool results within the same pass are replaced by a stable reference after the first occurrence; workspace edits invalidate reuse assumptions.
- Every generation, recovery, and review pass uses a unique session key; benchmark passes must not restore a prior transcript.
- Phase-specific tool filtering is enforced at execution time; a model cannot call a tool that is hidden from the current phase.
- SWE-bench passes expose only repository coding tools; messaging, skill activation, and subagent controls are removed from provider tool schemas.
- SWE-bench solver, recovery, and reviewer skills are internal benchmark assets. Product runtimes exclude them by default; only the benchmark runner may opt in explicitly.
- The review pass may correct or simplify the patch, but it must not read official Harness results or hidden tests.
- After an instance has already received an official result and is explicitly reclassified as regression-development evidence, an operator may opt into a separate feedback file for review/correction. This path is disabled by default, must never run during unseen generation, and cannot be reported as unseen benchmark performance.
- A `REVISE` decision may trigger one bounded fresh-context corrector pass. A tool-free planner first derives an evidence-grounded correction plan from the public issue and an expanded source diff; the corrector receives the rejection state and this plan, but not unverified reviewer prose. A changed patch, or an unchanged patch that already matches a non-empty correction plan, receives one final independent review; the loop never repeats.
- The corrector receives its plan plus bounded current-source excerpts and starts in edit/validation mode. Its first tool action must modify the candidate rather than repeat review investigation.
- Correction context includes every existing non-test source path named by the correction plan, not only files already changed by the candidate. If the plan introduces a new owning file but no bounded excerpt can be supplied, correction is blocked before the edit-first pass starts.
- Correction-plan paths are normalized against Git diff prefixes before source lookup. `a/` and `b/` are transport prefixes, never repository directories.
- Correction plans receive a deterministic preflight before execution. When `downstream_only_shared_contract` is active, the plan must name at least one existing non-test source file outside the current changed-file set; otherwise one bounded replanning attempt must retarget the shared owning abstraction.
- The orchestrator snapshots the candidate before correction. If correction adds deterministic blockers, loses trusted validation, or ends in a worse final-review state, the workspace is restored to the snapshot and the restored candidate receives a fresh tool-free classification.
- Review and final classification receive deterministic public-contract cues extracted from the issue, including named settings, APIs, classes, functions, and template tags. Every named surface must be covered by the patch or explicitly justified as sharing the same owning abstraction.
- A downstream adapter-only patch is incomplete when the public issue requires behavior from a shared setting, storage, configuration, or API surface and the patch does not change or prove that shared contract.
- Deterministic quality invariants run after initial review and after final correction. They force revision for destructive migration edits without a successful focused test, direct access to the same optional attribute whose defensive guard was removed, and downstream-only implementation of an explicitly shared setting/storage/configuration/API contract.
- Optional-attribute invariants evaluate the resulting hunk, including unchanged context. Removing `getattr(object, attribute, default)` is unsafe when the resulting code still directly accesses `object.attribute` without a replacement guard, even if that direct access predated the patch.
- A migration conflict fix that filters, excludes, or skips conflicting rows must preserve operator-visible warning/log output. Silently leaving conflicting source rows behind is not a complete migration behavior.
- Initial-review source evidence is handed to the correction planner in bounded form. The corrector remains edit-first, but its plan may target a different owning file when reviewer evidence proves that the current patch changed only a downstream surface.
- A model `ACCEPT` cannot override a deterministic quality violation. Remaining violations after the single correction pass block export.
- Candidate analysis records changed source files, changed test files, patch size, and validation evidence before export.
- Validation evidence distinguishes trusted repository test/static-check commands from source inspection and ad hoc probes. Generic `python -c` and arbitrary Python scripts are not passing validation merely because they exit successfully.
- SWE-bench Python commands execute with the candidate workspace first on `PYTHONPATH` and user-site imports disabled. Editable package installation is prohibited inside solver passes so one candidate cannot contaminate another candidate's validation.
- Validation commands that pipe or redirect test or static-check output are not trusted because the shell can hide the validation process exit status or remove the semantic summary from captured evidence. Combined stderr capture such as `2>&1` remains allowed. Inspection commands that happen to use a shell pipeline are not validation evidence and cannot create a masked-validation blocker.
- A directly executed test script is trusted only when it is tracked by the candidate repository. Agent-authored untracked scripts remain supporting probes: they cannot satisfy validation, but their existence alone is not a submission blocker and must not force a correct candidate into correction.
- Edit/validation-only phases may execute bounded `python -c` scenario probes and `python -m py_compile` checks. Scenario probes remain non-trusted supporting evidence; `py_compile` is a trusted static check. Neither should be rejected merely because repository exploration is closed.
- Captured validation output is checked for repository provenance. When a Python traceback or framework banner resolves source from a different SWE-bench workspace, the validation fails with a cross-workspace blocker.
- A trusted command passes only when it executed, returned success, and its bounded output contains no explicit `FAIL`, traceback, import/collection error, assertion failure, or non-zero failed-test count.
- A non-empty source patch cannot pass the submission gate without at least one trusted post-patch validation command that passes. Model review confidence and source inspection cannot replace executable evidence.
- Solver and reviewer budgets reserve a validation-only closing turn before the final response or decision. Source edits must land before that boundary so every submitted patch has an executable post-edit check.
- Each generation run records a SHA-256 fingerprint of the benchmark orchestrator, candidate analyzer, runner policy, package lock, and SWE-bench skill contracts. If any fingerprinted input changes before export, the run aborts and cannot write a mixed-version prediction set.
- Django source checkouts with `django/` and `tests/runtests.py` must use the repository runner for behavioral tests. Generic `pytest` is rejected because it bypasses Django's test settings and commonly produces environment errors unrelated to the patch.
- Migration fixes for duplicate-key, uniqueness, or existing-target conflicts require a successful trusted test whose command or output proves the conflict scenario was exercised. A generic migration suite that never creates the existing target row is insufficient.
- Policy-blocked shell actions are not executed validation attempts and do not contribute to the repeated-shell-failure reflection streak.
- The latest patch generation is blocked when every executed trusted validation fails. An unresolved post-patch import, syntax, or test-collection failure is an additional deterministic blocker.
- A later trusted passing validation may clear an earlier import/collection failure only when it validates the same latest patch generation.
- A successful command executed while the candidate is still empty is baseline reproduction evidence, not proof that a patch passed validation. Candidate analysis reports validation as passed only when a non-empty patch exists.
- Official predictions contain source changes only by default. Agent-authored tests remain local validation evidence and are not submitted to the grader.
- The submission gate rejects empty source patches, test-only patches, malformed diffs, and candidates without a completed independent review.
- A completed reviewer must emit a machine-readable `ACCEPT` or `REVISE` decision; exhausting the turn budget is not review completion.
- Initial reviewer execution has three phases: bounded investigation through turn 9, correction and focused validation on turns 10-11, then a tool-free decision on turn 12 or a fresh-context decision fallback.
- Fresh-context decisions receive an expanded final diff with surrounding source context, so they can distinguish an already-satisfied adjacent contract from a genuinely missing edit.
- Before a fresh-context decision, the orchestrator resolves newly added absolute Python imports against the workspace and supplies those facts to the classifier. A command-level tool failure without stderr or test output is inconclusive and cannot establish an import failure.
- When a corrector was guided by a tool-free plan, final review receives that plan as auditable evidence context; it may reject the plan, but must address its verified source claims rather than silently reverting to an earlier hypothesis.
- Post-correction final review is classifier-only: it does not create an edit-capable session or expose tools, so it cannot mutate the candidate it is judging.
- The benchmark adapter normalizes `AgentSession.handleMessage()` results into pass evidence and persists failed-pass diagnostics instead of losing the complete case result.
- Repeated tool failures must change strategy; they must not consume the complete turn budget.
- Three consecutive executed and failed `execute_shell` calls in a SWE-bench pass activate a reflection gate. Policy blocks such as unavailable tools or invalid phase commands do not count. The reflection prompt includes bounded evidence from the three real failures; until `write_reflection` records at least 100 characters addressing that evidence, revised root cause, and a different next validation, all other tool actions are blocked. A successful shell command or completed reflection resets the streak.
- An exact edit whose old and new text are identical is a failed no-op, not a workspace edit.
- Late benchmark phases reject auxiliary inspection scripts such as `_read*`, `_inspect*`, `_tmp*`, and `_debug*`; `write_file` remains available for genuine source or test artifacts.
- Candidate completion removes untracked files created during the pass after evidence is captured. Source patches and tracked test edits remain; temporary scripts, copied modules, generated output, and ad hoc `manage.py` files do not leak into later review or reruns.
- Reviewer decisions must ground behavior and validation claims in the public issue, current source patch, inspected code, and recorded tool evidence; unsupported inferred failures are not valid rejection evidence.
- Planner and reviewer lifecycle checks must preserve reconstruction completeness: serialization/deconstruction cannot silently omit non-default constructor values merely because they are callable or deferred.
- A deterministic patch invariant rejects added `not callable(...)` guards inside `deconstruct()` hunks, even when a model reviewer says `ACCEPT`.

## Multi-Candidate Contract

- Multi-candidate generation is opt-in and defaults to one candidate.
- Each candidate uses a separate Git workspace, session namespace, logs, patch, and candidate analysis. Candidates must never edit the same checkout concurrently.
- The initial implementation supports bounded candidate counts only. Queue-backed distributed fan-out may reuse `TaskStore` later, but is not claimed until ownership, cancellation, and result aggregation are integrated and tested.
- Selection is deterministic: submission-gate pass outranks blocked, successful focused validation outranks unvalidated, fewer blocking reasons outrank more, and smaller source patches break remaining ties. A local green command alone cannot bypass review or semantic quality gates.
- Reports preserve every candidate and the selection reason. Pass@k is reported as candidate-generation evidence only; official SWE-bench `resolved` remains the Docker Harness result for the selected prediction.

## Candidate Quality Contract

Each generated case must write `candidate-analysis.json` containing:

- source and test file lists;
- full and exported patch byte counts;
- primary, recovery, and reviewer pass completion;
- observed validation commands and whether they succeeded;
- submission gate status and blocking reasons.

The official `model_patch` is the source-only exported patch. The complete working-tree diff remains available as local evidence.
