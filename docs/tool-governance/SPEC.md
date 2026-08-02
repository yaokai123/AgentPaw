# Tool Quality Control Spec

Status: Active (P2 scorecard baseline; P3 observation gate)
Last updated: 2026-07-16
Scope: derived tool-call inspection, actionable finding routing, advisory quality scorecards, and bounded task-decision memory evaluation.

## Problem

XiaoBa already records structured `ToolResult`, task evidence, authorization audit, cost events, and Issue Tracker activity. Operators still need a direct path from a failed or degraded tool call to a categorized finding, the relevant evidence, an accountable issue, and later verification. This module adds that control-plane path without changing the semantics of tool execution or duplicating raw evidence.

## Scope

In scope:

- Derive idempotent, redacted inspection events from existing structured tool-result and evidence facts.
- Start with deterministic categories and operator-visible findings.
- Auto-route newly observed high-severity findings into the existing Issue Tracker with a deterministic role owner; operators may still explicitly create or link an Issue for other findings.
- Produce advisory scorecards from inspection events after P1 data exists.
- Evaluate bounded task-decision memory after measured handoff/retrieval gaps.
- Provide a Dashboard decision-card form for Reviewer-validated real-sample comparisons; it does not expose a task-memory write action.

Out of scope:

- Automatic retries, parameter rewrites, policy rewrites, or production remediation.
- A second raw-output or transcript store.
- Vector databases, semantic reranking, automatic forgetting, and autonomous memory compression.
- Bypassing RuntimeIdentityContext, evidence redaction, authorization, or Issue Tracker stage ownership.

## Current Architecture

```mermaid
flowchart LR
    Runtime["ConversationRunner / ToolManager"] --> Result["ToolResult"]
    Result --> Evidence["EvidenceStore: raw + ledger + canvas"]
    Result --> Inspector["ToolQualityStore classifier"]
    Evidence --> Inspector
    Inspector --> Findings["data/tool-quality/findings.json"]
    Findings --> API["Dashboard findings + route APIs"]
    API --> Issues["Issue Tracker: manual stages + activity"]
    Issues --> Delivery["cross-role delivery timeline"]
    Delivery --> Observations["confirmed P3 handoff observations"]
    Observations --> Cards["Reviewer-validated decision cards"]
    Cards --> Gate["automatic-memory hard gate"]
```

P1 derives redacted, idempotent findings in the runner after evidence recording and exposes explicit issue create/link routing. P2 adds read-only Dashboard scorecards. The Issue Tracker also exposes an evidence-linked cross-role delivery timeline derived from append-only activity events. P3 remains a decision gate: only Reviewer-confirmed misses become handoff observations, and a decision card must cite one of those observations plus a baseline/card-assisted comparison, so ordinary successful delivery records do not inflate the gate or become memory.

## Target Architecture

```mermaid
flowchart LR
    Result["structured ToolResult"] --> Evidence["existing EvidenceStore"]
    Result --> Inspector["ToolQualityInspector"]
    Evidence --> Inspector
    Inspector --> Findings["append-only inspection events"]
    Findings --> API["Dashboard tool-quality API"]
    API --> View["findings + advisory scorecards"]
    API --> Router["explicit create/link + high-severity auto-route"]
    Router --> Issues["existing Issue Tracker"]
    Issues --> Delivery["bounded role handoff records"]
    Delivery --> Review["ReviewerCat / operator verification"]
    Findings --> Replay["deterministic tests / replay"]
    Issues --> Review["ReviewerCat / operator verification"]
    Findings --> Gate["P3 measured decision gate"]
    Gate --> Cards["Reviewer-validated decision cards"]
    Cards --> Value["real-sample retrieval/value evaluation"]
    Value --> Gate
    Gate --> TaskMemory["bounded task-decision memory (manual approval only)"]
```

## Data and Boundary Decisions

- One inspection event represents one source tool result. `eventKey` is stable and unique, so retries or replay cannot create duplicate findings.
- P1 categories are `authorization_denied`, `invalid_input`, `timeout_or_unavailable`, `execution_failure`, and `unknown`. Classification must be explainable from structured status/error facts; it may not infer a root cause from raw text alone.
- Expected bounded-Room search guards (`ROOM_GREP_TOO_BROAD` and `ROOM_GLOB_TOO_BROAD`) are structured `blocked` outcomes classified as warning-level `invalid_input`. They preserve evidence for prompt/tool-usage tuning but must not be treated as high-severity execution failures or auto-routed. Audit-backed authorization denials remain high severity.
- Findings store redacted summaries and references, never raw arguments/output. Existing identity-aware evidence retrieval stays authoritative.
- P1 routes only `high` severity findings. Newly observed high-severity findings auto-create or link one Issue using a deterministic owner (`authorization_denied` to InspectorCat, availability/execution failures to EngineerCat, unknown to InspectorCat); the router stores the `issueId` back on the finding and must deduplicate active routes by source `eventKey`. Automatic routing never retries a tool, changes a policy, or closes an Issue.
- P2 uses the existing Issue Tracker workflow for EngineerCat implementation and ReviewerCat verification. ReviewerCat, not the classifier, owns closed/reopened decisions and the resulting outcome is used for scorecard review.
- Cross-role delivery records are Issue-scoped activity events containing only `fromRole`, `toRole`, `messageId`, optional `runId`, `evidenceRef`, delivery status, bounded summary/open risk, and Reviewer decision. The activity stream is the source of truth; the Dashboard API and UI derive the timeline and never copy raw tool output.
- A delivery status or returned review is operational evidence, not automatically a P3 observation. `task_handoff_observation` remains a separate explicit event that requires Reviewer-confirmed evidence.
- P2 scorecards are advisory. They aggregate success/failure counts, bounded duration, repeat failure counts, unresolved high-severity findings, and routed finding counts. P2 does not infer retry counts that are not present in the structured result contract, and it cannot trigger runtime mutations.
- P3 task memory stores only confirmed decision summaries, source evidence references, open risks, ownership, and timestamps. It is retrieval-on-demand and subject to existing tenant/workspace identity guards.
- A **decision card** is an Issue activity record used only for evaluation: a bounded decision summary, source evidence reference, query/baseline outcome, card-assisted outcome, reviewer verdict, and identity metadata. It is not model context, cannot be auto-created from a model claim, and is not task memory.
- Automatic task-memory writes remain disabled unless the P3 numeric thresholds, a Reviewer-validated real-sample value evaluation, and a privacy/retention approval are all satisfied. The API reports this as a gate state; no environment flag can bypass it.

P3 must reuse the existing `MemoryFinalizer` identity and on-demand retrieval boundaries. It must not replace preference/person memory with unbounded task transcript storage.

## Delivery Phases

1. **P0 — design and contracts (completed):** this module spec/plan, target event contract, explicit no-automation boundary.
2. **P1 — inspection and routing:** store + deterministic classifier + Dashboard API + Issue Tracker link + tests.
3. **P2 — advisory scorecards:** aggregation API/UI, replay fixtures, baseline metrics, and reviewer closure/reopen evidence.
4. **P3 — bounded task-decision memory:** only after P1/P2 provide evidence of recurring cross-task handoff or retrieval failures.
