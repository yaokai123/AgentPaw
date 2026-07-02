<div align="center">
  <img src="assets/banner.png" alt="XiaoBa Banner" width="100%">

  # XiaoBa CLI

  **一个活在 IM、Dashboard 和本地工作区里的企业级 AI 同事运行时。**

  把飞书/微信/桌面端/CLI 里的消息、任务、文件、工具、角色、记忆、审计、成本和评测闭环组织成一套可观测、可治理、可扩展的 Agent 平台。

  [![License](https://img.shields.io/badge/license-Apache%202.0-blue.svg)](LICENSE)
  [![Node](https://img.shields.io/badge/node-%3E%3D18-green.svg)](package.json)
  [![TypeScript](https://img.shields.io/badge/TypeScript-5.x-3178c6.svg)](package.json)
  [![Platform](https://img.shields.io/badge/platform-Windows%20%7C%20macOS%20%7C%20Linux-lightgrey.svg)](package.json)
  [![Runtime](https://img.shields.io/badge/runtime-IM--native%20Agent-6f42c1.svg)](docs/SPEC.md)

  [快速开始](#快速开始) · [项目亮点](#项目亮点) · [企业能力](#企业能力) · [AI 同事](#ai-同事) · [架构](#架构) · [评测与质量](#评测与质量) · [生产部署](#生产部署)
</div>

---

## 项目定位

XiaoBa CLI 不是一个简单的聊天机器人，也不是只会在终端里回复的 coding agent。

它更像一套 **AI 同事操作系统**：

- 用户可以从飞书、微信、CLI、Dashboard 或桌宠入口发起任务。
- Runtime 会根据角色、技能、工具权限、会话上下文、长期记忆和当前任务阶段组织执行。
- EngineerCat、ReviewerCat、InspectorCat、ResearcherCat 等同事可以分工处理开发、审查、巡检和研究任务。
- 控制台提供成本中心、策略治理、审计检索、Skill Factory、Issue Tracker 和 Agent 工位卡。
- Session、Memory、Evidence、Cost、Audit 可以落到本地文件、Redis、MySQL 或结构化日志链路，支持从个人桌面走向多实例部署。

一句话：

> XiaoBa 让 AI Agent 从“一个模型回复”进化成“可协作、可治理、可评测、可落地的企业 AI 同事团队”。

---

## 项目亮点

| 能力 | 说明 |
| --- | --- |
| IM-native Agent Runtime | 支持 CLI、飞书、微信、Dashboard、桌宠等入口，任务从真实聊天场景发起。 |
| 多角色 AI 同事 | 内置 EngineerCat、ReviewerCat、InspectorCat、ResearcherCat 等角色，每个角色有独立职责、Prompt、Skill 和 Tool 边界。 |
| Issue Tracker 工作流 | Dashboard 内置可配置任务阶段积木、任务类型模板、活动流、Agent DM prompt 和工位卡。 |
| Skill Factory | 支持 Skill 注册、测评、scorecard、发布、回滚、指标与自进化草稿，形成 Skill 生产闭环。 |
| 企业治理 | 支持 tenant/workspace/user 身份贯穿、RBAC/ABAC policy、Tool 黑白名单、审计检索和 CSV 导出。 |
| 成本中心 | 聚合 token、模型成本、缓存/工具 schema 节省、预算策略、异常告警、Skill/Role 质量指标。 |
| 四层证据记忆 | 原始证据、工具摘要、任务画布、轻量 metadata 分层存储，降低上下文膨胀。 |
| 状态外部化 | 支持 Redis/MySQL opt-in integration lane，便于从本地 CLI 走向多实例服务端部署。 |
| 产品级评测 | 内置 benchmark/product、skill eval、replay、scorecard、SWE-bench pilot 相关脚本。 |
| 生产稳定性 | 支持 readiness check、分层测试 lane、超时控制、PM2/Docker 方向、日志与状态检查。 |

---

## 快速开始

### 1. 安装依赖

```powershell
git clone https://github.com/fightheyyy/XiaoBa-CLI.git
cd XiaoBa-CLI
npm ci
```

如果 Windows 上 npm 缓存目录权限异常，可以临时切换缓存目录：

```powershell
$env:NPM_CONFIG_CACHE="D:\node\npm-cache"
npm ci --cache "$env:NPM_CONFIG_CACHE" --prefer-online
```

### 2. 配置模型

复制环境变量模板：

```powershell
Copy-Item .env.example .env
```

OpenAI-compatible / DeepSeek 示例：

```env
XIAOBA_LLM_PROVIDER=openai
XIAOBA_LLM_API_BASE=https://api.deepseek.com/v1
XIAOBA_LLM_API_KEY=your_api_key
XIAOBA_LLM_MODEL=deepseek-chat
```

### 3. 本地运行

```powershell
npm run dev -- chat -i
```

指定 AI 同事：

```powershell
npm run dev -- chat -r engineer-cat -i
npm run dev -- chat -r reviewer-cat -i
```

启动 Dashboard：

```powershell
npm run dev -- dashboard
```

打开：

```text
http://127.0.0.1:3800
```

常用页面：

- `/?page=services`：运行时服务
- `/?page=room`：多 Agent Room
- `/?page=issues`：Issue Tracker
- `/?page=skill-factory`：Skill Factory
- `/?page=cost`：成本中心
- `/?page=governance`：策略与审计

---

## AI 同事

| AI 同事 | 角色定位 | 典型任务 |
| --- | --- | --- |
| <img src="dashboard/role-icons/engineer-cat.png" width="32" alt="EngineerCat"> EngineerCat | 工程实现同事 | 阅读代码、拆解任务、调用 Codex/工具实现、跑验证、输出交付物。 |
| <img src="dashboard/role-icons/reviewer-cat.png" width="32" alt="ReviewerCat"> ReviewerCat | 审查验收同事 | 审查补丁、复核证据、跑 replay/scorecard、要求返工或关闭任务。 |
| <img src="dashboard/role-icons/inspector-cat.png" width="32" alt="InspectorCat"> InspectorCat | 运行时巡检同事 | 分析日志、发现故障、创建修复 case、路由给 EngineerCat。 |
| <img src="dashboard/role-icons/researcher-cat.png" width="32" alt="ResearcherCat"> ResearcherCat | 研究同事 | 长周期调研、论文/资料分析、证据整理和研究交付。 |

角色不是简单 prompt。每个角色都可以绑定：

- 独立系统提示词
- Role-specific skills
- Role-specific tools
- 权限边界
- 任务职责
- 评测与验收规则

---

## Dashboard 产品能力

### Issue Tracker

Dashboard 提供一个贴近企业研发协作的任务工作流：

- 阶段积木：草稿、评估、TF 上传、实施、Review、验收、关闭等阶段可独立配置。
- 类型模板：开发任务、轻量开发、调研、跟踪等任务类型由阶段积木拼接。
- 阶段规则：每个阶段可配置负责人、人/Agent/System、是否可拒绝、是否可跳过、是否自动推进。
- 活动流：记录任务创建、阶段进入、评论、拒绝、跳过、验收、关闭。
- Agent 工位卡：展示每个 AI 同事是否在工作、待处理 DM prompt、当前任务和 usage。

入口：

```text
http://127.0.0.1:3800/?page=issues
```

### Skill Factory

Skill Factory 把 Skill 从“提示词文件”提升为“可生产、可测评、可发布、可回滚、可持续改进的资产”：

- Skill registry
- deterministic eval
- scorecard
- release pointer
- rollback / deprecate
- quality metrics
- improvement draft

### Cost Center

成本中心面向企业落地中的可观测与预算控制：

- token 总量与平均消耗
- 估算模型成本
- provider/model/role/skill 维度聚合
- budget policy
- warning/block 告警
- CSV 导出
- 外部 webhook 告警

### Governance

治理台用于控制 Agent 能力边界：

- tenant policy
- role/user policy
- resource-level ABAC
- tool allow/deny
- MySQL-backed audit search
- retention cleanup
- CSV export

---

## 架构

```mermaid
flowchart LR
    subgraph Surfaces["入口层"]
        CLI["CLI"]
        Feishu["飞书"]
        Weixin["微信"]
        Pet["桌宠"]
        Dashboard["Dashboard"]
    end

    subgraph Runtime["Agent Runtime"]
        Session["AgentSession"]
        Runner["ConversationRunner"]
        Providers["LLM Providers"]
        Tools["ToolManager"]
    end

    subgraph Colleagues["AI 同事层"]
        Roles["Roles"]
        Skills["Skills"]
        Policies["Tool Policy"]
    end

    subgraph Enterprise["企业控制面"]
        Issues["Issue Tracker"]
        Factory["Skill Factory"]
        Cost["Cost Center"]
        Audit["Governance / Audit"]
    end

    subgraph State["状态与证据"]
        Local["data / logs / memory"]
        Redis["Redis Session"]
        MySQL["MySQL Memory / Evidence / Audit"]
        Evidence["Evidence Ledger / Canvas"]
    end

    Surfaces --> Session
    Roles --> Session
    Skills --> Session
    Policies --> Tools
    Session --> Runner
    Runner --> Providers
    Runner --> Tools
    Tools --> Evidence
    Session --> Local
    Session --> Redis
    Evidence --> MySQL
    Audit --> MySQL
    Dashboard --> Issues
    Dashboard --> Factory
    Dashboard --> Cost
    Dashboard --> Audit
```

完整架构文档：

- [docs/SPEC.md](docs/SPEC.md)
- [docs/PLAN.md](docs/PLAN.md)
- [docs/surfaces/SPEC.md](docs/surfaces/SPEC.md)
- [docs/harness/SPEC.md](docs/harness/SPEC.md)
- [docs/state-evidence/SPEC.md](docs/state-evidence/SPEC.md)
- [dashboard/SPEC.md](dashboard/SPEC.md)

---

## 企业能力

XiaoBa 已经围绕企业 Agent 落地补齐多层能力：

| 层级 | 当前能力 |
| --- | --- |
| P0 多租户模型 | tenant/workspace/user identity context，状态/证据 metadata 贯穿。 |
| P1 权限治理 | RBAC/ABAC policy、pre-tool authorization、审计事件、Dashboard 策略页。 |
| P2 成本中心 | token/cost 采集、预算策略、异常告警、成本报表、质量指标。 |
| P3 控制台 | Dashboard Room、Issue Tracker、Skill Factory、Cost、Governance、Chat。 |
| P4 长稳压测 | health check、state readiness、测试分层 lane、稳定性脚本。 |

---

## 评测与质量

常用验证：

```powershell
npm run build
npm test
npm run test:fast
npm run test:dashboard
npm run docs:gate
```

产品级 replay：

```powershell
npm run replay:product:quick
npm run replay:product:full
```

Skill 测评：

```powershell
npm run skill:eval
npm run skill:eval:all
```

SWE-bench pilot：

```powershell
npm run swebench:pilot:generate
npm run swebench:pilot:report -- <run-id>
```

状态后端集成：

```powershell
npm run state-backends:test
npm run integration:state-backend
```

---

## 生产部署

### 本地生产模式

```powershell
npm run build
npm run start:prod:dashboard
```

### Redis / MySQL 状态后端

项目提供 opt-in 状态后端测试 lane，用于验证 Redis Session、MySQL Memory/Evidence/Audit 等生产能力：

```powershell
npm run state-backends:up
npm run state-backends:test
npm run state-backends:down
```

### Readiness Check

```powershell
npm run state:readiness
```

启动生产入口时会先执行 readiness 检查，避免 Redis/MySQL/Cost schema 未就绪时静默失败。

---

## 目录速览

```text
src/
  core/                 AgentSession、ConversationRunner 等核心状态机
  commands/             CLI、Feishu、Weixin、Dashboard 等入口命令
  dashboard/            控制台 API、Room、Issue Tracker
  tools/                工具系统、授权、执行边界
  skills/               Skill parser / manager
  roles/                角色运行时注册

dashboard/              前端控制台
roles/                  AI 同事定义
skills/                 全局 Skill
benchmarks/             产品级/Skill/SWE-bench 评测
docs/                   架构与计划文档
tests/                  分层测试
data/                   本地 session / evidence / issue 等运行数据
logs/                   runtime logs
memory/                 长期记忆
```

## License

Apache-2.0
