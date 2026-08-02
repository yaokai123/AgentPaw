# Surfaces PLAN

Status: Active
Last updated: 2026-06-18
Owner: Surface maintainers

This plan tracks execution status for user entrypoints. Architecture boundaries live in `SPEC.md`.

## Current Status

CLI, Feishu, Weixin, Pet, Dashboard, and Electron can enter the shared `AgentSession` runtime. CLI, Feishu, Weixin, Pet, and Dashboard Room now derive `RuntimeIdentityContext` at the surface boundary and pass it into `AgentSession`, which lets state, task, evidence, authorization, and future cost records share stable tenant/workspace/user/agent/session dimensions. Dashboard/Pet visible history, Room agent stream, Feishu/Weixin delivery, Dashboard API token protection, frontend token UX, and Dashboard/Pet readiness probes have landed. Feishu now has a provider-free live challenge/acknowledgement canary with gateway preflight, Feishu/Lark domain selection, verified socket readiness, unrelated-message isolation, strict acknowledgement, structured evidence, and deterministic shutdown. A real external round trip passed on 2026-06-11.

```mermaid
flowchart LR
    subgraph Done["Done"]
        CLI["CLI commands"]
        Feishu["Feishu adapter"]
        Weixin["Weixin adapter"]
        Pet["Pet channel"]
        Dashboard["Dashboard API/UI"]
        Electron["Electron shell"]
        SharedSession["shared AgentSession path"]
        RuntimeIdentity["surface runtime identity"]
        Readiness["Dashboard/Pet readiness"]
    end

    subgraph Partial["Partial"]
        Delivery["channel delivery contract"]
        VisibleHistory["Dashboard/Pet visible history"]
        Auth["Dashboard token boundary"]
    end

    subgraph Next["Next"]
        FileEvidence["file delivery evidence"]
        ContractTests["surface contract tests"]
        IMReadiness["credential-free IM readiness probes"]
        SurfaceCost["surface cost dimensions"]
    end

    CLI --> SharedSession
    CLI --> RuntimeIdentity
    Feishu --> SharedSession
    Feishu --> RuntimeIdentity
    Weixin --> SharedSession
    Weixin --> RuntimeIdentity
    Pet --> SharedSession
    Pet --> RuntimeIdentity
    Dashboard --> SharedSession
    Dashboard --> RuntimeIdentity
    RuntimeIdentity --> SharedSession
    Electron --> Dashboard
    SharedSession --> Delivery
    Delivery --> VisibleHistory
    Delivery --> FileEvidence
    Auth --> ContractTests
    Readiness --> IMReadiness
```

## Milestones

1. Surface inventory and module spec: completed.
2. Shared `AgentSession` entry path for maintained surfaces: completed.
3. Channel delivery fallback policy: completed.
4. Dashboard/Pet visible history: partial and implemented for current Dashboard/Pet chat paths.
5. Auth and permission boundary for local HTTP/control surfaces: partial through Dashboard token protection and service probes.
6. Dashboard frontend token persistence UX: completed.
7. File delivery evidence contract across IM/Pet/Dashboard: completed core baseline. `send_file` emits a structured DeliveryReceipt once a channel callback accepts or rejects the handoff; platform-specific delivery ids and recipient-open confirmation remain pending.
8. Surface contract gate in tests/benchmarks: partial through product E2E; deeper surface matrix remains.
9. Feishu real-channel canary: completed, including gateway preflight/retry, Feishu/Lark domain selection, verified socket readiness, exact challenge matching, unrelated-message isolation, provider-free strict acknowledgement, timeout handling, WebSocket shutdown, and a passing real external report.
10. Surface runtime identity propagation: completed baseline for CLI, Feishu, Weixin, Pet, and Dashboard Room. Surface adapters now derive tenant/workspace/user/agent/session identity before invoking `AgentSession`, and message sessions refresh identity for restored sessions.
11. Dashboard Issue-scoped cross-role delivery timeline: completed baseline; renders bounded Issue activity metadata and evidence references without raw tool output.

## Next Steps

- Extend readiness probes to Feishu/Weixin when their startup can run without real platform credentials.
- Add shared tests for `surface`, session key, callback delivery, and fallback behavior.
- Use surface runtime identity as the producer dimension for cost events and tenant-backed Dashboard audit views.
- Add platform-specific delivery ids and optional recipient-open confirmation to DeliveryReceipt without conflating either with callback acceptance.
- Keep Dashboard-specific UI and Room details outside this cross-surface plan.

## Owners

- CLI: `src/commands/**`
- Feishu: `src/feishu/**`
- Weixin: `src/weixin/**`
- Pet: `src/pet/**`
- Dashboard: `src/dashboard/**`, `dashboard/**`
- Electron: `electron/**`

## Acceptance Criteria

- Every maintained surface has an explicit `surface` value and session-key rule.
- Every maintained session-producing surface derives `RuntimeIdentityContext` before calling `AgentSession`, preserving explicit channel/user/agent facts when available.
- Channel surfaces expose user-visible output through callbacks and log fallback final replies.
- Surface tests cover CLI, at least one IM adapter path, Pet/Dashboard delivery, and file evidence.
- Network-exposed or service-control endpoints have explicit auth and command/path validation.
- Dashboard/Pet expose non-secret readiness endpoints and can be probed through `npm.cmd run ops:health -- --services`.
- Feishu live canary starts only with explicit opt-in and configured credentials, ignores unrelated messages, performs no provider call, and passes only after a real inbound event plus successful outbound acknowledgement.

## Verification Log

- 2026-05-30: Added `surfaces/SPEC.md` and `surfaces/PLAN.md` as one of the five top-level module specs.
- 2026-05-30: Weixin passes explicit `surface: weixin`, preserves session context through per-turn durable save, and avoids legacy AutoDev ingest during Weixin startup.
- 2026-06-02: Added Dashboard API auth baseline for non-loopback exposure and token-protected API access when `XIAOBA_DASHBOARD_AUTH_TOKEN` is set.
- 2026-06-02: Fixed shared message-surface final delivery so Weixin sessions use channel reply delivery like Feishu/Pet.
- 2026-06-02: Added Dashboard frontend token UX for protected APIs and EventSource streams.
- 2026-06-03: Added Dashboard/Pet service readiness endpoints and optional service probes.
- 2026-06-05: Rewrote this module docs pair to remove historical mojibake while preserving status, milestones, and verification history.
- 2026-06-11: Added the opt-in provider-free Feishu live canary, exact challenge interception, strict acknowledgement, WebSocket close on destroy, configuration samples, health/docs gates, and transport evidence reports. Verification: full tests passed 264/264, build passed, docs gate passed 126 checks, ops health passed 103 checks, and quick release gate passed with report `data/release-gates/2026-06-11T03-37-18-726Z.json`. Required live mode produced blocked report `data/canary/channels/feishu-2026-06-11T03-30-24-885Z-7176784b/report.json` because `FEISHU_APP_ID` and `FEISHU_APP_SECRET` are not configured.
- 2026-06-11: A credentialed required run reached Feishu but failed before message delivery: gateway code `1000040351` (`system busy`) was followed by SDK `1.59.0` reading missing `ClientConfig.PingInterval`. Report: `data/canary/channels/feishu-2026-06-11T06-03-54-719Z-a2905ac2/report.json`. This evidence invalidated the previous assumption that `WSClient.start()` implied readiness.
- 2026-06-11: Completed the real Feishu channel round trip. Gateway preflight returned `code=0`, the WebSocket reached `OPEN`, a real private-message `im.message.receive_v1` event matched the exact challenge, the bot sent the strict acknowledgement, and shutdown closed the socket. Passing report: `data/canary/channels/feishu-2026-06-11T07-44-08-021Z-97c1f8b8/report.json`. The run also exposed and then fixed canary isolation so unrelated messages no longer enter `AgentSession`.
- 2026-06-18: Added surface runtime identity propagation for CLI, Feishu, Weixin, Pet, and Dashboard Room entrypoints. Verification: `npm.cmd run build` passed, and targeted runtime identity plus AgentSession log tests passed 8/8 with local state backends.
- 2026-07-19: Added the Issue Tracker cross-role delivery form and timeline backed by `role_handoff` activity events. The live-server API regression test and TypeScript build passed; Development Issue `issue-20260719141726-99ded5ee` is awaiting human acceptance.
- 2026-07-25: Added core `send_file` DeliveryReceipt evidence: session JSONL now records a redacted receipt with a stable attempt id, accepted/failed state, surface, timestamp, and available file hash/size. Verification: targeted executor/contract tests, build, and docs gate pending this update.

## Risks / Open Questions

- IM file delivery semantics differ by platform; the shared evidence model must allow platform-specific delivery ids.
- Surface readiness probes must avoid requiring real platform credentials in local gates.
- Feishu SDK `1.59.0` starts its reconnect loop asynchronously and can emit a secondary `PingInterval` error for an incomplete gateway response; the canary must independently verify readiness and preserve the primary gateway failure.

## Status Maintenance Rules

- Any new entrypoint must update this plan and `SPEC.md`.
- Surface behavior must not bypass harness-level transcript, tool, or evidence contracts.
