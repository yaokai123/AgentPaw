# Task Canvas Enhancement

Status: Implemented baseline (2026-08-24)

Task Canvas is the read-only task-graph projection of four-layer evidence. It is derived from the Tool Ledger; RawEvidence remains authoritative for full tool output.

## Current Graph Contract

`src/utils/task-canvas.ts` emits a deterministic schema-v2 graph and Mermaid projection. Each graph has nodes and typed edges. Tool order remains an explicit `sequence` edge. When a failed tool is followed by an edit/write operation, the graph adds a clearly labelled inferred `failure_causes_repair` edge; a repeated tool after failure uses `retry`.

The graph additionally projects first-class nodes for artifact manifests, outbound delivery evidence, authorization decisions, spawned SubAgents, ExecutionRun checkpoints and approvals, and run-scoped cost aggregates. Artifact rollback actions are shown as `rollback` nodes when present in the artifact manifest.

```mermaid
flowchart LR
    Fail["build failure"] -->|failure -> repair inferred| Edit["edit_file"]
    Edit --> Artifact["artifact"]
    Edit --> Verify["retry verification"]
    Verify --> Checkpoint["checkpoint"]
    Checkpoint --> Approval["human approval"]
    Verify --> Delivery["delivery"]
    Spawn["spawn_subagent"] --> Branch["SubAgent branch"]
```

## Dashboard

The protected Dashboard API exposes `GET /api/task-canvases` with optional `sessionId`, `runId`, `date`, `status`, and `toolName` filters. The static viewer at `/task-canvas.html` renders the graph as nodes and typed edges without loading RawEvidence payloads.

Filesystem evidence is supported now. MySQL Dashboard projection is intentionally fail-closed until an indexed, identity-guarded query contract is added; it returns an empty set rather than falling back to unrestricted table scans.

## Boundaries

- Canvas is an explanation and review projection, not the source of execution truth.
- `ExecutionRun` and durable checkpoints remain the recovery authority.
- Causal repair edges are explicitly heuristic/inferred; they are never treated as proof of semantic correctness.
- Approval nodes describe persisted ExecutionRun approval state; they do not grant tool permission.
- Tool authorization continues to be enforced before side effects by ToolManager/RBAC/ABAC.
