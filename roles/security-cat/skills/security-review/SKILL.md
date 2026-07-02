---
name: security-review
description: Review XiaoBa runtime security boundaries, including tool permissions, path safety, credentials, control APIs, and skill install trust.
invocable: user
---

# Security Review

Use this skill when the user asks for a security review, permission review, credential leak check, control-plane risk review, or skill install safety review.

## Workflow

1. Read the relevant `SPEC.md` and `PLAN.md` first.
2. Identify the surface: tool, path, shell, dashboard API, IM adapter, skill install, logs, artifact, benchmark, or release gate.
3. Check whether the default behavior is safe without special environment flags.
4. Look for bypasses:
   - absolute paths outside workspace,
   - `.env` reads or writes,
   - shell destructive commands,
   - remote install or dependency install,
   - unauthenticated local HTTP control endpoints,
   - credential-like values in logs or artifacts.
5. Return severity, evidence, impact, and gate recommendation.

## Acceptance

A security fix is not complete unless it has code, tests, and evidence in the relevant PLAN verification log.

