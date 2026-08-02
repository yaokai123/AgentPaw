<div align="center">
  <img src="assets/agentpaw-hero.png" alt="AgentPaw — bring AI agents into the place where real work happens" width="100%">

  # AgentPaw

  **Bring AI agents into the place where real work happens.**

  A local-first, message-native, evidence-driven multi-agent runtime.

  [![CI](https://github.com/yaokai123/AgentPaw/actions/workflows/ci.yml/badge.svg)](https://github.com/yaokai123/AgentPaw/actions/workflows/ci.yml)
  [![License](https://img.shields.io/badge/license-Apache%202.0-7c8cff.svg)](LICENSE)
  [![Node](https://img.shields.io/badge/Node.js-%E2%89%A518-69e5b1.svg)](package.json)
  [![TypeScript](https://img.shields.io/badge/TypeScript-5.x-66e3ff.svg)](https://www.typescriptlang.org/)
  [![Local First](https://img.shields.io/badge/local--first-yes-c777ff.svg)](#why-agentpaw)

  [简体中文](README.md) · [Quickstart](#quickstart) · [Architecture](#architecture) · [Roles](#meet-your-ai-colleagues) · [Design docs](docs/SPEC.md)
</div>

---

## Agents that finish real work

AgentPaw is more than a terminal chat wrapper. It connects models, roles, skills, tools, long-running tasks, state, cost controls, and evaluation in one observable and governable runtime.

Work can begin in the **CLI, Feishu, Weixin, Dashboard, or a desktop companion**. Specialist roles carry it forward, while every tool call, artifact, delivery receipt, and verification result becomes queryable evidence.

> **Start with a message. Finish with work that can be traced, reviewed, and improved.**

<table>
  <tr>
    <td width="25%" valign="top"><strong>💬 Message-native</strong><br><sub>Start where work happens and share one runtime across surfaces.</sub></td>
    <td width="25%" valign="top"><strong>🐾 Role-based</strong><br><sub>Engineering, review, inspection, and research have clear boundaries.</sub></td>
    <td width="25%" valign="top"><strong>🧾 Evidence-first</strong><br><sub>Artifacts, receipts, logs, and scores are part of the result.</sub></td>
    <td width="25%" valign="top"><strong>🛡️ Governed</strong><br><sub>Identity, policy, budgets, sandboxing, and audit span execution.</sub></td>
  </tr>
</table>

## Architecture

<div align="center">
  <img src="assets/agentpaw-platform-architecture.svg" alt="AgentPaw platform architecture: surfaces, runtime, specialist roles, and the evidence feedback loop" width="100%">
</div>

[`docs/SPEC.md`](docs/SPEC.md) is the architecture source of truth. Milestones, risks, and verification evidence live in [`docs/PLAN.md`](docs/PLAN.md).

## How work moves through AgentPaw

| 01 · Enter | 02 · Orchestrate | 03 · Execute | 04 · Prove | 05 · Improve |
| --- | --- | --- | --- | --- |
| A real request arrives from CLI, IM, or UI | `AgentSession` selects roles, skills, and a model | Tools and subagents work inside policy boundaries | State, artifacts, receipts, and audit trails are persisted | Replay, verifier, and scorecard feedback improve the system |

One runtime owns the entire path, so changing surfaces does not mean changing agents, and changing roles does not discard governance or evidence.

## Meet your AI colleagues

| Role | Responsibility | Typical work | Definition of done |
| --- | --- | --- | --- |
| **⌁ EngineerCat** | Design and implementation | Plan, edit, debug, and deliver | Changes and verification evidence agree |
| **◇ ReviewerCat** | Replay and acceptance | Inspect, score, close, or reopen | Conclusions are reproducible from evidence |
| **◎ InspectorCat** | Runtime inspection | Discover and route issues from logs | Every issue has boundaries and ownership |
| **✦ ResearcherCat** | Long-running research | Maintain experiments, sources, and reports | Work is resumable and conclusions are citable |

Each role can own its Prompt, `SKILL.md`, tools, and permission policy while sharing AgentPaw's session, state, and evidence infrastructure.

## Why AgentPaw?

| Capability | AgentPaw's approach |
| --- | --- |
| **Many surfaces, one runtime** | CLI, Feishu, Weixin, Dashboard, Pet, and Electron converge on one `AgentSession` |
| **Local-first, ready to scale** | Files by default; optional Redis / MySQL boundaries for durable multi-instance work |
| **Composable capabilities** | Files, search, editing, shell, delivery, subagents, and reusable Skills share one tool layer |
| **Governance by design** | Tenant / Workspace / User identity, RBAC / ABAC, budgets, redaction, and audit |
| **Provable results** | `trace → episode → case → replay → verifier → scorecard` creates the quality loop |
| **Provider flexibility** | OpenAI-compatible and Anthropic providers behind stable runtime interfaces |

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

Choose a surface:

```bash
npm run dev -- chat -i
npm run dev -- chat -r engineer-cat -i
npm run dev -- dashboard
npm run electron:dev
```

<details>
<summary><strong>Windows PowerShell setup</strong></summary>

```powershell
git clone https://github.com/yaokai123/AgentPaw.git
Set-Location AgentPaw
npm.cmd ci
Copy-Item .env.example .env
npm.cmd run dev -- chat -i
```

</details>

AgentPaw keeps the existing `XIAOBA_*` environment variables and `xiaoba` CLI alias as stable compatibility interfaces.

## Quality gates

```bash
npm run build
npm run test:fast
npm run docs:gate
npm run release:gate -- --quick
```

The repository follows spec / plan driven engineering. Architecture, execution plans, and verification status evolve together; a milestone is complete only when code, docs, and evidence agree.

## Project map

| Path | What lives there |
| --- | --- |
| [`src/`](src/) | CLI, runtime, providers, tools, state, and governance |
| [`roles/`](roles/) | AI colleague definitions, workflows, and responsibility boundaries |
| [`skills/`](skills/) | Reusable capabilities and Skill Factory assets |
| [`benchmarks/`](benchmarks/) | Replay, verifiers, scorecards, and benchmarks |
| [`dashboard/`](dashboard/) | Web control plane and governance surfaces |
| [`docs/`](docs/) | Architecture truth, plans, operations, and verification records |

## Security

- `.env` is ignored by Git; never commit real keys, cookies, tokens, or private endpoints.
- Set `XIAOBA_DASHBOARD_AUTH_TOKEN` before exposing Dashboard beyond localhost.
- Remote Skill registries, GitHub installs, and dependency installs are disabled by default.
- Files, tools, audits, and evidence follow runtime identity and tenant-isolation boundaries.

## Brand compatibility

**AgentPaw** is the public project name. Existing `XiaoBa` symbols, the `xiaoba` command, and `XIAOBA_*` configuration keys remain compatibility contracts and will not disappear through an unversioned bulk rename.

## License

[Apache License 2.0](LICENSE)

---

<div align="center">
  <strong>AgentPaw · Build agents that can work, remember, and prove.</strong><br>
  <sub>One runtime. Specialist colleagues. Evidence you can trust.</sub>
</div>
