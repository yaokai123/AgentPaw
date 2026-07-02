# OpsCat PLAN

状态：Active
最后更新：2026-06-02
Owner：Ops maintainers

## Current Status

OpsCat 已作为第二阶段运维角色加入。当前基线包含 prompt、environment-health skill、SPEC/PLAN 和 `scripts/health-check.mjs`。健康检查可以在无依赖环境运行，并明确指出 `node_modules`、`typescript`、`tsx` 是否缺失。第八阶段增加了 opt-in service readiness：`npm run ops:health -- --services` 会启动临时 Dashboard/Pet 服务并探测 status endpoint 与 Dashboard non-loopback token 边界。

```mermaid
flowchart LR
    subgraph Done["Done"]
        Role["role.json"]
        Prompt["ops prompt"]
        Skill["environment-health skill"]
        Health["ops health script"]
        Docs["SPEC/PLAN"]
    end

    subgraph Partial["Partial"]
        Dependency["dependency readiness"]
        RoleDocs["role doc completeness"]
        Scripts["script availability"]
    end

    subgraph Next["Next"]
        Services["service readiness"]
        Release["release diagnostics"]
        CI["CI health reporting"]
    end

    Role --> Prompt
    Prompt --> Skill
    Skill --> Health
    Health --> Dependency
    Health --> RoleDocs
    Dependency --> Services
    Services --> Release
    Release --> CI
```

## Milestones

1. OpsCat role baseline：completed.
2. `ops:health` baseline：completed.
3. Dependency readiness check：completed.
4. Service readiness checks：completed baseline for Dashboard/Pet through `ops:health -- --services`.
5. Release diagnostics：completed CI baseline through `npm run release:gate` and workflow artifact publishing.
6. CI health report artifact：not started.

## Next Steps

- Extend service readiness checks to Feishu/Weixin once credential-free smoke startup exists.
- Extend release workflow diagnostics to include Electron build assets and service liveness.
- Monitor first remote CI runs for platform-specific npm cache, Electron dependency, and artifact retention issues.
- Add machine-readable JSON mode for `ops:health`.

## Acceptance Criteria

- Missing dependencies are reported as environment blockers, not code failures.
- Role docs missing SPEC/PLAN are reported.
- Build/test readiness can be checked before attempting expensive commands.
- Release readiness can be checked through `npm run release:gate -- --quick` or full `npm run release:gate`.
- CI uploads release readiness evidence from `data/release-gates/*.json`, including environment metadata, step summaries, and bounded output tails.
- Dashboard/Pet service liveness can be checked with `npm run ops:health -- --services`.

## Verification Log

- 2026-06-02：Added OpsCat role resources and `scripts/health-check.mjs`; local run fails only on missing dependency state (`node_modules`, `typescript`, `tsx`) after missing durable role docs were fixed.
- 2026-06-03：Added the project release gate baseline. `npm run release:gate -- --quick` now chains docs gate, ops health, contract smoke, memory audit, and build; full `npm run release:gate` adds `npm test`. Verification: quick gate passed; full gate passed with 203/203 tests.
- 2026-06-03：Wired release gate into CI. Pull requests run quick gate, main/tag release paths run full gate, and workflows upload release gate reports as artifacts. Verification: `npm run docs:gate` passed 81 checks after workflow wiring was added to the docs gate.
- 2026-06-03：Enhanced release gate reports to `version: 2` with environment metadata, parsed step summaries, stdout/stderr tails, and `--out` support. Verification: targeted release gate report test passed; quick release gate passed with enhanced report output.
- 2026-06-03：Added service readiness probes. Dashboard and Pet now expose root/API status endpoints; `ops:health -- --services` starts temporary services, checks those endpoints, and verifies Dashboard refuses non-loopback listening without `XIAOBA_DASHBOARD_AUTH_TOKEN`. Verification: `npm run ops:health -- --services` passed 45 checks; targeted Ops health service readiness test passed.

## Risks / Open Questions

- `ops:health -- --services` currently covers Dashboard/Pet liveness; Feishu/Weixin credential-free startup probes are still pending.
- It does not yet validate model credentials or IM platform credentials.
