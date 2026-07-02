---
name: swebench-recovery
description: Recover an empty SWE-bench run with a fresh, edit-first bounded pass.
user-invocable: false
auto-invocable: false
max-turns: 8
---

# SWE-bench Recovery

The previous pass explored but left no patch. A tool-free planner may provide a bounded owning-function and edit plan. Work only inside the provided repository.

1. Start from the supplied recovery plan and inspected source excerpt. Do not restart repository exploration.
2. Your first tool action must create the candidate edit with `edit_file` or `write_file`.
3. Repository reads and searches are unavailable for the entire recovery pass. Use only `edit_file`, `write_file`, or a focused validation command.
4. If exact editing fails, retry once with newline-tolerant `edit_file` using the context already gathered.
5. Use the final turns for a focused post-patch regression test or direct executable reproduction. A successful reproduction before editing proves only the baseline bug, not the fix.
6. Prefer a small behaviorally complete patch over more investigation.
7. Before hand-writing a parser, graph algorithm, ordering primitive, cache, retry loop, or compatibility shim, search the repository for an existing utility and its established exception/error contract.
8. Do not use hidden tests, gold patches, subagents, external agents, or network services.
9. Finish only after leaving a non-empty Git diff.
