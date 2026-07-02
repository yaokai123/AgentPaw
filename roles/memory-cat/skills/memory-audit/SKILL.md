---
name: memory-audit
description: Audit XiaoBa long-term memory markdown files for on-demand policy, transient task leakage, metadata, duplicates, and privacy risks.
invocable: user
---

# Memory Audit

Use this skill when the user asks to review, clean, audit, or govern XiaoBa long-term memory.

## Workflow

1. Run or inspect `npm run memory:audit`.
2. Check frontmatter:
   - `version: 1`
   - `scope: session-person`
   - `loadPolicy: on_demand`
   - `sessionKeyHash`
   - `updatedAt`
3. Check records are stable preferences, habits, instructions, or facts.
4. Flag transient task state, temporary paths, failed commands, credentials, tokens, private hosts, and missing metadata.
5. Recommend delete, rewrite, or keep.

