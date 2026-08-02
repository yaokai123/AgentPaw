<div align="center">
  <img src="assets/agentpaw-hero.png" alt="AgentPaw — local-first AI agent runtime" width="100%">

  # AgentPaw

  **让 AI 智能体走进真实工作现场。**

  面向聊天、代码、文件与长任务的本地优先多智能体运行时。

  [![CI](https://github.com/yaokai123/AgentPaw/actions/workflows/ci.yml/badge.svg)](https://github.com/yaokai123/AgentPaw/actions/workflows/ci.yml)
  [![License](https://img.shields.io/badge/license-Apache%202.0-5b8cff.svg)](LICENSE)
  [![Node](https://img.shields.io/badge/Node.js-%E2%89%A518-36b37e.svg)](package.json)
  [![TypeScript](https://img.shields.io/badge/TypeScript-5.x-3178c6.svg)](https://www.typescriptlang.org/)
  [![Local First](https://img.shields.io/badge/runtime-local--first-8b5cf6.svg)](#为什么选择-agentpaw)

  [English](README.en.md) · [快速开始](#快速开始) · [架构](#系统架构) · [角色](#内置角色) · [开发文档](docs/SPEC.md)
</div>

---

## AgentPaw 是什么？

AgentPaw 是一个**本地优先、消息原生、证据驱动**的 AI 智能体运行时。它把模型、角色、技能、工具、长期任务、状态、成本与评测组织成一套可观察、可治理、可恢复的工作系统。

它不是又一个只会在终端里回答问题的聊天壳。任务可以从 CLI、飞书、微信、Dashboard 或桌面宠物入口开始，由不同职责的 Cat 角色接力完成；执行过程会留下结构化证据，并能通过 replay、verifier 与 scorecard 回放验证。

> 从一句消息出发，让智能体完成工作，也让每一步工作都可追踪、可复核、可改进。

## 为什么选择 AgentPaw？

| 能力 | AgentPaw 的做法 |
| --- | --- |
| 🧭 多入口协作 | CLI、飞书、微信、Dashboard、Pet 与 Electron 共享同一个 `AgentSession` 运行时 |
| 🐾 角色化分工 | EngineerCat 实现、ReviewerCat 验证、InspectorCat 巡检、ResearcherCat 管理长期研究 |
| 🧰 技能与工具 | 文件、Shell、编辑、消息投递、子智能体及可复用 `SKILL.md` 工作流 |
| 🧠 状态与记忆 | 本地文件模式开箱即用，可选 Redis/MySQL 支撑多实例和长期状态 |
| 🔐 治理与隔离 | tenant/workspace/user 身份、RBAC/ABAC、审计、预算与敏感信息脱敏 |
| 🧪 评测闭环 | trace → episode → case → replay → verifier → scorecard 的可复现评测链路 |
| 📦 可靠交付 | artifact manifest、DeliveryReceipt、发布门禁与可查询的任务证据 |

## 系统架构

```mermaid
flowchart LR
    subgraph Surfaces["交互入口"]
        CLI["CLI"]
        IM["飞书 / 微信"]
        UI["Dashboard / Pet / Electron"]
    end

    subgraph Runtime["AgentPaw Runtime"]
        Session["AgentSession"]
        Roles["Roles + Skills"]
        Tools["Tools + Subagents"]
        Policy["Identity + Policy + Budget"]
    end

    subgraph Evidence["状态与证据"]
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
    Eval -.反馈.-> Roles
```

架构事实与目标设计以 [`docs/SPEC.md`](docs/SPEC.md) 为准，当前里程碑与验证证据见 [`docs/PLAN.md`](docs/PLAN.md)。

## 内置角色

| 角色 | 职责 | 典型任务 |
| --- | --- | --- |
| <img src="dashboard/role-icons/engineer-cat.png" width="36" alt="EngineerCat"> **EngineerCat** | 工程实现 | 分解任务、修改代码、运行验证、交付结果 |
| <img src="dashboard/role-icons/reviewer-cat.png" width="36" alt="ReviewerCat"> **ReviewerCat** | 回放与验收 | 检查证据、执行 replay、评分、关闭或重开问题 |
| <img src="dashboard/role-icons/inspector-cat.png" width="36" alt="InspectorCat"> **InspectorCat** | 运行时巡检 | 从日志发现问题并路由给工程角色 |
| <img src="dashboard/role-icons/researcher-cat.png" width="36" alt="ResearcherCat"> **ResearcherCat** | 长期研究 | 管理实验状态、资料、证据与研究交付物 |

## 一条任务如何完成

```mermaid
flowchart LR
    Request["消息 / 任务"] --> Route["角色路由"]
    Route --> Execute["技能与工具执行"]
    Execute --> Evidence["记录状态与证据"]
    Evidence --> Review["ReviewerCat 验证"]
    Review --> Deliver["回复 / 文件 / 回执"]
    Review -.不通过.-> Execute
```

## 快速开始

### 环境要求

- Node.js 18 或更高版本
- npm
- 一个 OpenAI-compatible 或 Anthropic 模型端点

### 安装

```bash
git clone https://github.com/yaokai123/AgentPaw.git
cd AgentPaw
npm ci
cp .env.example .env
```

Windows PowerShell：

```powershell
git clone https://github.com/yaokai123/AgentPaw.git
Set-Location AgentPaw
npm ci
Copy-Item .env.example .env
```

在 `.env` 中填写模型配置：

```env
XIAOBA_LLM_PROVIDER=openai
XIAOBA_LLM_API_BASE=https://api.openai.com/v1
XIAOBA_LLM_API_KEY=your_api_key
XIAOBA_LLM_MODEL=your_model
```

> AgentPaw 保留 `XIAOBA_*` 环境变量与 `xiaoba` CLI 别名，用于兼容已有部署和脚本。

### 运行

```bash
# 交互式对话
npm run dev -- chat -i

# 指定工程角色
npm run dev -- chat -r engineer-cat -i

# 启动 Dashboard（默认 http://127.0.0.1:3800）
npm run dev -- dashboard

# 启动 Electron 桌面端
npm run electron:dev
```

## 工程质量

```powershell
npm run build
npm run test:fast
npm run docs:gate
npm run release:gate -- --quick
```

项目将架构、计划与验证状态一起维护。每个长期模块都有自己的 `SPEC.md` 与 `PLAN.md`，完成状态必须由代码、文档和验证证据共同支持。

## 项目地图

```text
AgentPaw/
├─ src/          核心运行时、入口、工具与状态边界
├─ roles/        角色职责、提示词与角色专属技能
├─ skills/       可复用的能力工作流
├─ dashboard/    Web 控制台与桌面交互界面
├─ benchmarks/   replay、verifier 与 scorecard
├─ docs/         仓库级和模块级架构 / 计划
├─ tests/        单元、集成、安全与回归验证
└─ scripts/      发布门禁、基准、迁移与运维工具
```

## 安全说明

- `.env` 默认被 Git 忽略；请勿提交真实 API Key、Cookie、Token 或内部地址。
- Dashboard 对非本机地址监听时应配置 `XIAOBA_DASHBOARD_AUTH_TOKEN`。
- 远程 Skill、GitHub 安装与依赖安装默认关闭，启用前请配置可信 owner 并审查权限。
- 文件、工具、审计与证据读取遵循既有身份和跨租户隔离边界。

## 品牌与兼容性

**AgentPaw** 是项目的新公开名称；代码中现存的 `XiaoBa` 类型名、`xiaoba` 命令和 `XIAOBA_*` 配置键暂时作为稳定兼容接口保留。后续迁移会通过版本化计划推进，不进行破坏式批量替换。

## License

[Apache License 2.0](LICENSE)

---

<div align="center">
  <strong>AgentPaw · Build agents that can work, remember, and prove.</strong>
</div>
