<div align="center">
  <img src="assets/agentpaw-hero.png" alt="AgentPaw — 把 AI Agent 带到真实工作发生的地方" width="100%">

  # AgentPaw

  **把 AI Agent 带到真实工作发生的地方。**

  一个本地优先、消息原生、证据驱动的多智能体运行时。

  [![CI](https://github.com/yaokai123/AgentPaw/actions/workflows/ci.yml/badge.svg)](https://github.com/yaokai123/AgentPaw/actions/workflows/ci.yml)
  [![License](https://img.shields.io/badge/license-Apache%202.0-7c8cff.svg)](LICENSE)
  [![Node](https://img.shields.io/badge/Node.js-%E2%89%A518-69e5b1.svg)](package.json)
  [![TypeScript](https://img.shields.io/badge/TypeScript-5.x-66e3ff.svg)](https://www.typescriptlang.org/)
  [![Local First](https://img.shields.io/badge/local--first-yes-c777ff.svg)](#为什么是-agentpaw)

  [English](README.en.md) · [项目介绍](#项目具体介绍) · [验证数据](#可验证进展) · [快速开始](#五分钟开始) · [系统架构](#系统架构) · [设计文档](docs/SPEC.md)
</div>

---

## 让 Agent 真正完成工作

AgentPaw 不是又一个终端聊天壳，也不把 Coding Agent 当作产品的全部。它把模型、角色、技能、工具、长期任务、状态、成本控制与评测连接成一套可恢复、可观察、可治理、可复现的 Agent 执行平台。

任务可以从 **CLI、飞书、微信、Dashboard 或桌面伙伴**发起；专业角色接力执行；每一次工具调用、交付物与验证结果都会沉淀成可查询的证据。

> **从一句消息开始，以可追踪、可审查、可持续改进的成果结束。**

<table>
  <tr>
    <td width="25%" valign="top"><strong>💬 消息即入口</strong><br><sub>在工作发生的地方发起任务，多端共享同一运行时。</sub></td>
    <td width="25%" valign="top"><strong>🐾 角色化协作</strong><br><sub>工程、审查、巡检、研究，各自拥有清晰职责边界。</sub></td>
    <td width="25%" valign="top"><strong>🧾 证据优先</strong><br><sub>产物、回执、日志和评分不是附属品，而是执行结果。</sub></td>
    <td width="25%" valign="top"><strong>🛡️ 治理内建</strong><br><sub>身份、权限、预算、沙箱和审计贯穿工具执行链。</sub></td>
  </tr>
</table>

## 可验证进展

AgentPaw 不以功能清单代替工程证据。下面的数据都来自固定脚本、不可变数据快照或持久化历史 Session；适用边界与复现记录保存在对应的 `PLAN.md` 和 Scorecard 中。

| 验证方向 | 最新结果 | 证明什么 |
| --- | --- | --- |
| [**执行与恢复**](docs/state-evidence/PLAN.md) | Provider Stub 驱动的真实 `AgentSession` 链路在并发 1/4/8/16 下完成 **600/600** 个 Session，错误与重复工具执行均为 0 | Session、Runner、ToolManager、日志与证据存储可以作为一条完整执行链工作 |
| [**四层证据**](benchmarks/resume-metrics/PLAN.md) | 63 份历史 Session、307 次工具调用中，Provider 可见结果由 5,152,589 字符降至 207,014 字符，减少 **95.98%**；306/307 个现存 Artifact 可追溯 | 完整结果可以移出上下文，同时保留 Raw Evidence、Ledger 与 Canvas 引用 |
| [**长程记忆**](benchmarks/personamem/PLAN.md) | PersonaMem 32k 完成 **589 × 2** 全量 A/B，1,178 个证据哈希全部通过；候选方案 Token 使用减少 **69.65%**、P50 延迟降低 **26.1%** | L0–L3 记忆、前缀 Checkpoint、BGE-M3 缓存和上下文组装能够被逐题审计与比较 |
| [**长上下文评测**](benchmarks/aa-lcr/PLAN.md) | AA-LCR 固定 100 题自定义评测完成 **100/100**，推理与裁判 Token 独立分账，100 个证据哈希全部通过 | 长任务可以断点续跑，并保持数据指纹、逐题证据和裁判边界 |

> 这些结果分别验证运行时、证据效率和评测链路，不把本地 Stub 压测包装成线上吞吐，也不把自定义裁判结果包装成官方排行榜成绩。

## 项目具体介绍

AgentPaw 的核心不是某一个模型，而是模型外面的 **Agent Harness**。模型负责提出下一步行动，Harness 负责保证这一步能够被安全执行、正确记录，并在中断后继续：它维护合法的 Provider 对话、匹配工具调用与结果、压缩长上下文、恢复会话、保存产物，并把失败转化为可观察的运行时事实。

与专注单次代码修改的 Coding Agent 不同，AgentPaw 把编码、评审、巡检和研究都视为受治理的工作负载。你可以把它理解为一套面向真实工作的 Agent 执行与评测平台：上层连接人和消息入口，中间组织 AI 角色与执行循环，下层管理工具、状态、证据和质量门禁。

### 核心组成

| 子系统 | 负责什么 | 具体实现 |
| --- | --- | --- |
| **Surfaces · 任务入口** | 接收用户消息、文件和操作请求，并交付结果 | CLI、飞书、微信、Dashboard、Pet、Electron |
| **Harness Runtime · 执行核心** | 管理 Agent 循环、会话生命周期、Provider 协议与上下文 | `ExecutionRun`、`AgentSession`、`ConversationRunner` |
| **Roles & Skills · 能力编排** | 用职责、Prompt、Skill 与工具权限组成专业 AI 同事 | `roles/`、`skills/`、角色级工具策略 |
| **Tools & Subagents · 行动层** | 读取、搜索、编辑、执行命令、发送文件并委派子任务 | File / Grep / Edit / Shell / Delivery / Subagent |
| **State & Evidence · 状态证据** | 保存会话、长期任务、原始工具证据、账本、画布与交付物 | 本地 JSONL / File，按需接入 Redis / MySQL |
| **Governance · 治理控制** | 在工具执行前落实身份、授权、预算、脱敏、沙箱与审计 | Tenant / Workspace / User、RBAC / ABAC、Cost Center |
| **Evaluation · 质量闭环** | 把真实轨迹变成可回放用例，用确定性验证器判断结果 | Replay、Verifier、Scorecard、Baseline、Release Gate |

### 关键设计原则

- **Model is not the runtime. Harness is the runtime.** 模型可以更换，执行边界和证据契约保持稳定。
- **本地优先，但不止于单机。** 开箱使用本地文件，生产部署可启用 Redis、MySQL 和结构化日志出口。
- **恢复不等于重跑。** `ExecutionRun`、Checkpoint 与幂等规则保证已完成步骤在恢复后不会被重复执行。
- **状态分层。** Durable Session、Working Trace 与 Provider Transcript 使用不同契约，并通过 Session、Run、Turn 与 Tool Call 标识关联。
- **工具结果结构化。** 成功、失败、错误码、耗时、产物清单和交付回执进入统一证据链。
- **质量来自回放。** 不把“模型说完成了”当作完成；Verifier 和 Scorecard 才是验收依据。

## 适合用来做什么

<table>
  <tr>
    <td width="50%" valign="top"><strong>🛠️ 软件工程协作</strong><br><sub>从聊天接收需求，由 EngineerCat 规划和修改代码，ReviewerCat 根据测试与产物独立验收；适合修复、重构、自动化和长时间工程任务。</sub></td>
    <td width="50%" valign="top"><strong>🔎 运行巡检与问题闭环</strong><br><sub>从日志和运行证据发现问题，交给 InspectorCat、OpsCat 或 SecurityCat 分类，再路由实现和复核。</sub></td>
  </tr>
  <tr>
    <td width="50%" valign="top"><strong>🔬 长周期研究</strong><br><sub>让 ResearcherCat 持续维护资料、实验、编译结果和交付物；任务可以恢复，结论能够追溯到来源与证据。</sub></td>
    <td width="50%" valign="top"><strong>🏢 团队 Agent 平台</strong><br><sub>将多个入口、角色和 Skill 放进统一身份、权限、成本与审计体系，并通过 Dashboard 查看治理与质量状态。</sub></td>
  </tr>
</table>

### 当前能力一览

| 领域 | 已实现能力 | 使用方式 |
| --- | --- | --- |
| **模型接入** | OpenAI-compatible、Anthropic Provider；模型与运行时解耦 | 在 `.env` 配置 Provider、API Base、Key 和 Model |
| **会话运行** | 交互式与单次执行、角色选择、中断、恢复、上下文压缩 | `npm run dev -- chat ...` |
| **消息渠道** | 飞书、微信以及可见交付回执 | 使用对应渠道命令和环境配置 |
| **控制界面** | Dashboard、Room、桌面 Pet、Electron 包装 | `dashboard`、`pet`、`electron:dev` |
| **持久状态** | 本地会话/任务/证据；可选 Redis 会话与 MySQL 记忆、证据、审计 | `state:*` 与 `state-backends:*` 运维命令 |
| **分层记忆** | 身份隔离的 L0 会话、L1 事实、L2 场景、L3 Persona；BM25 / BGE-M3 / RRF 混合召回 | 显式记忆工具与受发布门控制的可选自动召回 |
| **证据外置** | Raw Evidence、Tool Ledger、Task Canvas、Metadata；按引用下钻完整工具结果 | `inspect_evidence` 与 `data/evidence/**` |
| **安全治理** | 工具授权、跨租户读取保护、凭证脱敏、可选 Docker Shell 沙箱 | 策略文件、Dashboard Governance、环境开关 |
| **Skill Factory** | Registry、Eval、Publish、Rollback、Metrics、Improvement Draft | `skill:list`、`skill:eval`、`skill:release` |
| **工程评测** | 产品 Replay、AgentSession Replay、PersonaMem、AA-LCR、独立裁判与发布门 | `replay:*`、`personamem:*`、`aa-lcr:*`、`release:gate` |

## 系统架构

<div align="center">
  <img src="assets/agentpaw-platform-architecture.svg" alt="AgentPaw 平台架构：多入口、统一运行时、专业角色与证据评测闭环" width="100%">
</div>

架构源代码级事实以 [`docs/SPEC.md`](docs/SPEC.md) 为准；里程碑、风险与验证证据记录在 [`docs/PLAN.md`](docs/PLAN.md)。

## 一条任务如何完成

| 01 · 接入 | 02 · 编排 | 03 · 执行 | 04 · 留证 | 05 · 改进 |
| --- | --- | --- | --- | --- |
| 从 CLI、IM 或界面收到真实需求 | `AgentSession` 选择角色、技能与模型 | 工具和子 Agent 在权限边界内工作 | 保存状态、产物、回执与审计轨迹 | Replay、Verifier、Scorecard 形成反馈 |

这条链路由同一个运行时管理，因此换入口不等于换一套 Agent，切换角色也不会丢掉治理与证据边界。

## 你的 AI 同事

| 角色 | 核心职责 | 典型任务 | 完成标准 |
| --- | --- | --- | --- |
| **⌁ EngineerCat** | 设计与实现 | 编码、修改、调试、交付 | 变更与验证证据齐备 |
| **◇ ReviewerCat** | 回放与验收 | 审查、评分、关闭或重开 | 结论可由证据复现 |
| **◎ InspectorCat** | 运行时巡检 | 从日志发现问题并路由 | 问题有边界、有负责人 |
| **✦ ResearcherCat** | 长周期研究 | 实验、资料、证据与报告 | 过程可续跑，结论可引用 |

每个角色都可以拥有独立的 Prompt、`SKILL.md`、工具与权限策略，同时共享 AgentPaw 的会话、状态和证据基础设施。

平台还内置四个面向运行与治理的角色：**BenchCat** 维护评测与基线，**MemoryCat** 管理长期记忆边界，**OpsCat** 负责环境、CI 与服务诊断，**SecurityCat** 审查权限、凭证和危险工具调用。

## 为什么是 AgentPaw？

| 能力 | AgentPaw 的做法 |
| --- | --- |
| **多入口，一套运行时** | CLI、飞书、微信、Dashboard、Pet 与 Electron 汇入统一 `AgentSession` |
| **本地优先，可平滑扩展** | 默认使用本地文件；需要多实例时可切换 Redis / MySQL 持久化边界 |
| **能力可组合** | 文件、搜索、编辑、Shell、交付、子 Agent 与可复用 Skill 统一编排 |
| **企业治理不是补丁** | Tenant / Workspace / User 身份、RBAC / ABAC、预算、脱敏与审计内建 |
| **结果可以证明** | `trace → episode → case → replay → verifier → scorecard` 形成质量闭环 |
| **兼容 OpenAI 风格生态** | 支持 OpenAI-compatible 与 Anthropic Provider，保留稳定兼容接口 |

## 五分钟开始

要求：Node.js 18+、npm，以及一个 OpenAI-compatible 或 Anthropic 模型端点。

```bash
git clone https://github.com/yaokai123/AgentPaw.git
cd AgentPaw
npm ci
cp .env.example .env
```

在 `.env` 中配置模型：

```env
XIAOBA_LLM_PROVIDER=openai
XIAOBA_LLM_API_BASE=https://api.openai.com/v1
XIAOBA_LLM_API_KEY=your_api_key
XIAOBA_LLM_MODEL=your_model
```

启动你需要的工作入口：

```bash
# 交互式聊天
npm run dev -- chat -i

# 直接与 EngineerCat 协作
npm run dev -- chat -r engineer-cat -i

# Web 控制台
npm run dev -- dashboard

# Electron 桌面端
npm run electron:dev
```

<details>
<summary><strong>Windows PowerShell 初始化</strong></summary>

```powershell
git clone https://github.com/yaokai123/AgentPaw.git
Set-Location AgentPaw
npm.cmd ci
Copy-Item .env.example .env
npm.cmd run dev -- chat -i
```

</details>

> AgentPaw 保留 `XIAOBA_*` 环境变量和 `xiaoba` CLI 别名作为稳定兼容接口，避免破坏现有部署与自动化。

## 工程质量

```bash
npm run build
npm run test:fast
npm run docs:gate
npm run release:gate -- --quick
```

项目采用 **Spec / Plan 驱动工程**：架构、执行计划和验证状态共同维护。长期模块拥有自己的 `SPEC.md` 与 `PLAN.md`，只有代码、文档和验证证据一致时，里程碑才算完成。

## 项目地图

| 路径 | 内容 |
| --- | --- |
| [`src/`](src/) | CLI、运行时、Provider、工具、状态与治理核心 |
| [`roles/`](roles/) | AI 同事定义、工作流与职责边界 |
| [`skills/`](skills/) | 可复用能力包与 Skill 工厂资产 |
| [`benchmarks/`](benchmarks/) | Replay、Verifier、Scorecard 与基准评测 |
| [`dashboard/`](dashboard/) | Web 控制台与治理页面 |
| [`docs/`](docs/) | 架构事实、计划、运维与验证记录 |

## 安全说明

- `.env` 已被 Git 忽略；不要提交真实密钥、Cookie、Token 或内部地址。
- 将 Dashboard 暴露到本机以外前，请配置 `XIAOBA_DASHBOARD_AUTH_TOKEN`。
- 远程 Skill Registry、GitHub 安装和依赖安装默认关闭。
- 文件、工具、审计与证据遵循运行时身份和租户隔离边界。

## 品牌与兼容性

**AgentPaw** 是项目的新公开名称。现有 `XiaoBa` 代码符号、`xiaoba` 命令和 `XIAOBA_*` 配置键属于兼容性契约，不会通过一次无版本的大规模重命名移除。

## License

[Apache License 2.0](LICENSE)

---

<div align="center">
  <strong>AgentPaw · Build agents that can work, remember, and prove.</strong><br>
  <sub>让 Agent 会工作、会记忆，也能证明自己完成了工作。</sub>
</div>
