# ResearcherCat PLAN

状态：Active
最后更新：2026-06-02
Owner：Research workflow maintainers

## Current Status

ResearcherCat has role config, README, prompt and role-local research skills. It is currently prompt + skills driven and does not yet have dedicated `src/roles/researcher-cat/**` runtime state for a durable Research Board.

```mermaid
flowchart LR
    subgraph Done["Done"]
        Role["role.json"]
        Readme["README"]
        Prompt["prompt"]
        Skills["research skills"]
        Docs["SPEC/PLAN"]
    end

    subgraph Partial["Partial"]
        Board["Research Board concept"]
        Evidence["research evidence workflow"]
        Handoff["cross-role handoff"]
    end

    subgraph Next["Next"]
        DurableBoard["durable Research Board"]
        ArtifactAudit["artifact audit"]
        ReviewerGate["Reviewer evidence gate"]
    end

    Role --> Prompt
    Prompt --> Skills
    Skills --> Board
    Board --> Evidence
    Evidence --> DurableBoard
    DurableBoard --> ArtifactAudit
    ArtifactAudit --> ReviewerGate
```

## Milestones

1. Role resource baseline：completed.
2. Role SPEC/PLAN baseline：completed.
3. Research Board concept：completed in README/SPEC.
4. Durable Research Board state：not started.
5. Research artifact audit：not started.
6. Reviewer evidence gate：not started.

## Next Steps

- Decide whether durable Research Board state belongs under `data/research-boards/**`.
- Define artifact board schema for manuscripts, figures, PPTs, PDFs and experiment outputs.
- Add ReviewerCat evidence gate for research delivery.

## Acceptance Criteria

- ResearcherCat does not claim experiment evidence without artifacts/logs.
- Research Board status separates claims, experiments, artifacts, risks and next actions.
- Runtime defects are handed to InspectorCat instead of being treated as research tasks.

## Verification Log

- 2026-06-02：Added role-level SPEC/PLAN after `ops:health` exposed missing durable role docs.

## Risks / Open Questions

- Without durable Research Board state, long projects still rely too much on prompt/session continuity.

