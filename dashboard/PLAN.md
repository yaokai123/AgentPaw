# Dashboard Plan

## Current Status

Dashboard Room is now the multi-agent workspace in the local dashboard. A user can pull multiple role agents into the Room, see them seated around a large frontend-drawn meeting table in a white cyber-office meeting room, and send a result target either to one agent or to every agent currently present. A broadcast task becomes the current Room goal and appears on the wall board. Each agent is backed by its own role-scoped `AgentSession`, and agents communicate through a role-neutral private-message primitive.

Dashboard pet Chat now has its own visible JSONL history for work-trace replay. The history stores decorated SSE events for the Chat page and is intentionally separate from IM-platform records and `AgentSession` provider context.

Dashboard managed services now cover the maintained Feishu, Weixin, and Pet entries. The retired CatsCompany IM service is no longer exposed in service control, config editing, or service logs.

Dashboard Governance now exposes tenant tool policy management and authorization audit inspection. Operators can list tenants, edit common allow/deny/default rules, preserve advanced role/user/resource JSON rules, save through the validated policy API, manage tenant roles/users through API surfaces, and inspect `tool_authorization` events through MySQL-backed long-retention search with pagination, aggregation, saved presets, and CSV export. Bounded session JSONL scanning remains a local fallback. Dashboard Cost Center now exposes token usage, estimated cost, tool-schema token savings, evidence-reference character savings, filters, pagination, aggregate summaries, CSV export, active budget policy editing, budget alert inspection, report presets, Skill/Role quality rollups, business KPI widgets, and opt-in external alert delivery through `/api/cost/events`, `/api/cost/budgets`, `/api/cost/alerts`, `/api/cost/presets`, `/api/cost/reports/skill-quality`, `/api/cost/reports/kpis`, and `XIAOBA_COST_ALERT_WEBHOOK_URL`; the page is now arranged as a cost cockpit with compact filter controls, signal cards, event lane, side quality/KPI stack, and policy editor lane. Dashboard Skill Factory now exposes the skill asset lifecycle in the browser: registry inspection, deterministic eval runs, scorecard review, publish gate actions, release pointer inspection, quality metrics, and improvement draft creation through `/api/skill-factory/*`; the page is now arranged as an operator workbench with command controls, registry cards, scorecards, release pointers, and quality metrics. Dashboard Issue Tracker now exposes configurable stage blocks, task type templates, issue records, stage transitions, comments, activity streams, agent DM prompts, and agent workstation cards through `/api/issues/*` and `/?page=issues`.

```mermaid
flowchart LR
    subgraph Done["Done"]
        Nav["Room nav"]
        Surface["Frontend-drawn seat UI"]
        API["Room API"]
        Scoped["Role-scoped sessions"]
        Goal["Wall goal board"]
        PM["room_message private DM"]
        Stream["SSE pet events"]
        ChatHistory["pet chat JSONL replay"]
        Logs["pet runtime logs in service modal"]
        Governance["tenant policy and audit UI"]
        MysqlAudit["MySQL audit store"]
        CostCenter["cost center UI/API"]
        BudgetPolicy["budget policy editor"]
        BudgetAlerts["budget alert view"]
        CostPresets["cost report presets"]
        SkillQuality["Skill/Role quality rollup"]
        BusinessKpis["business KPI widgets"]
        AlertWebhook["external alert webhook"]
        SkillFactory["Skill Factory operator page"]
        SkillEval["eval / scorecard / publish"]
        IssueTracker["Issue Tracker workflow page"]
        Workstations["agent workstation cards"]
    end

    subgraph Pending["Pending"]
        Durable["Durable room trace"]
        Eval["Reviewer room eval"]
        A2A["External A2A bridge"]
        PR["PR handoff"]
    end

    Nav --> Surface
    Surface --> API
    Surface --> Goal
    API --> Scoped
    Scoped --> PM
    PM --> Stream
    Stream --> ChatHistory
    Stream --> Logs
    Logs --> Governance
    Logs --> MysqlAudit
    MysqlAudit --> Governance
    Logs --> CostCenter
    CostCenter --> BudgetPolicy
    CostCenter --> BudgetAlerts
    CostCenter --> CostPresets
    CostCenter --> SkillQuality
    CostCenter --> BusinessKpis
    BudgetAlerts --> AlertWebhook
    SkillFactory --> SkillEval
    SkillFactory --> IssueTracker
    IssueTracker --> Workstations
    Stream --> Durable
    Durable --> Eval
    Eval --> A2A
    Eval --> PR
```

## Milestones

1. Room page MVP: completed.
2. Free multi-agent visual workspace: completed.
3. Backend Room API: completed on the current `/api/room/*` route namespace.
4. Role-scoped prompt/skills/tools per room agent: completed.
5. SSE event stream per room agent: completed.
6. Role-neutral private-message primitive: completed.
7. Frontend-drawn meeting-table Room visual refresh: completed.
8. Broadcast task rendered as current Room goal on the wall board: completed.
9. Durable room trace and replay: not started.
10. Feishu room bridge / external A2A: not started.
11. Dashboard pet Chat visible JSONL replay: completed.
12. Dashboard token frontend UX for protected API/SSE calls: completed.
13. Governance page for tenant policy management and authorization audit: completed.
14. MySQL-backed long-retention authorization audit with pagination, aggregation, and CSV export: completed.
15. Tenant role/user policy API, audit resource dimensions, audit report presets, and audit retention cleanup: completed baseline.
16. Cost Center API and page for token/cost/savings aggregation and CSV export: completed baseline.
17. Cost budget policy editor and budget alert view: completed baseline.
18. Cost report presets and Skill/Role quality rollups: completed baseline.
19. Business KPI widgets and opt-in external cost alert webhook delivery: completed baseline.
20. Skill Factory operator page: completed baseline.
21. Skill Factory and Cost Center product layout polish: completed.
22. Issue Tracker stage-block workflow page and API: completed baseline.

## Next Steps

- Add durable room trace files so a run can be replayed and reviewed.
- Add UI affordances for clearing, searching, or filtering Dashboard pet Chat work-trace history if the visible JSONL grows beyond simple replay.
- Add Room-specific tests with a fake AI service so message streaming can be verified without external model credentials.
- Add ReviewerCat eval cases for Room-driven EngineerCat tasks.
- Add richer visual forms for tenant role/user membership and audit preset editing on top of the completed API surfaces.
- Add deployment-specific downstream connectors only when a real target system requires a custom payload beyond the generic webhook.
- Add richer Skill Factory manifest editing and tenant-scoped release controls once built-in skills have full `skill.json` adoption.
- Wire Issue Tracker agent DM prompts into concrete Room/IM/iOS delivery once a target client contract is chosen.
- Add persisted issue search, tenant scoping, and approval policies when Issue Tracker moves from local operator baseline to multi-tenant production workflow.
- Continue polishing the spatial Room surface: drag positions, richer movement, and compact status bubbles.

## Owners

- Frontend surface: `dashboard/index.html`.
- Dashboard API: `src/dashboard/routes/api.ts`.
- Governance surface: `dashboard/index.html`, `src/dashboard/routes/api.ts`, `src/tools/authorization/tool-policy-store.ts`, `src/utils/tool-audit-store.ts`.
- Issue Tracker surface: `dashboard/index.html`, `src/dashboard/routes/api.ts`, `src/dashboard/issue-tracker-store.ts`.
- Dashboard pet chat API and visible history: `src/pet/channel.ts`, `src/pet/chat-history-store.ts`, `dashboard/pet-runtime.js`.
- Room runtime: `src/dashboard/room-channel.ts`.
- Role-scoped prompt/skills/tools: `src/utils/prompt-manager.ts`, `src/skills/skill-manager.ts`, `src/bootstrap/tool-manager.ts`, `src/roles/runtime-role-registry.ts`.

## Acceptance Criteria

- `npm run build` passes.
- `GET /api/navigation/open?page=room` is accepted.
- `GET /api/navigation/open?page=governance` is accepted.
- `GET /api/room/roles` returns role agents and current `cwd`.
- Room page can pull multiple role agents into the workspace.
- The Room floor shows a frontend-drawn white cyber-office meeting room with a large meeting table.
- Dispatching a task to Room updates the wall board to show that task as the current Room goal before agents begin work.
- The visible chair count equals the supported maximum multi-agent count, currently 8, and the backend rejects more agents once all seats are occupied.
- Each added agent occupies one seat and renders as an animated pet with a status dot, speech bubble, and selectable detail panel.
- Every Room agent exposes the same `room_message` tool for private natural-language messages to another agent.
- `POST /api/room/messages` can deliver a private message, publish `room_message` events to sender and recipient, and wake the recipient agent.
- Mobile viewport does not horizontally overflow.
- Missing model credentials fail visibly as a room agent error instead of pretending success.
- The `pet` service log modal shows in-process Dashboard chat runtime logs for `pet:*` sessions, matching the child-process log behavior of Feishu and Weixin.
- Dashboard service control and config screens do not expose the retired CatsCompany IM adapter.
- Saving model config from the Dashboard config page updates the running Dashboard process environment immediately, so new pet and Room agent calls use the saved provider/model without a restart.
- The Config page can save a Dashboard API token in browser-local storage, and protected API calls plus Pet/Room SSE streams attach it automatically.
- The Governance page can list tenant policies, save a tenant policy through `/api/policies/tools/tenants/:tenantId`, and delete a tenant policy without direct JSON file editing.
- The Governance API can upsert and delete tenant roles/users without direct JSON file editing.
- The Governance page can query `/api/policies/tools/audit/events` with pagination, display allowed/denied tool authorization evidence with tenant, user, tool, policy id, reason, and resource dimensions, show aggregate counts, apply saved presets, and export the filtered result as CSV.
- The Cost Center page can query `/api/cost/events`, show token/cost/savings aggregate cards, filter by tenant/user/provider/model/role/event type, paginate rows, and export CSV.
- The Cost Center page can load and save the active cost budget policy through `/api/cost/budgets`, and can inspect budget warning/blocking rows through `/api/cost/alerts`.
- The Cost Center page can load/save cost report presets through `/api/cost/presets`, apply `preset=` to cost queries, and display Skill/Role quality rollups from `/api/cost/reports/skill-quality`.
- The Cost Center page can display business KPI widgets from `/api/cost/reports/kpis`, including provider calls, average tokens per provider call, budget blocks, and top role/provider/model/skill labels.
- The Skill Factory page can query `/api/skill-factory/registry`, list scorecards from `/api/skill-factory/evals`, run deterministic eval through `/api/skill-factory/evals/run`, publish a passing scorecard through `/api/skill-factory/releases/publish`, inspect release pointers through `/api/skill-factory/releases`, inspect quality events through `/api/skill-factory/metrics`, and create non-published improvement drafts through `/api/skill-factory/improvements`.
- The Issue Tracker page can query `/api/issues/tracker`, edit stage blocks and type templates, create an issue from a selected task type, transition the active stage, add comments, show a per-issue activity stream, and show agent workstation cards with pending DM prompts.
- `GET /api/navigation/open?page=issues` is accepted.
- The Skill Factory and Cost Center pages use operational layouts that keep primary actions, filters, summaries, event streams, and secondary panels visually separated on desktop and collapsed into one-column flows on mobile.
- Budget warning/block decisions can be delivered to an opt-in external webhook through `XIAOBA_COST_ALERT_WEBHOOK_URL` without exposing raw session ids and without blocking runtime turns if delivery fails.
- Dashboard pet Chat writes visible replay events to `data/chat/sessions/pet_<petId>.jsonl`.
- `GET /api/pet/events?replay=1` can restore Dashboard pet Chat work trace after a process restart.
- Dashboard pet Chat visible history remains separate from IM-platform canonical chat records and `data/sessions` provider context.

## Verification Log

- 2026-05-25: `npm run build` passed after adding role-scoped Room runtime.
- 2026-05-25: Playwright opened `/?page=room`, verified 4 role buttons, pulled EngineerCat and InspectorCat into the room, confirmed both pet canvases had nonblank pixels, and found no mobile overflow at 390px.
- 2026-05-25: Local room message smoke reached the Room agent SSE path; current dashboard process lacked model credentials, so the pet stayed in `failed` state in both UI and `/api/room/agents` instead of pretending success.
- 2026-05-25: `npm test -- tests/roles.test.ts tests/tool-manager-roles.test.ts tests/pet-channel.test.ts tests/engineer-cat-omc-caller.test.ts` passed, covering 193 tests in the current run.
- 2026-05-25: Room communication design corrected from role-specific workflow verbs to a single IM-style private-message primitive.
- 2026-05-25: Browser smoke confirmed `POST /api/room/messages` publishes `DM to` on the sender agent, `DM from` on the recipient agent, keeps both pet canvases nonblank, and reports no console errors.
- 2026-05-25: Frontend was reshaped from card-like agent panels into a Room surface with free agent nodes and a selected-agent detail log.
- 2026-05-25: `node --import tsx --test tests/dashboard-service-logs.test.ts tests/logger.test.ts` verified the `pet` service logs include in-process `pet:*` runtime lines while excluding Feishu and unscoped Dashboard logs.
- 2026-05-25: `npm run build` and `git diff --check -- dashboard/index.html dashboard/SPEC.md dashboard/PLAN.md` passed after the Room white cyber-office refresh.
- 2026-05-25: Browser verified `/?page=room` at 1470x900 and 390x844: visible Room copy uses the new naming, old workspace selectors are absent, 4 role buttons render, the Room floor/detail panels render, and neither viewport has horizontal overflow.
- 2026-05-25: Browser rechecked the Room visual language after replacing the dark cyber treatment with white glass panels, light grid lines, blue/warm accents, and dashboard-matching surfaces; desktop 1470x900 and mobile 390x844 still have no horizontal overflow.
- 2026-05-25: `npm run build` and `git diff --check -- dashboard/index.html dashboard/SPEC.md dashboard/PLAN.md src/dashboard/room-channel.ts` passed after replacing the image background with a frontend-drawn meeting room.
- 2026-05-25: Playwright verified `/?page=room` at 1470x900 and 390x844: 8 seats render, 1 occupied seat matches 1 room agent, no image background is used, the round table exists, the label shows `1/8`, and neither viewport has horizontal overflow.
- 2026-05-25: API smoke created 8 room agents successfully and confirmed the 9th `POST /api/room/agents` returns 400, matching the frontend seat count.
- 2026-05-26: Removed the redundant Room hero strip; `npm run build`, browser verification, and Playwright checks at 1470x900 and 390x844 confirmed the page now starts at `.room-shell`, keeps 8 seats and the round table, and has no horizontal overflow.
- 2026-05-26: Compacted the Room Agent Bay on narrow layouts; browser verification and Playwright checks at 599x837, 390x844, and 1470x900 confirmed the role dock becomes a two-column compact tray, keeps all 4 role buttons usable, preserves 8 room seats, and has no horizontal overflow.
- 2026-05-26: Reworked the Room floor visual from a heavy blueprint-style scene into a quieter white meeting table surface; browser verification and Playwright checks with 5 active agents at 599x837, 390x844, and 1470x900 confirmed no window/console placeholder elements render, narrow screens show only the selected agent label, all 8 seats remain, and there is no horizontal overflow.
- 2026-05-26: Rebalanced the Room layout so Agent Bay is a 58px top tray at narrow widths, the Room floor renders before the dispatch input, and the table/seat geometry no longer overlaps; `npm run build`, browser verification, and Playwright checks at 692x663, 390x844, and 1470x900 passed with 5 active agents and no horizontal overflow.
- 2026-05-26: Confirmed the Room backend and frontend still support 8 agents; API smoke created 8 agents and the 9th `POST /api/room/agents` returned 400. The Room floor was simplified into a cleaner meeting-table seat canvas with no fake decor or foreground table occlusion; Playwright checks at 692x663, 390x844, and 1470x900 covered empty, 5-agent, and 8-agent states with no horizontal overflow.
- 2026-05-26: Removed the white framed backgrounds from Room pet stages so role pets render on transparent hit areas with only soft state shadows; `npm run build` passed and Playwright verified 5-agent and 8-agent states at 692x663, 390x844, and 1470x900 with transparent stage backgrounds, no label overlap, and no horizontal overflow.
- 2026-05-26: Added the Room wall goal board. `npm run build` and `git diff --check -- dashboard/index.html dashboard/SPEC.md dashboard/PLAN.md` passed; Browser verified dispatching a Room task renders it as the current goal on the wall board, keeps the composer clear, and has no horizontal overflow at 1280x720 and 390x844.
- 2026-05-26: Dashboard config save now refreshes runtime environment values for non-masked keys, Electron Dashboard startup loads the persisted `.env` with override semantics, and `tests/dashboard-config-api.test.ts` covers immediate model/provider visibility through `/api/status`.
- 2026-05-27: Added Dashboard pet Chat visible JSONL replay under `data/chat/sessions`; `node --import tsx --test tests/pet-channel.test.ts` verified write, API read, and replay after `PetChannel` restart.
- 2026-05-27: Retired CatsCompany from Dashboard managed services and config UI; `npm run build`, `node --import tsx --test tests/dashboard-service-logs.test.ts tests/anthropic-provider-extra-fields-bug.test.ts`, and browser checks on `/?page=services` plus `/?page=config` passed with no CatsCompany entry.
- 2026-06-02: Added Config-page Dashboard API token UX. The browser stores the token locally, protected API calls send `X-XiaoBa-Token`, and Pet/Room SSE URLs carry the token query fallback. Verification: targeted Dashboard token/security/config/skills/PetChannel tests passed.
- 2026-06-20: Added Governance page tenant policy management and authorization audit inspection. Dashboard can edit tenant tool policies through the validated policy API and query recent session JSONL `tool_authorization` events through `/api/policies/tools/audit/events`. Verification: `npm.cmd run build` passed, Dashboard policy API plus authorization tests passed 10/10, and inline Dashboard scripts parsed successfully.
- 2026-06-20: Added MySQL-backed long-retention authorization audit. `MysqlStatePersistence` now derives rows into `xiaoba_tool_authorization_audit`, Dashboard audit queries prefer MySQL with pagination and aggregate counts, CSV export is available, JSONL remains a fallback, and the live state-backend integration lane verifies an audit-table round trip. Verification: `npm.cmd run build` passed and targeted MySQL persistence, Dashboard policy API, and authorization tests passed 18/18.
- 2026-06-20: Completed governance API gaps for tenant roles/users, resource-dimensional audit queries, saved audit presets, and audit retention cleanup. Verification: `npm.cmd run build` passed and targeted Dashboard policy, authorization, memory, and MySQL persistence tests passed 27/27.
- 2026-06-20: Added Dashboard Cost Center backed by CostEventStore and `/api/cost/events`. It displays token totals, estimated cost, schema-token savings, evidence-reference savings, row filters, pagination, and CSV export. Verification: `npm.cmd run build` passed, Dashboard inline scripts parsed successfully, and targeted cost/Dashboard tests passed.
- 2026-06-20: Added Dashboard budget policy CRUD and budget alert inspection through `/api/cost/budgets` and `/api/cost/alerts`, connected to the Cost Center page. Verification: `npm.cmd run build` passed and targeted cost budget/Dashboard/runner tests passed 10/10.
- 2026-06-20: Added Cost Center report presets and Skill/Role quality rollups through `/api/cost/presets` and `/api/cost/reports/skill-quality`, with Dashboard preset selection/editing and quality report rendering. Verification: `npm.cmd run build`, Dashboard inline script parsing, and targeted cost/Dashboard tests passed 11/11.
- 2026-06-20: Added business KPI widgets and opt-in external cost alert webhook delivery. Verification: `npm.cmd run build`, Dashboard inline script parsing, targeted cost/Dashboard tests passed 13/13, and webhook delivery tests verified bearer auth plus redacted session identity.
- 2026-06-21: Added Dashboard Skill Factory operator page for registry, eval, scorecards, publish, release pointers, metrics, and improvement drafts. Verification: Dashboard inline scripts parsed successfully; `npm.cmd run build` passed; targeted Dashboard Skill Factory UI/API/token tests passed 3/3; `npm.cmd run docs:gate` passed 141 checks; local Dashboard started at `http://127.0.0.1:3800/?page=skill-factory` and `/health` returned 200. Playwright browser smoke was attempted but the local Playwright Chromium binary is not installed.
- 2026-06-21: Reworked Skill Factory into an operator workbench and Cost Center into a cost cockpit with responsive card/lane layouts. Verification: Dashboard inline scripts parsed successfully; `npm.cmd run build` passed; targeted Dashboard Skill Factory UI/API, token UI, and Cost API tests passed 7/7.
- 2026-06-21: Corrected Cost Center DOM placement so the page lives inside the standard Dashboard main content wrapper, then refined the Cost cockpit into a balanced top-signal, filter, event-lane, insight-stack, and policy-editor layout. Verification: inline Dashboard scripts parsed successfully, content-order probe confirmed Cost is inside `.main-wrapper`, `npm.cmd run build` passed, and targeted Dashboard Cost/API/token UI tests passed 6/6.
- 2026-06-21: Added Dashboard Issue Tracker baseline with configurable stage blocks, task type templates, issue creation, stage transition/comment APIs, activity stream, agent DM prompts, and workstation cards. Verification: `npm.cmd run build` passed; `node --import tsx --test tests/dashboard-issue-tracker-api.test.ts` passed; inline Dashboard scripts parsed successfully; `npm.cmd run docs:gate` passed 141 checks.

## Risks / Open Questions

- Room state is process-local; refresh can recover active agents from the current process but not from a restart.
- Room message success depends on local model credentials.
- Long-running Room tasks need durable trace, cancel/resume UI, and validation summaries before they can be treated like AutoDev cases.
- Governance audit now has MySQL-backed long-retention search, cleanup retention, and saved preset APIs; richer visual preset/member editors are still future work.
- Cost Center has active budget policy management, budget alert inspection, report presets, Skill/Role quality rollups, business KPI widgets, and opt-in external alert delivery; future connector work should be driven by concrete target systems.
- Skill Factory now has an operator page; manifest editing, approval workflow, and tenant-scoped release controls are still deeper product features.

## Status Maintenance Rules

- If Room gains durable trace, update `SPEC.md` data contracts.
- If Room starts creating PRs or AutoDev cases, add acceptance criteria for those handoffs.
- Do not add role-specific Room protocol verbs; encode collaboration intent as natural-language private messages.
- Do not claim Room is a complete external A2A system until cross-process protocol and replay evidence exist.
