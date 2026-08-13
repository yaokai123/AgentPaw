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

  [简体中文](README.md) · [Project tour](#a-concrete-project-tour) · [Verified progress](#verified-progress) · [Quickstart](#quickstart) · [Architecture](#architecture) · [Design docs](docs/SPEC.md)
</div>

---

## Agents that finish real work

AgentPaw is more than a terminal chat wrapper, and it does not treat a coding agent as the whole product. It connects models, roles, skills, tools, long-running tasks, state, cost controls, and evaluation in one recoverable, observable, governable, and reproducible execution platform.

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

## Verified progress

AgentPaw does not substitute a feature list for engineering evidence. The results below come from fixed scripts, immutable dataset snapshots, or persisted historical sessions. Scope and reproduction evidence live in the corresponding `PLAN.md` files and scorecards.

| Validation track | Latest result | What it demonstrates |
| --- | --- | --- |
| [**Execution and recovery**](docs/state-evidence/PLAN.md) | A Provider Stub driving the real `AgentSession` path completed **600/600** sessions at concurrency 1/4/8/16 with zero errors and zero duplicate tool executions | Session, Runner, ToolManager, logging, and evidence storage operate as one end-to-end path |
| [**Four-layer evidence**](benchmarks/resume-metrics/PLAN.md) | Across 63 historical sessions and 307 tool calls, provider-visible result content fell from 5,152,589 to 207,014 characters (**95.98%**); 306/307 retained artifacts remain traceable | Full results can stay outside model context while Raw Evidence, Ledger, and Canvas references remain available |
| [**Long-term memory**](benchmarks/personamem/PLAN.md) | The PersonaMem 32k **589 × 2** full A/B passed all 1,178 evidence hashes; candidate token use fell **69.65%** and P50 latency fell **26.1%** | L0–L3 memory, prefix checkpoints, the BGE-M3 cache, and context assembly can be audited and compared case by case |
| [**Long-context evaluation**](benchmarks/aa-lcr/PLAN.md) | The fixed 100-case custom AA-LCR run completed **100/100** with separate solver/judge token ledgers and all 100 evidence hashes passing | Long runs can resume while preserving dataset identity, per-case evidence, and judge boundaries |

> These results validate runtime behavior, evidence efficiency, and the evaluation path. Local Stub load is not presented as production throughput, and a custom judge result is not presented as an official leaderboard score.

## A concrete project tour

AgentPaw's core is not a particular model—it is the **Agent Harness** around the model. The model proposes the next action; the Harness makes that action safe, protocol-correct, observable, and resumable. It maintains valid provider transcripts, closes tool calls with matching results, compresses long contexts, restores sessions, persists artifacts, and turns failures into runtime facts.

Unlike a coding agent focused on a single code change, AgentPaw treats coding, review, inspection, and research as governed workloads. Think of it as an execution and evaluation platform for agents doing real work: surfaces connect people and messages, the runtime coordinates specialist colleagues and execution loops, and the lower layers own tools, state, evidence, and quality gates.

### Core building blocks

| Subsystem | What it owns | Concrete implementation |
| --- | --- | --- |
| **Surfaces** | Receive messages, files, and actions; deliver visible results | CLI, Feishu, Weixin, Dashboard, Pet, Electron |
| **Harness Runtime** | Agent loop, session lifecycle, provider protocol, and context | `ExecutionRun`, `AgentSession`, `ConversationRunner` |
| **Roles & Skills** | Compose responsibilities, prompts, Skills, and tool permissions | `roles/`, `skills/`, role-scoped tool policy |
| **Tools & Subagents** | Read, search, edit, execute, deliver, and delegate | File / Grep / Edit / Shell / Delivery / Subagent |
| **State & Evidence** | Sessions, long tasks, raw evidence, ledgers, canvases, and artifacts | Local JSONL / File with optional Redis / MySQL |
| **Governance** | Identity, authorization, budgets, redaction, sandboxing, and audit | Tenant / Workspace / User, RBAC / ABAC, Cost Center |
| **Evaluation** | Turn real traces into replayable cases and deterministic decisions | Replay, Verifier, Scorecard, Baseline, Release Gate |

### Design principles

- **Model is not the runtime. Harness is the runtime.** Models can change while execution and evidence contracts remain stable.
- **Local-first, not local-only.** Files work out of the box; production deployments can opt into Redis, MySQL, and structured log sinks.
- **Recovery is not rerunning.** `ExecutionRun`, checkpoints, and idempotency rules prevent completed steps from executing again after resume.
- **Layered state.** Durable Session, Working Trace, and Provider Transcript use different contracts and link through session, run, turn, and tool-call identity.
- **Structured tool results.** Status, error code, duration, artifact manifests, and delivery receipts share one evidence boundary.
- **Quality comes from replay.** “The model says it is done” is not acceptance; verifiers and scorecards decide.

## What can you build with it?

<table>
  <tr>
    <td width="50%" valign="top"><strong>🛠️ Software engineering collaboration</strong><br><sub>Accept requests from chat, let EngineerCat plan and modify code, and have ReviewerCat independently accept the result from tests and artifacts.</sub></td>
    <td width="50%" valign="top"><strong>🔎 Runtime inspection and issue closure</strong><br><sub>Discover problems from logs and runtime evidence, classify them with InspectorCat, OpsCat, or SecurityCat, then route implementation and review.</sub></td>
  </tr>
  <tr>
    <td width="50%" valign="top"><strong>🔬 Long-running research</strong><br><sub>Let ResearcherCat maintain sources, experiments, builds, and deliverables across resumable tasks with citable evidence.</sub></td>
    <td width="50%" valign="top"><strong>🏢 A governed team agent platform</strong><br><sub>Place many surfaces, roles, and Skills behind one identity, permission, cost, and audit system, with governance visible in Dashboard.</sub></td>
  </tr>
</table>

### Current capability matrix

| Area | Implemented capabilities | How to use it |
| --- | --- | --- |
| **Model access** | OpenAI-compatible and Anthropic providers, decoupled from the runtime | Configure Provider, API Base, Key, and Model in `.env` |
| **Session runtime** | Interactive and one-shot work, role selection, interrupt, restore, context compression | `npm run dev -- chat ...` |
| **Messaging** | Feishu, Weixin, and visible delivery receipts | Use the channel commands and environment configuration |
| **Control surfaces** | Dashboard, Room, desktop Pet, and Electron shell | `dashboard`, `pet`, `electron:dev` |
| **Durable state** | Local sessions/tasks/evidence; optional Redis sessions and MySQL memory/evidence/audit | `state:*` and `state-backends:*` operations |
| **Layered memory** | Identity-scoped L0 conversations, L1 facts, L2 scenes, and L3 persona with BM25 / BGE-M3 / RRF hybrid recall | Explicit memory tools and optional automatic recall guarded by release gates |
| **Externalized evidence** | Raw Evidence, Tool Ledger, Task Canvas, and Metadata with on-demand drill-down | `inspect_evidence` and `data/evidence/**` |
| **Security** | Tool authorization, cross-tenant read guards, secret redaction, optional Docker shell sandbox | Policy files, Dashboard Governance, environment flags |
| **Skill Factory** | Registry, Eval, Publish, Rollback, Metrics, Improvement Draft | `skill:list`, `skill:eval`, `skill:release` |
| **Evaluation** | Product replay, AgentSession replay, PersonaMem, AA-LCR, independent judging, and release gates | `replay:*`, `personamem:*`, `aa-lcr:*`, `release:gate` |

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

Four additional operational and governance roles are included: **BenchCat** maintains evaluation and baselines, **MemoryCat** governs long-term memory, **OpsCat** diagnoses environments, CI, and services, and **SecurityCat** reviews permissions, credentials, and dangerous tool calls.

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
