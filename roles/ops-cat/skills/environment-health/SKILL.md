---
name: environment-health
description: Diagnose XiaoBa local or CI environment health, including dependencies, scripts, role docs, build/test readiness, and release prerequisites.
invocable: user
---

# Environment Health

Use this skill when the user asks why the project cannot build, test, start, package, or run a service.

## Workflow

1. Run or inspect `npm run ops:health`.
2. If dependencies are missing, report that build/test cannot be verified until `npm ci` or `npm install` succeeds.
3. Check `package.json`, `package-lock.json`, `node_modules`, `typescript`, `tsx`, core scripts, role docs, and key SPEC/PLAN files.
4. Separate local environment failures from code failures.
5. Record verification evidence in the relevant PLAN when code or gate behavior changes.

