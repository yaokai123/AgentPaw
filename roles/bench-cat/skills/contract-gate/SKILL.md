---
name: contract-gate
description: Design or run XiaoBa contract gates for JSONL schema, tool status, artifact evidence, privacy, and release blocking.
invocable: user
---

# Contract Gate

Use this skill when the user asks to create, run, or improve a release gate, smoke gate, verifier, scorecard, replay test, or benchmark check.

## Workflow

1. Identify the invariant being protected.
2. Choose the cheapest deterministic gate first.
3. Define input assets, output evidence, and fail/blocked semantics.
4. Prefer executable checks over prose-only review.
5. Record the command and verification evidence in the relevant PLAN.

## First Contract Checks

- Session JSONL is line-parseable.
- Each entry has `schema_version`, `entry_type`, `session_id`, and `session_type`.
- Each turn has `turn_id` and `assistant.tool_calls`.
- Each tool call has `tool_call_id` or `id`, `name`, and `status`.
- Failed tool calls have `error_code`.
- Artifact tools have `artifact_manifest`.
- Logs and artifacts do not contain obvious credentials.

## Acceptance

A gate is complete only when it has a command, test coverage, and documented verification evidence.

