# Resume Metrics Benchmark Spec

## Problem

Resume claims need reproducible evidence instead of hand-picked numbers. This benchmark measures a small set of engineering claims about provider adapters, tool categories, workflow modes, prompt-schema reduction, decision retrieval, recovery, and workspace fingerprint drift.

## Scope

In scope:

- Static capability inventory backed by repository files and named contracts.
- Deterministic Prompt A/B across a fixed task set using the repository token estimator and tool-schema selector.
- Twelve synthetic, requirement-driven decision-retrieval cases.
- Ten named recovery regressions executed through the existing Node test runner.
- Ten workspace fingerprint classification cases.
- Machine-readable scorecard and human-readable report.
- Trace-derived Prompt A/B over real session turns, with a separate provider-live lane.
- Real issue/activity decision-memory evaluation with minimum-sample gating.
- Fault-injection recovery probes that prove the named test actually ran.
- A provider-by-tool-category-by-workflow compatibility matrix.

Out of scope:

- Production traffic claims.
- Provider-billed token counts; prompt counts are estimator output.
- Claims that automatic task memory is enabled or valuable.
- General workspace semantic-equivalence detection.
- Choosing fixtures to force a desired percentage.
- Treating a mock transport compatibility result as an online provider result.
- Treating fewer than twenty confirmed collaboration samples as evidence that automatic memory should be enabled.

## Current Architecture

```mermaid
flowchart LR
    subgraph Inputs["Repository inputs"]
        Providers["provider adapters"]
        Tools["tool definitions"]
        Tasks["fixed prompt tasks"]
        Decisions["decision fixtures"]
        Recovery["existing recovery tests"]
        Fingerprint["workspace fingerprint"]
    end

    subgraph Runner["Resume metrics runner"]
        Inventory["capability inventory"]
        PromptAB["Prompt A/B"]
        Retrieval["decision retrieval"]
        RecoveryProbe["recovery subprocess probes"]
        Drift["fingerprint classifier"]
        TraceAB["real-trace counterfactual A/B"]
        MemoryAB["real collaboration memory A/B"]
        Faults["fault-injection recovery"]
        Matrix["2 x 7 x 3 compatibility matrix"]
    end

    subgraph Outputs["Evidence"]
        Scorecard["scorecard.json"]
        Report["report.md"]
    end

    Providers --> Inventory
    Tools --> Inventory
    Tasks --> PromptAB
    Decisions --> Retrieval
    Recovery --> RecoveryProbe
    Fingerprint --> Drift
    Tasks --> TraceAB
    Decisions --> MemoryAB
    Recovery --> Faults
    Providers --> Matrix
    Tools --> Matrix
    Inventory --> Scorecard
    PromptAB --> Scorecard
    Retrieval --> Scorecard
    RecoveryProbe --> Scorecard
    Drift --> Scorecard
    TraceAB --> Scorecard
    MemoryAB --> Scorecard
    Faults --> Scorecard
    Matrix --> Scorecard
    Scorecard --> Report
```

## Target Architecture

```mermaid
flowchart LR
    subgraph Sources["Case sources"]
        Requirement["requirement-driven"]
        Trace["trace-derived"]
        Production["deployment-approved samples"]
    end

    subgraph Evaluation["Comparable evaluation"]
        Baseline["baseline"]
        Candidate["candidate"]
        Verifiers["hard verifiers"]
        Statistics["mean / median / p95 / failures"]
    end

    subgraph Decisions["Claim decisions"]
        Allowed["bounded resume claim"]
        Blocked["claim blocked"]
        Regression["CI regression gate"]
    end

    Requirement --> Baseline
    Trace --> Baseline
    Production --> Baseline
    Requirement --> Candidate
    Trace --> Candidate
    Production --> Candidate
    Baseline --> Verifiers
    Candidate --> Verifiers
    Verifiers --> Statistics
    Statistics --> Allowed
    Statistics --> Blocked
    Statistics --> Regression
```

## Data Contract

```ts
interface ResumeMetricsScorecard {
  schemaVersion: 1;
  runId: string;
  status: 'pass' | 'fail';
  startedAt: string;
  completedAt: string;
  methodology: {
    promptMetric: 'estimated_prompt_tokens_with_tool_schemas';
    decisionCases: 'synthetic_requirement_driven';
    recoveryCases: 'existing_regression_tests';
    workspaceMetric: 'fingerprint_change_classification';
  };
  inventory: {
    providerAdapters: string[];
    toolCategories: string[];
    workflowModes: string[];
  };
  prompt: {
    cases: number;
    baselineMean: number;
    candidateMean: number;
    reductionPercent: number;
    negativeSavingsCases: number;
  };
  decisionRetrieval: { cases: number; passed: number; failed: number };
  recovery: { cases: number; passed: number; failed: number };
  workspaceFingerprint: {
    cases: number;
    passed: number;
    failed: number;
    accuracy: number;
  };
}
```

## Extended Experiment Contract

Each extended experiment reports `pass`, `fail`, `blocked`, or `insufficient_sample`. A blocked live-provider lane does not make deterministic local verification fail, but it prevents production claims.

```ts
interface ExtendedExperimentResult {
  id: 'real_trace_ab' | 'collaboration_memory_ab' | 'fault_injection_recovery' | 'compatibility_matrix';
  status: 'pass' | 'fail' | 'blocked' | 'insufficient_sample';
  source: 'real_trace' | 'real_issue_activity' | 'existing_fault_regression' | 'mock_transport' | 'provider_live';
  sampleCount: number;
  thresholds: Record<string, number | string | boolean>;
  metrics: Record<string, number | string | boolean>;
  cases: Array<Record<string, unknown>>;
  blockers: string[];
}
```

### Real Agent Trace A/B

- Select up to thirty non-test turns from `logs/sessions/**/*.jsonl`.
- Re-evaluate identical real user/assistant context with the full and dynamically selected tool schemas.
- Report repository-estimated prompt tokens. Provider-billed A/B requires configured credentials and a separately authorized live run.
- A local pass requires at least twenty eligible real turns, no negative-savings cases, and mean estimated reduction of at least 20%.

### Real Collaboration Memory A/B

- Use persisted `data/issues/tracker.json` and `data/issues/activity.jsonl`, never generated replacements.
- The baseline exposes no decision memory; the candidate uses observation-only decision retrieval.
- Confirmed human/agent handoff observations are the primary gold samples.
- Automatic memory remains gated until at least twenty confirmed samples exist, recall is at least 80%, false-recall rate is at most 5%, and task success does not regress.
- Retrieval uses coverage-aware lexical scoring, confirmed-decision weighting, and a top-score confidence band. Weak one-token overlaps must not enter the candidate set.
- Unconfirmed persisted activities may be exported as a review queue, but they must never be rewritten or counted as confirmed samples without a real operator decision.

### Fault-Injection Recovery

- Execute named tests that inject provider failure, stale versions, expired leases, delayed retries, unsafe tools, approval pauses, cycles, and concurrent updates.
- A probe passes only when the subprocess exits successfully and reports at least one executed passing test.
- The isolated Node runner may use `--test-force-exit`; this verifies assertions but does not prove that every runtime handle closes naturally.
- Results apply only to the named fault catalog.

### Compatibility Matrix

- The deterministic matrix contains exactly 42 cells: 2 provider contracts x 7 tool categories x 3 workflow modes.
- Local cells validate provider request/response contract coverage and workflow/tool eligibility through mocks or existing regression tests.
- Online provider cells require credentials and must remain visibly blocked when credentials are absent.
- A mock 42/42 result proves local contract compatibility, not production provider availability.
- A separate high-risk matrix must exercise concrete file mutation, shell, delivery, Skill, SubAgent, approval/recovery, evidence, and verifier paths rather than inferring every result from file existence.

### Natural Exit and Live Provider Gates

- Agent lease-renewal timers must not keep an otherwise idle Node process alive; timers are cleared after a turn and unreferenced as a process-lifecycle safeguard.
- Natural-exit verification runs without `--test-force-exit` and fails on timeout.
- Provider-live runs require explicit `--live`, both credentials, bounded output tokens, a fixed low-cost manifest, usage capture, and a cost ceiling.
- Missing credentials produce `blocked`, never synthetic `pass`.

## Resume Highlight Experiment

The resume-highlight suite reports four independently explainable dimensions instead of one composite score:

1. `runtime_kernel`: repeated natural-exit and checkpoint-resume probes, including timeout and duplicate-execution evidence.
2. `evidence_layering`: real persisted tool-call references, original/reference character volume, savings, and current artifact availability.
3. `evaluation_loop`: named fault/high-risk probes plus a deliberately unmatched test pattern that proves the hardened verifier rejects exit-code-only false passes.
4. `enterprise_governance`: identity, RBAC/ABAC, audit redaction, Dashboard auth, remote Skill restrictions, Skill lifecycle, delivery evidence, and cross-tenant evidence isolation.

Each metric must report its numerator, denominator, source type, and claim boundary. Historical logs may support evidence-volume claims, but not production traffic or user-count claims.

The evaluation verifier must require an executed test-title marker for every named catalog entry. Exit code and aggregate pass count are insufficient because Node's test runner can report success when a name pattern matches no target test; the suite therefore includes a deliberately unmatched selector as a negative control.

## Interpretation Rules

- Capability counts are inventory facts, not quality scores.
- Prompt results must say `estimated tokens`; they are not provider billing.
- Synthetic decision cases demonstrate retrieval correctness, not production memory value.
- A recovery rate applies only to the ten named cases in the scorecard.
- Workspace accuracy applies only to exact fingerprint changes in the controlled fixtures.
- A `100%` result must always include its numerator, denominator, suite name, and run id.
- Trace-derived counterfactual A/B must not be called provider-billed A/B.
- Fewer than twenty confirmed collaboration samples must produce `insufficient_sample`.
- Automatic task memory must remain disabled while the collaboration-memory gate is not met.
