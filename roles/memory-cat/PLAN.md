# MemoryCat PLAN

状态：Active
最后更新：2026-06-02
Owner：Memory maintainers

## Current Status

MemoryCat 已作为第二阶段长期记忆治理角色加入。当前基线包含 prompt、memory-audit skill、SPEC/PLAN 和 `scripts/memory-audit.mjs`。审计脚本可以在没有 memory 文件时通过；有 `MEMORY.md` 时会检查 frontmatter、sections、record metadata、临时任务内容和明显凭证泄露。

```mermaid
flowchart LR
    subgraph Done["Done"]
        Role["role.json"]
        Prompt["memory prompt"]
        Skill["memory-audit skill"]
        Audit["memory audit script"]
        Docs["SPEC/PLAN"]
    end

    subgraph Partial["Partial"]
        Frontmatter["frontmatter checks"]
        Sections["section checks"]
        Privacy["privacy smoke"]
        Transient["transient content smoke"]
    end

    subgraph Next["Next"]
        Dedup["dedupe report"]
        Rewrite["rewrite proposals"]
        UI["memory review UI"]
    end

    Role --> Prompt
    Prompt --> Skill
    Skill --> Audit
    Audit --> Frontmatter
    Audit --> Privacy
    Audit --> Transient
    Transient --> Dedup
    Dedup --> Rewrite
    Rewrite --> UI
```

## Milestones

1. MemoryCat role baseline：completed.
2. `memory:audit` baseline：completed.
3. Frontmatter/section/metadata checks：completed.
4. Deduplication report：not started.
5. Rewrite/delete proposal workflow：not started.
6. Dashboard memory review UI：not started.

## Next Steps

- Add fixture tests for valid and invalid `MEMORY.md`.
- Add duplicate and near-duplicate detection.
- Add report output format for Dashboard or ReviewerCat.
- Consider a user-facing memory review page.

## Acceptance Criteria

- Long-term memory remains on-demand by contract.
- Transient task state and credentials are flagged.
- Memory records have stable metadata ids.

## Verification Log

- 2026-06-02：Added MemoryCat role resources and `scripts/memory-audit.mjs`; local run passes when no memory files exist.

## Risks / Open Questions

- Heuristic transient detection may need tuning for mixed Chinese/English notes.
- User-edited memory may intentionally omit metadata; audit should eventually support repair mode.

