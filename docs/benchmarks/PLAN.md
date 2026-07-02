# Evaluation Gates PLAN

Status: Active
Last updated: 2026-06-05
Owner: Evaluation maintainers

The canonical Evaluation Gates plan is maintained at [`../../benchmarks/PLAN.md`](../../benchmarks/PLAN.md). This file exists so `docs/benchmarks/` remains a project-level module entrypoint without duplicating milestone state.

## Current Status

`benchmarks/PLAN.md` owns the active milestone list for smoke replay, AgentSession replay, product benchmark lanes, baselines, release-gate wiring, and future benchmark work.

This mirror entry is complete when:

- `docs/SPEC.md` links to `docs/benchmarks/SPEC.md` and `docs/benchmarks/PLAN.md`.
- `docs/benchmarks/SPEC.md` points to the canonical `benchmarks/SPEC.md`.
- This file points to the canonical `benchmarks/PLAN.md`.
- `npm.cmd run docs:gate` verifies the entrypoint exists.

## Next Steps

- Keep detailed evaluation milestone updates in `benchmarks/PLAN.md`.
- Update this entry only if the canonical benchmark docs move or the project-level module boundary changes.

## Verification Log

- 2026-05-30: Added `docs/benchmarks` as the project-level entrypoint for the Evaluation Gates module.
- 2026-06-05: Rewrote this entrypoint to remove historical mojibake and clarify that canonical planning lives under `benchmarks/PLAN.md`.

## Status Maintenance Rules

- Do not duplicate benchmark milestone status here.
- If `benchmarks/PLAN.md` changes, this file usually does not need to change unless the entrypoint contract changes.
