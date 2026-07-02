# SecurityCat PLAN

状态：Active
最后更新：2026-06-02
Owner：Security maintainers

## Current Status

SecurityCat 已作为第一阶段安全边界角色加入。当前是 prompt + role-local skill 驱动，暂不拥有专属 runtime 工具；第一批落地重点是让现有 `safety.ts` 和 contract smoke gate 先形成最低安全闭环。

```mermaid
flowchart LR
    subgraph Done["Done"]
        Role["role.json"]
        Prompt["security prompt"]
        Skill["security-review skill"]
        Docs["SPEC/PLAN"]
    end

    subgraph Partial["Partial"]
        Safety["path/.env safety"]
        Shell["dangerous shell patterns"]
        Gate["contract smoke privacy checks"]
    end

    subgraph Next["Next"]
        Auth["Dashboard/Pet auth"]
        Install["skill install trust"]
        Evidence["structured security evidence"]
    end

    Role --> Prompt
    Prompt --> Skill
    Skill --> Safety
    Safety --> Gate
    Gate --> Auth
    Auth --> Install
    Install --> Evidence
```

## Milestones

1. SecurityCat role baseline：completed.
2. Path and `.env` safety baseline：completed.
3. Contract smoke privacy baseline：completed.
4. Dashboard/Pet auth boundary：partial through Dashboard API token baseline.
5. Skill install trust review：partial through GitHub URL/path validation and dependency install opt-in.
6. Security release gate：not started.

## Next Steps

- Add frontend token persistence UX for intentional non-local Dashboard use.
- Add skill install source validation and dependency install confirmation.
- Add trusted registry/signature policy for SkillHub entries.
- Make credential/privacy scan reusable by BenchCat verifier.
- Add security findings handoff format for EngineerCat and ReviewerCat.

## Acceptance Criteria

- Security-sensitive tools cannot read/write outside workspace by default.
- `.env` access requires explicit opt-in.
- Contract smoke can fail on obvious credentials.
- SecurityCat findings identify severity, evidence, owner and gate recommendation.

## Verification Log

- 2026-06-02：Added SecurityCat role resources and docs; added path and `.env` safety boundary plus test coverage; added contract smoke privacy checks.
- 2026-06-02：Added Dashboard API token baseline and skill install trust baseline: non-loopback Dashboard requires `XIAOBA_DASHBOARD_AUTH_TOKEN`; token-protected `/api` access is supported; skill install validates safe target names and GitHub repo URLs, avoids shell-built git/npm/pip commands, and skips dependency auto-install unless `XIAOBA_SKILL_INSTALL_DEPS=true`.

## Risks / Open Questions

- Dashboard API auth has a baseline, but Pet/Dashboard frontend token UX and finer endpoint permissions remain open.
- Skill install validates source shape and command safety, but still needs a stronger trusted registry/signature policy.
- Tool-level policy remains coarse until structured ToolResult/evidence is promoted.
