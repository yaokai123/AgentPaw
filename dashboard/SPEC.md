# Dashboard Spec

## Problem

XiaoBa Dashboard is the local operator surface for runtime status, roles, skills, config, pet chat, and multi-agent pet work. The user-facing Room page lets a human pull multiple role agents into one frontend-drawn white cyber-office meeting room with a large meeting table, then send an outcome-oriented task as the current Room goal and broadcast it to seated agents without turning the experience into a terminal or card wall.

## Scope

In scope:

- Static dashboard pages served by `src/dashboard/server.ts`.
- API routes under `src/dashboard/routes/api.ts`.
- Governance page in `dashboard/index.html` for tenant tool policy management and authorization audit inspection, arranged as a policy workbench with a tenant rail, direct tool boundaries, collapsible advanced JSON rules, and a compact audit query lane.
- Dashboard language switcher persists the selected Chinese or English locale locally; visible operator text is supplied through the shared interface dictionary, while stable product names, identifiers, API names, and schema fields remain unchanged.
- The language switcher re-renders both static controls and controlled dynamic Dashboard views (including Issue workflow, quality findings, scorecards, P3 gate, Governance, and Cost). User-authored content, evidence payloads, IDs, API names, and other stable technical identifiers are intentionally preserved verbatim.
- Dashboard workbench visuals use a shared layout system in `dashboard/index.html`: a persistent navigation rail, stable top bar, responsive content canvas, common card treatment, compact action controls, and a single spacing/border hierarchy. This presentation layer does not alter control-plane APIs or runtime behavior.
- Factory, Issue Tracker, Governance, and Cost follow the same visual reading order: command bar, primary work area, supporting insights, then configuration. Responsive CSS collapses columns without changing workflow order or API behavior.
- The Roles page may present a deterministic, role-specific micro-task animation per built-in role. This is a visual orientation aid only: it does not create, dispatch, persist, or alter runtime tasks, and it honors reduced-motion preferences.
- Role avatars retain the established XiaoBa bear mascot. Roles that previously reused the base bear now use conservatively edited variants of that same mascot, preserving its face, proportions, pose, and pixel-art identity while adding only a small role accessory; existing role-specific bear artwork remains unchanged. This is visual-only and does not alter role configuration.
- Cost Center page in `dashboard/index.html` for token/cost/savings aggregation, budget policy management, budget alert inspection, report presets, Skill/Role quality rollups, business KPI widgets, advisory strategy-decision records, external alert delivery visibility, and export, arranged as a cost cockpit with filters, signal cards, an event lane, quality/KPI side stack, and policy editors.
- Skill Factory page in `dashboard/index.html` for skill registry inspection, deterministic eval runs, scorecard review, publish gate actions, release pointer inspection, quality metrics, and improvement draft creation, arranged as an operator workbench with command controls, registry cards, scorecards, release pointers, and metric cards.
- Issue Tracker page in `dashboard/index.html` for configurable task stage blocks, task type templates, issue records, stage transitions, comments, activity streams, agent DM prompts, agent workstation cards, and an observation-only task-decision candidate panel.
- Restricted DAG template controls and Run-detail approval actions in the Issue Tracker page for operator-owned read-only workflow execution.
- Dashboard pet chat in `dashboard/index.html`, backed by `src/pet/channel.ts`, with a visible JSONL event history for Chat work-trace replay.
- Room backend runtime in `src/dashboard/room-channel.ts` using `/api/room/*` as the current internal route namespace.
- Multiple room agent seats, each backed by its own `AgentSession`, role prompt, role skills, role-specific tools, pet sprite, and SSE message stream.
- A role-neutral private-message primitive for Room agent-to-agent communication.
- A visual multi-agent Room in `dashboard/index.html`: a frontend-drawn meeting room first, a wall goal board showing the latest dispatched Room task, a fixed set of supported seats around a large meeting table, role pets occupying seats as agents are added, and detailed logs only after selecting an agent terminal.
- Task Command Center MVP: persist a Room goal, workspace, and recoverable agent descriptors; create and inspect planned Room `ExecutionRun` records without automatically dispatching model/tool work.

Out of scope for the current Room:

- Multi-instance Room coordination, active provider-turn continuation, and exactly-once cross-process dispatch after a restart.
- Full AutoDev case lifecycle from the room.
- A networked cross-machine A2A protocol.
- Automatic PR handoff without explicit role/tool support.
- Native iOS client sync and external work-group/DM delivery beyond the Dashboard baseline activity stream.

## Current Architecture

```mermaid
flowchart LR
    subgraph Inputs["Inputs：operator"]
        Human["Dashboard user"]
        Roles["Role catalog"]
        Mission["Outcome request"]
    end

    subgraph Room["Room：frontend-drawn meeting room"]
        UI["Meeting-table seat UI"]
        GoalBoard["Wall goal board"]
        Command["Task Command Center"]
        API["Room API"]
        Seats["RoomAgent seats"]
        PM["Private-message bus"]
    end

    subgraph Runtime["Runtime：role-scoped agents"]
        Sessions["AgentSession per pet"]
        Tools["Role-scoped tools"]
        Skills["Role-scoped skills"]
    end

    subgraph Outputs["Outputs：evidence"]
        SSE["Pet event streams"]
        Trace["Session trace"]
        Artifacts["Tool artifacts"]
    end

    Human --> UI
    Roles --> UI
    Mission --> UI
    Mission --> GoalBoard
    Human --> Command
    Command --> API
    UI --> API
    API --> Seats
    Seats --> PM
    PM --> Seats
    Seats --> Sessions
    Sessions --> Tools
    Sessions --> Skills
    Sessions --> SSE
    Tools --> Artifacts
    Sessions --> Trace
```

## Target Architecture

```mermaid
flowchart LR
    subgraph Operator["Operator"]
        Human["Dashboard user"]
    end

    subgraph Dashboard["Dashboard"]
        RuntimeUI["Runtime / Room / Chat"]
        GovernanceUI["Tenant policy + audit"]
        CostUI["Cost views + budget policy + quality"]
        SkillFactoryUI["Skill Factory lifecycle"]
        IssueUI["Issue Tracker + workstations"]
        DagUI["Workflow graph control"]
        ToolQualityUI["Tool quality findings + scorecards"]
    end

    subgraph ControlPlane["Control plane APIs"]
        RoomAPI["Room API"]
        PolicyAPI["Policy API"]
        AuditAPI["Audit API"]
        CostAPI["Cost API"]
        BudgetAPI["Budget policy API"]
        CostReportAPI["Cost report API"]
        SkillFactoryAPI["Skill Factory API"]
        IssueAPI["Issue workflow API"]
        DagAPI["restricted DAG API"]
        ApprovalAPI["template + approval API"]
        ToolQualityAPI["Tool quality API"]
    end

    subgraph Runtime["Runtime"]
        Run["ExecutionRun / checkpoint"]
        Sessions["AgentSession"]
        Tools["ToolManager"]
        Auth["RBAC / ABAC authorization"]
    end

    subgraph Stores["Stores"]
        DurableState["Redis / filesystem state"]
        PolicyStore["tenant policy store"]
        AuditStore["database audit store"]
        CostStore["database cost store"]
        BudgetPolicy["cost budget policy JSON"]
        SkillArtifacts["skill scorecards / releases / metrics"]
        IssueStore["issue stages / types / records / activity"]
        DagTemplates["persisted DAG templates"]
        ToolQualityStore["inspection events / advisory scorecards"]
    end

    Human --> RuntimeUI
    Human --> GovernanceUI
    Human --> CostUI
    Human --> SkillFactoryUI
    Human --> IssueUI
    Human --> DagUI
    Human --> ToolQualityUI
    RuntimeUI --> RoomAPI
    RoomAPI --> Run
    IssueAPI --> Run
    Run --> Sessions
    Sessions --> Tools
    Tools --> Auth
    Auth --> PolicyStore
    Auth --> AuditStore
    Sessions --> DurableState
    GovernanceUI --> PolicyAPI
    GovernanceUI --> AuditAPI
    PolicyAPI --> PolicyStore
    AuditAPI --> AuditStore
    CostUI --> CostAPI
    CostUI --> BudgetAPI
    CostUI --> CostReportAPI
    SkillFactoryUI --> SkillFactoryAPI
    IssueUI --> IssueAPI
    DagUI --> DagAPI
    DagUI --> ApprovalAPI
    ToolQualityUI --> ToolQualityAPI
    CostAPI --> CostStore
    BudgetAPI --> BudgetPolicy
    CostReportAPI --> CostStore
    SkillFactoryAPI --> SkillArtifacts
    IssueAPI --> IssueStore
    DagAPI --> Run
    ApprovalAPI --> DagTemplates
    ApprovalAPI --> Run
    ToolQualityAPI --> ToolQualityStore
    ToolQualityAPI --> IssueAPI
```

## Concepts

- **Room**: A local frontend-drawn white cyber-office meeting room for multi-agent coordination, presented as role pets seated around a large meeting table rather than terminal panes.
- **Seat limit**: The visible chair count is the frontend-supported maximum multi-agent count. Adding an agent occupies the next open seat; creation is blocked when every seat is occupied.
- **Role pet**: A room seat backed by a role such as `engineer-cat`, `reviewer-cat`, `inspector-cat`, or `researcher-cat`.
- **Role-scoped runtime**: Each room pet gets its own `AgentSession`, role-specific prompt, role skills, and role tools. This avoids relying on the global active dashboard role.
- **Room goal**: The latest task dispatched from the Room broadcast composer. It is rendered on the wall board as the active goal that the room is working toward.
- **Room snapshot**: Atomic local JSON state at `data/dashboard-room/snapshot.json`, containing only the Room goal, workspace, and restart-safe agent descriptors. It never stores live queues, provider context, tokens, or unredacted tool payloads. Restart restores agents as idle sessions.
- **Task Command Center MVP**: A Dashboard control-plane page that turns an operator mission into a planned Room `ExecutionRun`, then lists the recoverable Room snapshot and recent Room runs. Creating a mission does not implicitly invoke a model, call a tool, or start an agent turn.
- **Private message**: The only Room agent-to-agent communication primitive. It mirrors a human social app DM: sender, recipient, text, delivery event, and target wake-up.
- **Outcome dispatch**: A user can message one pet or fan out the same outcome request to multiple pets. The fan-out is still just repeated messages, not a special workflow protocol.
- **Pet stream**: Room messages use SSE events compatible with the existing pet state model: user message, state, text, tool start/end, file, error, and done.
- **Dashboard chat visible history**: Pet Chat stores the decorated SSE events seen by the Dashboard page as append-only JSONL. This is a UI replay/work-trace record, not the canonical IM transcript and not the `AgentSession` provider context.
- **Service logs**: Dashboard service log buttons expose child-process stdout/stderr for managed services. The `pet` log also includes in-process `pet:*` runtime logs emitted by Dashboard chat, because that chat runs inside the Dashboard process instead of a spawned child service.
- **Skill Factory operator page**: A Dashboard workbench that turns skill registry and CLI lifecycle commands into browser actions: inspect registered assets, run deterministic eval, review scorecards, publish passing scorecards, inspect release pointers, review quality events, and create non-published improvement drafts.
- **Cost cockpit**: A Cost Center layout that separates budget/cost filters, top-line usage signals, event streams, quality/KPI diagnostics, alert inspection, and policy editing so operators can scan runtime cost pressure without reading raw logs first. Actual provider usage and pre-request prompt estimates are distinct metrics; estimates are never presented as billed token consumption.
- **Issue stage block**: A reusable workflow stage with owner kind (`human`, `agent`, or `system`), owner id, rejectability, optional/skippable behavior, auto-advance, and gate mode.
- **Issue type template**: A task type assembled from ordered stage block ids. Development, light development, research, and tracking are defaults, but operators can edit or create templates without code changes.
- **Issue activity stream**: Append-only JSONL events for issue creation, stage entry, transition, rejection, skip, close, comment, automatic stage completion, agent DM prompt, and confirmed P3 handoff observations.
- **Agent workstation card**: A Dashboard summary for an agent owner showing active issue ids, pending DM prompts, status, and lightweight usage counts.
- **Tool quality finding (target)**: A redacted, evidence-linked diagnosis derived from an existing structured tool result. Findings are advisory facts first; only high-severity findings may be routed to an Issue Tracker record.
- **ExecutionRun (target)**: The durable, resumable execution identity created by Room, an Issue agent stage, or a workflow. It links the controlling Issue/stage, room agent, checkpoints, tool evidence, costs, quality findings, and artifact manifest without placing raw payloads in the Dashboard store.
- **Restricted DAG (target)**: A user-authored declarative graph of workflow-eligible read-only tool nodes. The Dashboard may create, inspect, and start it, but execution remains in the runtime. Cycles, unknown dependencies, non-eligible tools, workspace writes, external side effects, and implicit retries are rejected before a run exists.
- **DAG template and approval gate (target)**: An operator-owned persisted DAG template may add a human-approval node. The gate pauses the linked `ExecutionRun` and records a pending, approved, or rejected decision; only approval resumes the original run. Run detail renders append-only approval/node/verifier events as a timeline and exposes only controlled receipt artifacts plus their verifier/audit state. Templates and gates never authorize general write/external tools, and concurrent ready batches are deferred.

Room deliberately does not define role-specific protocol verbs such as claim, delegate, review, reopen, or complete. Those are ordinary natural-language intents inside private messages or role prompts. The runtime layer only handles delivery, traceable events, and waking the recipient.

## Data Contracts

Dashboard pet chat visible history:

```ts
// data/chat/sessions/pet_<petId>.jsonl
interface PetVisibleHistoryEvent {
  type:
    | 'user_message'
    | 'state'
    | 'text'
    | 'thinking'
    | 'tool_start'
    | 'tool_end'
    | 'tool_display'
    | 'retry'
    | 'file'
    | 'error'
    | 'done';
  id: number;
  petId: string;
  timestamp: string;
  [key: string]: unknown;
}
```

`GET /api/pet/events?petId=<petId>&replay=1` streams a `connected` event, then replays the persisted visible history plus in-memory live events with duplicate ids removed.

`GET /api/pet/history?petId=<petId>&limit=500` returns the latest visible history events as JSON for Dashboard inspection and future UI tooling.

`DELETE /api/pet/history?petId=<petId>` deletes the Dashboard-visible replay file and clears the in-memory replay buffer for that pet. `/clear --all` in pet chat also clears this visible history before writing the clear confirmation turn.

`GET /api/room/roles`:

```ts
interface RoomRolesResponse {
  cwd: string;
  maxAgents: number;
  taskLimits: {
    maxTurns: number;
    allowedTools: string[];
  };
  roles: Array<{
    roleName: string;
    displayName: string;
    description: string;
    petId: string;
    spriteUrl: string;
  }>;
}
```

`POST /api/room/agents`:

```ts
interface CreateRoomAgentRequest {
  roleName: string;
  cwd?: string;
}
```

`GET|PUT /api/room/state` exposes the recoverable snapshot. `PUT` accepts bounded
`goal` (4,000 characters) and an existing directory `workspace`; it atomically
updates `data/dashboard-room/snapshot.json`.

`GET /api/room/command-center` returns `{ room, runs }`, where `runs` contains the
20 most recent Room-source `ExecutionRun` records. `POST /api/room/command-center/tasks`
accepts `{ goal }`, persists the goal, and creates a `planned` Room run. It does not
dispatch the run to an agent.

`RoomAgentInfo`:

```ts
interface RoomAgentInfo {
  id: string;
  roleName: string;
  displayName: string;
  description: string;
  petId: string;
  spriteUrl: string;
  cwd: string;
  status: 'idle' | 'running' | 'done' | 'failed' | 'stopped';
  createdAt: number;
  lastActiveAt: number;
  lastMessage?: string;
}
```

`POST /api/room/agents/:agentId/message` streams SSE room events. When the caller
supplies a non-empty `messageId`, the bounded value is also propagated as the runtime
`taskId` for tool-quality attribution; daily sampling should therefore use a distinct,
stable message id for each Room task.

`POST /api/room/messages`:

```ts
interface SendRoomPrivateMessageRequest {
  fromAgentId: string;
  to: string; // agent id, or unique role/display name
  text: string;
}
```

Issue Tracker state:

```ts
// data/issues/tracker.json
interface IssueStageDefinition {
  id: string;
  name: string;
  ownerKind: 'human' | 'agent' | 'system';
  ownerId: string;
  rejectable: boolean;
  optional: boolean;
  autoAdvance: boolean;
  gateMode: 'auto' | 'manual';
}

interface IssueTypeTemplate {
  id: string;
  name: string;
  stageIds: string[];
}

interface IssueRecord {
  id: string;
  title: string;
  typeId: string;
  status: 'open' | 'closed';
  currentStageId?: string;
  stageStates: Array<{ stageId: string; status: string; ownerKind?: string; ownerId?: string }>;
}
```

`data/issues/activity.jsonl` stores `IssueActivityEvent` rows with `issueId`, `timestamp`, `type`, `actorKind`, `actorId`, `message`, optional `stageId`, and optional metadata.

Current Issue Tracker APIs:

- `GET /api/issues/tracker`
- `PUT /api/issues/stages`
- `PUT /api/issues/types`
- `POST /api/issues`
- `POST /api/issues/:issueId/transitions`
- `POST /api/issues/:issueId/comments`
- `POST /api/issues/:issueId/handoff-observations` records a confirmed `handoff_missing_context`, `retrieval_miss`, `duplicate_diagnosis`, or `issue_reopened` event with a required evidence reference. It is decision-gate evidence, not task memory.
- `GET /api/issues/decision-retrieval?query=...` ranks local Issue Tracker decision candidates for operator review. It returns bounded issue/activity references plus existing evidence references, has `mode: observation_only`, and must not inject content into an agent session or read raw evidence.

Current Tool Quality APIs and UI (P1/P2 baseline):

- `GET /api/tool-quality/findings` for bounded, identity-scoped finding queries.
- `GET /api/tool-quality/scorecards` for read-only per-tool quality aggregates.
- `GET /api/tool-quality/p3-gate` exposes advisory P3 threshold progress and never approves task memory automatically.
- `POST /api/tool-quality/findings/:findingId/route` to explicitly create or link an Issue Tracker record; automatic repair is out of scope.

The Issue Tracker page includes a compact Tool Quality Findings panel with tool/tenant/category/severity/routing filters, redacted evidence references, explicit high-severity issue creation, and issue navigation. It also displays read-only per-tool advisory scorecards for success rate, average duration, repeat failures, unresolved high-severity findings, and routed findings. Evidence references are copied for authorized `inspect_evidence` use; the browser does not fetch or display raw evidence.

The same panel shows P3 decision-gate progress for persisted findings, distinct task/session identities, observation span, and confirmed handoff/retrieval or duplicate/reopen observations. Numeric completion remains advisory; retrieval-baseline and privacy/retention review are explicit manual requirements.

Room agents also receive a role-neutral tool:

```ts
interface RoomMessageToolInput {
  to: string;
  text: string;
}
```

The tool publishes a `room_message` event to both the sender and recipient, then enqueues the incoming private message as a normal message for the target agent.

`GET /api/services/:name/logs?lines=200` returns recent display log lines. For `feishu`, `weixin`, and managed `pet` child processes, these come from `ServiceManager` stdout/stderr capture. For in-Dashboard pet chat, `pet` also includes recent `Logger` runtime lines whose session id starts with `pet:`.

`GET /api/config` returns the Dashboard `.env` values with sensitive values masked.

`PUT /api/config` updates the Dashboard `.env` file and immediately applies non-masked string updates to the running Dashboard process environment. This keeps new in-process pet and Room `AgentSession` calls aligned with the config page without requiring a Dashboard restart. Masked sensitive values such as `****1234` are preserved and are not written back into `process.env`.

Governance API:

```ts
interface DashboardToolPolicyDocumentResponse {
  path: string;
  exists: boolean;
  document: {
    schema_version: 1;
    global?: unknown;
    tenants: Record<string, unknown>;
  };
}
```

`GET /api/policies/tools` loads the active tenant tool policy document. `PUT /api/policies/tools/tenants/:tenantId` validates and upserts one tenant policy. `DELETE /api/policies/tools/tenants/:tenantId` removes one tenant policy. `PUT/DELETE /api/policies/tools/tenants/:tenantId/roles/:roleId` and `PUT/DELETE /api/policies/tools/tenants/:tenantId/users/:userId` provide tenant role/user management without editing the whole policy document.

`GET /api/policies/tools/audit/events?tenantId=&userId=&toolName=&decision=&resourceType=&resourceAction=&resourceSensitivity=&limit=&offset=` queries long-retention tool authorization audit events from MySQL when `XIAOBA_MYSQL_DSN` is configured, including `total` and aggregate counts by decision, tool, and policy. If MySQL is not configured or is temporarily unavailable, the route falls back to bounded recent `logs/sessions/**/*.jsonl` inspection.

`GET /api/policies/tools/audit/events?format=csv` exports the current filtered authorization audit query as CSV.

`GET /api/policies/tools/audit/presets` returns built-in and custom audit report presets. `PUT /api/policies/tools/audit/presets` replaces the custom preset file used by `?preset=<id>` audit queries.

Cost Center API:

`GET /api/cost/events?tenantId=&userId=&provider=&model=&eventType=&roleName=&skillName=&limit=&offset=` returns queryable CostEvent rows plus aggregate totals for tokens, estimated cost, saved tool-schema tokens, and saved evidence characters. MySQL is used when the cost backend is configured for MySQL; local JSONL is the fallback. `format=csv` exports the current filtered result.

`GET /api/cost/alerts` returns the same bounded query shape filtered to `eventType=budget_decision` so operators can inspect warning/blocking decisions without scanning all cost rows.

`GET /api/cost/budgets` loads the active cost budget policy from `XIAOBA_COST_BUDGET_POLICY_PATH` or `data/policies/cost-budget.json`. `PUT /api/cost/budgets` validates and replaces the policy document. `POST /api/cost/budgets/validate` validates a draft without saving it.

`GET /api/cost/presets` returns built-in and custom cost report presets. `PUT /api/cost/presets` replaces the custom preset file used by `?preset=<id>` cost event and report queries.

`GET /api/cost/reports/skill-quality?tenantId=&roleName=&skillName=&provider=&model=&preset=&limit=` returns a bounded Skill/Role quality rollup with token totals, estimated cost, provider call counts, average tokens per provider call, saved schema/evidence metrics, and budget warning/block counts.

`GET /api/cost/reports/kpis?tenantId=&roleName=&skillName=&provider=&model=&preset=&limit=` returns business KPI widgets for total tokens, estimated cost, provider calls, average tokens per provider call, budget warnings/blocks, savings, and top tenant/provider/model/role/skill labels.

External cost alert delivery is opt-in through `XIAOBA_COST_ALERT_WEBHOOK_URL`. When configured, budget warning/block decisions are delivered as redacted JSON webhook payloads. `XIAOBA_COST_ALERT_WEBHOOK_TOKEN` adds a bearer token header, and `XIAOBA_COST_ALERT_WEBHOOK_TIMEOUT_MS` controls the bounded timeout. Delivery failures must not block the runtime turn.

Dashboard API token UX:

- `XIAOBA_DASHBOARD_AUTH_TOKEN` remains the server-side source of truth.
- The Config page keeps the operator-entered token only in page memory; browser refresh, close, and navigation clear it.
- Dashboard API requests, including fetch-based SSE and CSV export, attach the token only in `X-XiaoBa-Token`; URLs must never carry control-plane tokens.
- A `401` response switches the user to the Config page and marks the in-memory token as missing or invalid.
- Remote Skill registry discovery and manual GitHub installation are deny-by-default. Remote entries must have a trusted GitHub owner, validated bounded metadata, and an explicit environment enablement; registry installation revalidates the server-side approved entry instead of trusting browser-provided repository fields.

## Boundaries

- Room does not mutate files by itself; tools called by a role agent do the work.
- Room tasks are bounded by `XIAOBA_ROOM_MAX_TURNS` (default `4`, maximum `12`). By default, Room exposes only `read_file`, `glob`, `grep`, `inspect_evidence`, and `room_message`; an operator must explicitly set `XIAOBA_ROOM_ALLOWED_TOOLS` to grant a wider tool set for a controlled task.
- For bounded Dashboard Room tasks, unbounded `glob` patterns (`**/*`, `**/**`, and `*`) are blocked. A short Room task must read explicitly named files first or use a targeted discovery pattern, preserving a turn for its final answer.
- When a bounded Room request already names a file path, any `glob` is blocked and the agent must use `read_file` directly. This prevents redundant discovery calls from consuming the four-turn budget.
- OpenAI-compatible model requests have a bounded timeout (`XIAOBA_LLM_REQUEST_TIMEOUT_MS`, default `90000`, clamped to 1s–10min), so an unresponsive provider cannot retain a Room queue indefinitely.
- Room communication is role-neutral; roles may have different capabilities, but the protocol treats every agent as a peer.
- The Room goal board is currently browser-local UI state; durable goal history belongs in the future room trace layer.
- Room is process-local today; durable replay and cross-process A2A are future layers.
- Room currently supports 8 concurrent room agents, matching the frontend's visible meeting-table seat count.
- Governance policy editing uses the same validated Dashboard policy API as operator scripts; the browser does not write policy files directly.
- Governance audit prefers the MySQL `xiaoba_tool_authorization_audit` store for long-retention search, pagination, aggregation, preset queries, and CSV export; bounded JSONL scanning is only a local fallback.
- Cost Center reads runtime cost records from `CostEventStore` and must not mutate historical cost events. It may mutate only operator-owned budget policy and report preset documents through validated `/api/cost/budgets` and `/api/cost/presets` APIs.
- `GET /api/cost/strategy-decisions` projects immutable `tool_schema_selection` cost events into advisory decision rows. It must not automatically change tool permissions, budget policy, retry behavior, or model routing.
