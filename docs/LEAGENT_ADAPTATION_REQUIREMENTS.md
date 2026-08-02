# LeAgent Adaptation Requirements

Status: Active
Source reviewed: https://github.com/vixues/LeAgent (2026-07-17)

## Decision

LeAgent is a useful product reference, but XiaoBa must not copy its visual-first workflow surface or enable concurrent DAG batches prematurely. Its applicable advantages are adopted as contracts below.

## Required adaptations

| LeAgent strength | XiaoBa adaptation | Gate |
| --- | --- | --- |
| One think-act kernel for chat, background work and workflow nodes | All Room, Issue and DAG executions must enter through the same `ExecutionRun` and ToolManager authorization/evidence path. | No alternate executor or direct tool bypass. |
| Clear ownership for session, checkpoint and workflow state | `xiaoba_execution_runs` and `xiaoba_restricted_dag_templates` become migration-managed MySQL records. Local JSON is only a local-development fallback, never a production source of truth. | Backend readiness checks and cross-process recovery must use MySQL. |
| Every tool lifted to a typed workflow node | Extend Tool workflow metadata into a versioned node catalog: input schema, output/evidence schema, side-effect class, approval requirement, idempotency key strategy and verifier id. | A node cannot be schedulable until its catalog entry validates. |
| Durable pause/resume and workflow events | Emit append-only `RUN_*`, `NODE_*`, and `APPROVAL_*` events linked by `runId`; Dashboard renders projections rather than inferring status from chat text. | Replay must reconstruct the terminal status from events. |
| Ready-batch concurrency, retry/backoff and timeouts | Treat this as a later optimization only. Ready-batch scheduling is allowed solely for read-only nodes after durable locking, per-node timeout/retry budgets, and replay proof. | Write/external nodes remain serial, approval-gated and verifier-gated. |

## Write-node non-negotiable contract

A future write node must declare all of the following before it can be registered:

```ts
interface WriteNodeContract {
  requiresApproval: true;
  idempotency: 'idempotent';
  idempotencyKey: 'runId:nodeId:attempt';
  recovery: 'resume-safe';
  verifierId: string;
  verifier: 'must_pass_before_terminal_success';
}
```

The approval decision binds to the `runId`, node id, normalized arguments digest and idempotency key. Recovery cannot issue the side effect until it reads a durable prior-attempt record; terminal success requires the declared verifier evidence. These requirements intentionally keep write nodes and concurrent ready batches disabled today.

## Explicitly not adopted yet

- Model-authored DAG mutation and generative workflow UI.
- Unrestricted tool-to-node exposure.
- Concurrent ready batches for any node with a side effect.
- Automatic retries of writes.
