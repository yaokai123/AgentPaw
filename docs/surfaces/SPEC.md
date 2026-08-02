# Surfaces SPEC

Status: Active
Last updated: 2026-06-18
Scope: user entrypoints, including `src/commands`, `src/feishu`, `src/weixin`, `src/pet`, `src/dashboard`, `dashboard`, and `electron`.

Surfaces normalize different user-facing protocols into the shared local-first agent harness. CLI, Feishu, Weixin, Pet, Dashboard, and Electron have different authentication, event, file, and delivery semantics, but they must not each implement their own agent loop. Dashboard Issue Tracker now renders an Issue-scoped cross-role delivery timeline from bounded activity metadata while evidence files remain authoritative.

## Scope

In scope:

- CLI command entrypoints under `src/commands/**`.
- IM platform adapters under `src/feishu/**` and `src/weixin/**`.
- Pet and Dashboard runtime entrypoints under `src/pet/**`, `src/dashboard/**`, and `dashboard/**`.
- Electron desktop shell integration under `electron/**`.
- Surface-level session keys, channel callbacks, upload/download boundaries, SSE, service control, and configuration entrypoints.

Out of scope:

- Provider transcript handling; see `docs/harness/SPEC.md`.
- Role and skill policy; see `docs/roles/SPEC.md`.
- Persistent logs, memory, and artifact schemas; see `docs/state-evidence/SPEC.md`.
- Replay, verifiers, and release gates; see `docs/benchmarks/SPEC.md`.

## Current Architecture

Maintained surfaces converge into the shared `AgentSession` path. Each surface still owns its platform protocol, auth boundary, file semantics, visible delivery behavior, and runtime identity derivation. CLI, Feishu, Weixin, Pet, and Dashboard Room entrypoints now create a `RuntimeIdentityContext` before the turn reaches `AgentSession`, so downstream session storage, task metadata, tool authorization, audit evidence, and future cost events can share tenant/workspace/user/agent/session dimensions. Feishu also has an explicit provider-free live canary path that intercepts an exact one-time challenge, sends a strict acknowledgement through the platform API, records transport evidence, and closes its WebSocket during shutdown.

```mermaid
flowchart LR
    subgraph Inputs["User entrypoints"]
        CLI["CLI commands"]
        Feishu["Feishu events"]
        Weixin["Weixin events"]
        Pet["Pet widget/server"]
        Dashboard["Dashboard UI/API"]
        Electron["Electron shell"]
    end

    subgraph Adapters["Surface adapters"]
        Commands["src/commands"]
        FeishuAdapter["src/feishu"]
        FeishuCanary["provider-free live canary"]
        WeixinAdapter["src/weixin"]
        PetChannel["src/pet"]
        DashboardServer["src/dashboard"]
    end

    subgraph Harness["Shared harness"]
        Identity["RuntimeIdentityContext"]
        Session["AgentSession"]
        Delivery["send_text / send_file callbacks"]
    end

    subgraph Outputs["Visible delivery"]
        Terminal["terminal reply"]
        IMReply["IM text/file"]
        PetSSE["Pet SSE events"]
        DashboardView["Dashboard visible history"]
        HandoffView["Issue role-handoff timeline"]
    end

    CLI --> Commands
    Feishu --> FeishuAdapter
    FeishuAdapter --> FeishuCanary
    FeishuCanary --> IMReply
    Weixin --> WeixinAdapter
    Pet --> PetChannel
    Dashboard --> DashboardServer
    Electron --> Dashboard
    Commands --> Session
    Commands --> Identity
    FeishuAdapter --> Session
    FeishuAdapter --> Identity
    WeixinAdapter --> Session
    WeixinAdapter --> Identity
    PetChannel --> Session
    PetChannel --> Identity
    DashboardServer --> Session
    DashboardServer --> Identity
    Identity --> Session
    Session --> Delivery
    Delivery --> Terminal
    Delivery --> IMReply
    Delivery --> PetSSE
    Delivery --> DashboardView
    DashboardServer --> HandoffView
```

## Target Architecture

Every maintained surface should implement the same surface contract: parse input, authenticate, derive runtime identity, normalize files, provide callbacks, and record visible delivery evidence. Agent loop, role/skill policy, tool execution, state, and evaluation remain downstream module responsibilities.

```mermaid
flowchart LR
    subgraph Surfaces["Surfaces"]
        CLI["CLI"]
        IM["Feishu / Weixin"]
        Pet["Pet"]
        Dashboard["Dashboard"]
        Electron["Electron"]
    end

    subgraph Contract["Surface contract"]
        Auth["auth and permission"]
        Identity["runtime identity"]
        Normalize["normalized user turn"]
        Callbacks["delivery callbacks"]
        Files["file boundary"]
        Status["readiness/status"]
        LiveCanary["opt-in live channel canary"]
        GatewayPreflight["gateway preflight + retry"]
        SocketReady["verified socket readiness"]
    end

    subgraph Downstream["Downstream modules"]
        Harness["Harness runtime"]
        Evidence["State and evidence"]
        Gates["Product E2E gates"]
    end

    CLI --> Auth
    IM --> Auth
    Pet --> Auth
    Dashboard --> Auth
    Electron --> Dashboard
    Auth --> Normalize
    Auth --> Identity
    Identity --> Normalize
    Normalize --> Harness
    Harness --> Callbacks
    Callbacks --> Evidence
    Files --> Evidence
    Status --> Gates
    IM --> LiveCanary
    LiveCanary --> GatewayPreflight
    GatewayPreflight --> SocketReady
    SocketReady --> Auth
    LiveCanary --> Callbacks
    LiveCanary --> Evidence
```

## Surface Contract

- Each maintained surface declares a stable `surface` value.
- Each maintained surface defines its session-key rule.
- Each maintained surface derives a `RuntimeIdentityContext` before calling `AgentSession`; missing deployment-level tenant/workspace values may fall back to local defaults, but explicit channel/user facts should be preserved when available.
- Channel surfaces provide text/file callbacks and fallback behavior.
- Network-exposed and service-control endpoints require explicit auth, command validation, and path validation before production readiness.
- Readiness endpoints must not expose secrets.
- Live channel canaries must be explicit opt-in, use an exact one-time challenge, bypass provider inference, and record only non-secret transport evidence.
- Network-backed canaries must distinguish gateway preflight, socket readiness, inbound delivery, and outbound acknowledgement instead of treating SDK process startup as transport readiness.
- Transient gateway failures may use bounded retry with backoff; authentication, application-mode, or subscription-mode failures must fail fast with an actionable diagnostic.
- A Feishu live canary passes only after an external `im.message.receive_v1` event is parsed and its acknowledgement is successfully sent through the Feishu message API.
