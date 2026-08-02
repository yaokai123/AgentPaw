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

  [English](README.en.md) · [快速开始](#五分钟开始) · [系统架构](#系统架构) · [内置角色](#你的-ai-同事) · [设计文档](docs/SPEC.md)
</div>

---

## 让 Agent 真正完成工作

AgentPaw 不是又一个终端聊天壳。它把模型、角色、技能、工具、长期任务、状态、成本控制与评测，连接成一套可观察、可治理、可复现的 Agent 运行时。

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
