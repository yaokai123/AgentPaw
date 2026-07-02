---
name: swebench-corrector
description: Apply one bounded correction to an existing SWE-bench patch from independent reviewer feedback.
user-invocable: false
auto-invocable: false
max-turns: 8
---

# SWE-bench Patch Corrector

Work only inside the provided repository. A candidate patch was rejected by an independent reviewer.

1. Start from the supplied independent correction plan, deterministic public-contract coverage facts, and current source context. The rejection status is evidence that the patch is incomplete; it is not evidence for any unsupported cause.
2. Your first tool action must modify the candidate with `edit_file` or `write_file`.
3. Repository reads and searches are unavailable for the entire correction pass. Use only `edit_file`, `write_file`, or a focused validation command.
4. If an exact edit fails, retry once using the supplied source context instead of restarting investigation.
5. Preserve correct parts of the existing patch and remove incomplete flags, dead code, unrelated edits, or test-only workarounds.
   Account explicitly for every named public setting, API, class, function, and template tag. A downstream adapter-only fix is incomplete when the public issue requires direct behavior from a shared setting, storage, configuration, or API layer.
   For callable, lazy, deferred, or environment-dependent configuration, check constructor storage, serialization/deconstruction, and the runtime consumer separately. Preserve the callable until the consumer actually needs a concrete value.
   If deconstruction already returns the original deferred object unchanged, do not modify serialization machinery; correct the runtime consumer instead.
   Deconstruction must preserve all non-default constructor values required to recreate the object. Never drop an importable callable from migration/configuration output merely because it is deferred.
6. Run the narrowest available reproduction or focused test.
   Keep the reproduction minimal and use only paths known to exist; one passing lifecycle assertion is better than a broad script with unrelated filesystem assumptions.
7. Do not use hidden tests, gold patches, network services, subagents, or external coding agents.
8. Finish with the corrected non-empty Git diff. A textual explanation without an edit is incomplete.
