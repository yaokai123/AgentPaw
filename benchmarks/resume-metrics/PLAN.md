# Resume Metrics Benchmark Plan

## Current Status

The deterministic local benchmark is implemented and its validated run passed. It packages reusable token estimation, tool-schema selection, decision retrieval, recovery regression tests, workspace fingerprinting, and scorecard conventions into one bounded resume-evidence report without changing runtime behavior.

```mermaid
flowchart LR
    Done["Protocol and claim boundaries: done"] --> Build["Runner implementation: done"]
    Build --> Run["Validated local run: passed"]
    Run --> Review["Bounded claim wording: done"]
    Review --> Trace["Extended local experiments: passed"]
    Trace --> Memory["Real memory sample gate: insufficient"]
    Trace --> Live["Provider-live lane: blocked"]
```

## Milestones

1. Define protocol, scope, and interpretation rules: completed.
2. Implement deterministic runner and output contracts: completed.
3. Run the first local benchmark and inspect all failures: completed.
4. Add trace-derived Prompt and decision cases: pending.
5. Add deployment-approved repeated runs before production claims: pending.
6. Run real-trace counterfactual A/B: completed.
7. Run real collaboration-memory A/B with sample sufficiency gate: completed; gate not met.
8. Run fault-injection recovery catalog: completed.
9. Run the 2 x 7 x 3 local compatibility matrix: completed.
10. Run provider-live matrix and token A/B when credentials are explicitly configured: blocked by missing credentials.
11. Reduce real collaboration-memory false candidates to at most 5%: completed locally.
12. Export at least sixteen real review candidates without auto-confirming them: completed; real operator confirmations remain pending.
13. Prove AgentSession natural process exit without test force-exit: completed.
14. Add and run the high-risk concrete integration matrix: completed.
15. Repeat the stable local suite 3-5 times and report dispersion: completed with three runs.
16. Add four independently explainable resume-highlight experiments: completed.

## Acceptance Criteria

- Exactly 30 fixed Prompt A/B cases are reported.
- Exactly 12 decision-retrieval cases are reported.
- Exactly 10 named recovery probes are reported.
- Exactly 10 workspace fingerprint cases are reported.
- Failures remain visible and make the scorecard fail.
- Output records methodology and does not call estimated tokens provider-billed tokens.
- `npm.cmd run build` and `npm.cmd run docs:gate` pass after integration.

## Risks / Open Questions

- Requirement-driven cases can validate contracts but cannot prove production value.
- Tool selection may produce no savings on ambiguous tasks; those cases must remain in the mean.
- Subprocess test names are durable benchmark dependencies and must be updated if tests are renamed.
- Fingerprint classification detects byte changes in declared files, not semantic workspace equivalence.
- Historical trace A/B is counterfactual and estimator-based unless live credentials are explicitly supplied.
- The current issue/activity store may contain fewer than twenty confirmed handoff decisions; that must remain `insufficient_sample`.
- Compatibility through mock transports validates contracts, not provider uptime or billing.

## Verification Evidence

- Run id: `resume-metrics-2026-07-26-final`.
- Scorecard: `data/resume-metrics/resume-metrics-2026-07-26-final/scorecard.json`.
- Report: `data/resume-metrics/resume-metrics-2026-07-26-final/report.md`.
- Status: pass.
- Capability inventory: 2 provider adapters, 7 tool categories, 3 workflow modes.
- Prompt A/B: 30/30 cases reported; estimated mean including tool schemas changed from 3901.1 to 1408.43 tokens, a 63.9% reduction; 0 negative-savings cases and 2 unchanged safe fallbacks.
- Decision retrieval: 12/12 synthetic requirement-driven cases passed.
- Recovery: 10/10 named regressions passed, with each subprocess proving at least one test actually executed.
- Workspace fingerprint: 10/10 controlled cases passed, including 5 stable and 5 byte-drift fixtures.
- `npm.cmd run build`: passed after the validated run.
- `npm.cmd run docs:gate`: passed 141/141 checks after documentation sync.
- Extended run id: `resume-metrics-extended-2026-07-26-final`.
- Extended scorecard: `data/resume-metrics-extended/resume-metrics-extended-2026-07-26-final/scorecard.json`.
- Extended report: `data/resume-metrics-extended/resume-metrics-extended-2026-07-26-final/report.md`.
- Real-trace counterfactual A/B: 30 turns from 22 persisted session files; mean estimated Prompt including tool schemas changed from 4041.83 to 2042.13 tokens, a 49.48% reduction; no negative-savings cases. This is not provider-billed A/B.
- Real collaboration memory: 129 persisted issues and 434 activity records contained only 4 confirmed handoff observations. Expected-reference recall was 4/4, but unrelated returned candidates produced an 80% false-candidate rate. Status is `insufficient_sample`; automatic task memory remains disabled and 16 more confirmed samples are required.
- Fault-injection recovery: 10/10 named assertion probes passed. The isolated runner used `--test-force-exit`, so natural open-handle shutdown remains a separate lifecycle risk.
- Local provider x tool category x workflow matrix: 42/42 composed contract cells passed.
- Provider-live experiment: blocked because OpenAI and Anthropic credentials were not configured and no cost-approved live case manifest was supplied.
- Precision-fixed extended run: `resume-metrics-extended-2026-07-26-precision-fixed`.
- Coverage-aware scoring and a top-score confidence band reduced the real confirmed-sample false-candidate rate from 80% to 0% while retaining 4/4 expected references.
- Sixteen persisted, unconfirmed activity records were exported as a hashed operator review queue. They remain `requires_real_operator_confirmation` and do not increase the confirmed sample count.
- `closeRuntimeResources()` now closes Redis/MySQL-backed shared stores for one-shot runners and isolated tests. AgentSession lease renewal is also unreferenced. The focused provider-failure test and AgentSession replay now exit naturally without `--test-force-exit`.
- High-risk concrete integration matrix: 16/16 provider-to-path cells passed across file mutation/artifacts, shell safety, delivery receipt, Skill runtime, SubAgent resume, approval recovery, evidence references, and verifier scorecards.
- Repeated run id: `resume-metrics-repeat-2026-07-26-final`; three of three runs passed. Trace reduction mean was 49.48% with standard deviation 0; memory recall 100%, false-candidate rate 0%, fault recovery 100%, local matrix 100%, high-risk matrix 100%, and total negative-savings cases 0.
- Low-cost provider-live run id: `provider-live-low-cost-2026-07-26`; status `blocked`. The runner caps the lane at two calls and 32 output tokens per call, but no calls were made because `--live`, `OPENAI_API_KEY`, and `ANTHROPIC_API_KEY` were absent.
- Resume-highlight run id: `resume-highlight-2026-07-26-hardened-final`; status `pass`.
- Runtime kernel: five natural-exit and five checkpoint-resume probes passed 10/10; natural-exit P95 was 3818 ms and completed-node duplicate executions were 0.
- Evidence layering: 307 evidence-reference-backed tool calls from 63 historical Session files contained 5,152,589 original-output characters and 207,014 provider-visible reference characters, a 95.98% character reduction; 306/307 current artifacts were traceable through raw evidence, ledger, and canvas.
- Evaluation loop: 10/10 fault cases and 8/8 high-risk paths passed. A negative control demonstrated `exit code=0` and `summary pass=1` with zero executed target-test markers; the hardened verifier rejected it 1/1.
- Enterprise governance: 24/24 named local regressions passed across four entrypoint contracts, runtime identity, RBAC/ABAC, deny-before-side-effect, audit redaction, Dashboard auth, remote Skill restrictions, Skill lifecycle, DeliveryReceipt evidence, and cross-tenant isolation.
- Resume-highlight scorecard: `data/resume-highlight/resume-highlight-2026-07-26-hardened-final/scorecard.json`.
- Resume-highlight report: `data/resume-highlight/resume-highlight-2026-07-26-hardened-final/report.md`.
- Claim boundaries: local timings include Node/tsx startup; character reduction is not provider-billed token reduction; historical local Sessions are not production traffic; governance results are regressions rather than uptime or load tests.

## Status Maintenance Rules

- Update this plan when the case count, methodology, or benchmark status changes.
- Do not promote synthetic results to production claims.
- Preserve failed scorecards for audit rather than rewriting fixtures to hide failures.
