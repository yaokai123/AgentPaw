<div align="center">
  <img src="assets/agentpaw-hero.png" alt="AgentPaw — local-first AI agent runtime" width="100%">

  # AgentPaw

  **Bring AI agents into the place where real work happens.**

  A local-first, message-native, evidence-driven multi-agent runtime.

  [![CI](https://github.com/yaokai123/AgentPaw/actions/workflows/ci.yml/badge.svg)](https://github.com/yaokai123/AgentPaw/actions/workflows/ci.yml)
  [![License](https://img.shields.io/badge/license-Apache%202.0-5b8cff.svg)](LICENSE)
  [![Node](https://img.shields.io/badge/Node.js-%E2%89%A518-36b37e.svg)](package.json)
  [![TypeScript](https://img.shields.io/badge/TypeScript-5.x-3178c6.svg)](https://www.typescriptlang.org/)

  [简体中文](README.md) · [Quickstart](#quickstart) · [Architecture](#architecture) · [Roles](#built-in-roles) · [Docs](docs/SPEC.md)
</div>

---

## What is AgentPaw?

AgentPaw turns models, roles, skills, tools, long-running tasks, state, cost controls, and evaluation into one observable and governable agent runtime.

It is more than a terminal chat wrapper. Work can start in the CLI, Feishu, Weixin, Dashboard, or a desktop companion. Specialist Cat roles carry it forward, structured evidence records what happened, and replay/verifier/scorecard loops make results reviewable and reproducible.

> Start with a message. Finish with work that can be traced, reviewed, and improved.

## Why AgentPaw?

| Capability | How AgentPaw handles it |
| --- | --- |
| Multiple surfaces | CLI, IM, Dashboard, Pet, and Electron converge on one `AgentSession` runtime |
| Specialist roles | EngineerCat builds, ReviewerCat verifies, InspectorCat routes issues, ResearcherCat owns research state |
| Skills and tools | Files, shell, editing, delivery, subagents, and reusable `SKILL.md` workflows |
| State and memory | Local files by default, with optional Redis/MySQL backends for durable multi-instance work |
| Governance | tenant/workspace/user identity, RBAC/ABAC, audit trails, budgets, and redaction |
| Evaluation | trace → episode → case → replay → verifier → scorecard |
| Delivery evidence | artifact manifests, delivery receipts, release gates, and queryable task evidence |

## Architecture

```mermaid
flowchart LR
    subgraph Surfaces["Surfaces"]
        CLI["CLI"]
        IM["Feishu / Weixin"]
        UI["Dashboard / Pet / Electron"]
    end

    subgraph Runtime["AgentPaw Runtime"]
        Session["AgentSession"]
        Roles["Roles + Skills"]
        Tools["Tools + Subagents"]
        Policy["Identity + Policy + Budget"]
    end

    subgraph Evidence["State and Evidence"]
        State["File / Redis / MySQL"]
        Ledger["Logs + Evidence + Receipts"]
        Eval["Replay + Verifier + Scorecard"]
    end

    CLI --> Session
    IM --> Session
    UI --> Session
    Session --> Roles --> Tools
    Session --> Policy
    Tools --> State
    Tools --> Ledger
    Ledger --> Eval
    Eval -.feedback.-> Roles
```

The architecture source of truth is [`docs/SPEC.md`](docs/SPEC.md). Current milestones and verification evidence live in [`docs/PLAN.md`](docs/PLAN.md).

## Built-in roles

| Role | Responsibility | Typical work |
| --- | --- | --- |
| **EngineerCat** | Implementation | Plan, edit, validate, and deliver changes |
| **ReviewerCat** | Replay and acceptance | Inspect evidence, score results, close or reopen work |
| **InspectorCat** | Runtime inspection | Discover issues from logs and route them |
| **ResearcherCat** | Long-running research | Maintain experiments, sources, evidence, and deliverables |

## Quickstart

Requirements: Node.js 18+, npm, and an OpenAI-compatible or Anthropic model endpoint.

```bash
git clone https://github.com/yaokai123/AgentPaw.git
cd AgentPaw
npm ci
cp .env.example .env
```

Configure a model in `.env`:

```env
XIAOBA_LLM_PROVIDER=openai
XIAOBA_LLM_API_BASE=https://api.openai.com/v1
XIAOBA_LLM_API_KEY=your_api_key
XIAOBA_LLM_MODEL=your_model
```

Run it:

```bash
npm run dev -- chat -i
npm run dev -- chat -r engineer-cat -i
npm run dev -- dashboard
npm run electron:dev
```

AgentPaw keeps the existing `XIAOBA_*` environment variables and the `xiaoba` CLI alias as stable compatibility interfaces.

## Quality gates

```bash
npm run build
npm run test:fast
npm run docs:gate
npm run release:gate -- --quick
```

Architecture, execution plans, and verification status are maintained together. Durable modules carry their own `SPEC.md` and `PLAN.md`; a milestone is complete only when code, docs, and verification evidence agree.

## Security

- `.env` is ignored by Git; never commit real keys, cookies, tokens, or internal endpoints.
- Configure `XIAOBA_DASHBOARD_AUTH_TOKEN` before exposing Dashboard beyond localhost.
- Remote Skill registries, GitHub installs, and dependency installs are disabled by default.
- Files, tools, audits, and evidence follow the runtime identity and tenant-isolation boundaries.

## Brand compatibility

**AgentPaw** is the new public project name. Existing `XiaoBa` code symbols, the `xiaoba` command, and `XIAOBA_*` configuration keys remain compatibility contracts and will not be removed through an unversioned bulk rename.

## License

[Apache License 2.0](LICENSE)

---

<div align="center">
  <strong>AgentPaw · Build agents that can work, remember, and prove.</strong>
</div>
