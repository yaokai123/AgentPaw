# Roles And Skills PLAN

Status: Active
Last updated: 2026-06-05
Owner: Role and skill maintainers

The canonical Roles and Skills plan is maintained at [`../../roles/PLAN.md`](../../roles/PLAN.md). This file exists so `docs/roles/` remains a project-level module entrypoint without duplicating role milestone state.

## Current Status

`roles/PLAN.md` owns active milestone status for role responsibilities, role docs, role-specific tool registration, role skill boundaries, and role-level verification.

This mirror entry is complete when:

- `docs/SPEC.md` links to `docs/roles/SPEC.md` and `docs/roles/PLAN.md`.
- `docs/roles/SPEC.md` points to the canonical `roles/SPEC.md`.
- This file points to the canonical `roles/PLAN.md`.
- `npm.cmd run docs:gate` verifies the entrypoint exists.

## Next Steps

- Keep detailed role milestone updates in `roles/PLAN.md`.
- Update this entry only if the canonical role docs move or the project-level module boundary changes.

## Verification Log

- 2026-05-30: Added `docs/roles` as the project-level entrypoint for the Roles and Skills module.
- 2026-06-05: Rewrote this entrypoint to remove historical mojibake and clarify that canonical planning lives under `roles/PLAN.md`.

## Status Maintenance Rules

- Do not duplicate role milestone status here.
- If `roles/PLAN.md` changes, this file usually does not need to change unless the entrypoint contract changes.
