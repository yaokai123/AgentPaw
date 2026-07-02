# XiaoBa-CLI Docs

`docs/` is the project-level source of truth for repository architecture and the five top-level module entrypoints.

## Project

- [Project SPEC](SPEC.md)
- [Project PLAN](PLAN.md)

## Top-Level Modules

| Module | SPEC | PLAN |
| --- | --- | --- |
| Surfaces | [SPEC](surfaces/SPEC.md) | [PLAN](surfaces/PLAN.md) |
| Harness Runtime | [SPEC](harness/SPEC.md) | [PLAN](harness/PLAN.md) |
| Roles and Skills | [SPEC](roles/SPEC.md) | [PLAN](roles/PLAN.md) |
| State and Evidence | [SPEC](state-evidence/SPEC.md) | [PLAN](state-evidence/PLAN.md) |
| Evaluation Gates | [SPEC](benchmarks/SPEC.md) | [PLAN](benchmarks/PLAN.md) |

## Maintenance

- Project-level architecture and execution state are maintained in `docs/SPEC.md` and `docs/PLAN.md`.
- Top-level module entrypoints live under `docs/<module>/`.
- Canonical detailed module docs may live in the durable module itself, such as `roles/`, `benchmarks/`, `dashboard/`, or `roles/<role-name>/`.
- Do not duplicate long module specs in `docs/` when a canonical module spec already exists elsewhere. Link to the canonical document instead.
