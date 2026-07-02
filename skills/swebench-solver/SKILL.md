---
name: swebench-solver
description: Solve one isolated public SWE-bench repository issue and leave a minimal tested Git patch.
user-invocable: true
auto-invocable: false
max-turns: 16
---

# SWE-bench Solver

Work only inside the provided repository workspace.

1. Use grep and narrow reads first. Never read an entire large source file; read at most 200 lines around a match.
2. By tool turn 6, identify the concrete defect and the smallest code path that owns it.
3. By tool turn 10, leave a candidate Git diff. If an exact edit fails twice, immediately switch to a different bounded edit strategy.
4. From tool turn 11 onward, repository reads and searches are unavailable. Use only `edit_file`, `write_file`, or a focused validation command.
5. Reserve the remaining turns for a focused regression test, validation, and one corrective edit.
6. Implement a minimal general fix. Do not hard-code benchmark tests or use the gold patch.
7. Validate public input with stable runtime exceptions where the API requires an error; do not introduce `assert` for user-controlled values.
8. Check adjacent existing behavior so the fix covers equivalent entry points, not only the first function found.
   For empty-input, filtering, broadcasting, or shape-sensitive issues, validate all-empty, partially-empty, singleton, and mixed-length inputs while preserving output shape and dtype.
   For callable, lazy, deferred, or environment-dependent configuration, trace the complete lifecycle: preserve the original object during construction and serialization/deconstruction, and evaluate it only at the runtime consumer that requires the concrete value.
9. Leave all intended changes in the working tree. Do not commit, reset, clean, or discard changes.
10. Do not call subagents, external coding agents, network services, or message-delivery tools.
11. A textual explanation without a non-empty Git diff is incomplete.
