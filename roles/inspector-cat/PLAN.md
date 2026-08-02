# InspectorCat PLAN

Status: Active
Last updated: 2026-06-05
Owner: Inspector maintainers

## Current Status

InspectorCat has README, role config, prompt, role-local log review skills, runtime support under `src/roles/inspector-cat/**`, and role-level SPEC/PLAN documentation. It remains the issue discovery and attribution role, not an implementation or final review owner.

```mermaid
flowchart LR
    subgraph Done["Done"]
        Role["role.json"]
        Prompt["prompt"]
        Skills["log/review skills"]
        Runtime["src/roles/inspector-cat"]
        Docs["SPEC/PLAN"]
        BatchStatus["structured batch status"]
        PendingDispatch["structured pending-log dispatch"]
        LogAnalysisStatus["structured log-analysis status"]
    end

    subgraph Partial["Partial"]
        CaseMining["case mining"]
        RuntimeDoctor["runtime doctor"]
        Routing["handoff routing"]
    end

    subgraph Next["Next"]
        StructuredFindings["structured findings"]
        BenchCases["BenchCat replay handoff"]
        SecurityHandoff["SecurityCat risk handoff"]
    end

    Role --> Prompt
    Prompt --> Skills
    Skills --> CaseMining
    Runtime --> Routing
    Runtime --> BatchStatus
    Runtime --> PendingDispatch
    Runtime --> LogAnalysisStatus
    CaseMining --> BenchCases
    Routing --> StructuredFindings
    StructuredFindings --> SecurityHandoff
```

## Milestones

1. Role resource baseline: completed.
2. Role SPEC/PLAN baseline: completed.
3. Runtime log review skills: completed.
4. Structured Inspector batch tool status: completed.
5. Structured Inspector pending-log dispatch status: completed.
6. Structured Inspector log-analysis status: completed.
7. Structured finding schema: not started.
8. BenchCat replay case handoff: not started.
9. SecurityCat risk handoff: not started.

## Next Steps

- Define structured finding output.
- Route repeatable trace issues to BenchCat case specs.
- Route permission/privacy findings to SecurityCat.
- Add artifact manifests for Inspector-created local case/result files when those paths become directly tool-owned.

## Acceptance Criteria

- InspectorCat does not directly own implementation fixes.
- Findings include evidence, attribution, impact, and owner.
- Repeatable failures can be converted into replay case candidates.
- Batch, pending-log dispatch, and log-analysis tools report success/blocked/failure state through structured tool output.

## Verification Log

- 2026-06-02: Added role-level SPEC/PLAN after `ops:health` exposed missing durable role docs.
- 2026-06-05: Rewrote the role PLAN to remove historical mojibake and added structured status output for `run_inspector_batch` and `run_pending_log_batch`. Verification: `npm.cmd run build` passed, targeted evidence/Inspector/role tests passed 71/71, full `npm.cmd test` passed 221/221, `npm.cmd run docs:gate` passed 111 checks, and `npm.cmd run release:gate -- --quick` passed with report `data/release-gates/2026-06-05T05-34-09-389Z.json`.
- 2026-06-05: Added structured status output for `inspect_pending_logs` immediate dispatch outcomes. Verification: `npm.cmd run build` passed, targeted evidence/Inspector/role tests passed 69/69, full `npm.cmd test` passed 221/221, `npm.cmd run docs:gate` passed 111 checks, and `npm.cmd run release:gate -- --quick` passed with report `data/release-gates/2026-06-05T05-53-56-033Z.json`.
- 2026-06-05: Added structured status output for `analyze_log` success and local boundary failures. Verification: `npm.cmd run build` passed, targeted AnalyzeLog/evidence/Inspector/role tests passed 72/72, full `npm.cmd test` passed 223/223, `npm.cmd run docs:gate` passed 111 checks, and `npm.cmd run release:gate -- --quick` passed with report `data/release-gates/2026-06-05T08-00-12-963Z.json`.

## Risks / Open Questions

- Some case mining still depends on log inference instead of fully structured runtime facts.
- Inspector-created local case/result artifacts are not yet surfaced as tool-owned artifact manifests.
