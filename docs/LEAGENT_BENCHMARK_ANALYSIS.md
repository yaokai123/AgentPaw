# LeAgent 对标分析：可学习的产品与架构路径

状态：研究结论（未实施）  
日期：2026-07-17  
范围：将 `vixues/LeAgent` 当前公开实现与 XiaoBa-CLI 当前仓库实现对照；本文件不构成对上游项目的运行时验收。

## 结论先行

LeAgent 最有价值的地方不是“工具很多”，而是将 **聊天、后台任务、工作流节点、子 Agent 和生成式 UI** 统一为一套可恢复、可观测的执行模型。它把“工具”同时作为 Agent 的能力和可视化工作流的节点，从而避免每增加一个能力都要重复实现两套编排。

XiaoBa 已有更适合团队工程协作的一面：角色边界（InspectorCat / EngineerCat / ReviewerCat）、工具审计、成本中心、Issue Tracker、回放与发布门禁都更接近“受治理的工程 Agent 平台”。最应学习 LeAgent 的不是复制其 100+ 工具目录或重写为 Python，而是补齐 XiaoBa 从“受控单次会话 + Dashboard 路由”到“可恢复的任务执行图 + 证据化任务画布”的中间层。

## 上游亮点（按可迁移价值排序）

### 1. 一个执行内核覆盖所有入口

LeAgent 为每次执行创建 `ExecutionRun`；HTTP/SSE、WebSocket、cron、后台任务、生成式 UI 都经由薄门面进入同一 think-act 内核，并写入各自明确归属的状态存储。暂停等待用户输入时写 checkpoint，恢复时从精确位置继续。

这比“聊天运行器、定时任务运行器、工作流运行器分别演化”更能防止语义漂移：重试、超时、取消、父子关系、事件和成本采集只需实现一次。

### 2. 工具即工作流节点

每一个注册工具会自动提升为带类型参数的 `Tool.<name>` 节点；新增工具不需要再手写节点胶水代码。ReactFlow 编辑器、聊天内步骤卡和保存的 DAG 都进入同一个 `WorkflowExecutor`，由它处理就绪批次、独立分支并发、重试/退避、超时和暂停恢复。

这一点的关键不是 ReactFlow 本身，而是**统一的工具描述契约**：名称、输入 schema、输出 schema、权限/副作用、超时、重试和证据引用必须可以被运行器和可视化层共同理解。

### 3. 运行状态按所有权拆分，而不是大而全的会话对象

LeAgent 将会话文本、暂停 checkpoint、工作流运行状态分离存储；README 明确列出 `TieredSessionStore`、`CheckpointStore`、`WorkflowStateStore` 的不同职责。这个边界让恢复、审计、清理和未来分布式扩展都更可控。

### 4. 生成式 UI 是受约束的数据产品，而非任意前端代码

其 Agent 流式输出声明式 UI 树，在聊天中渲染 KPI、幻灯、画廊、步骤器，并可导出 PDF/PPTX。价值在于让“分析结论—可交互呈现—导出产物”成为同一次执行的可追踪交付，而不是 Agent 只返回一段 Markdown。

### 5. 产品能力的渐进式本地优先路线

默认 SQLite + 单进程即可工作，可切到 PostgreSQL/Milvus；内置工具、技能、MCP、规则、定时和出站通道围绕同一运行时组织。对用户而言这降低了从个人桌面到自托管服务的启动门槛。

### 6. 面向使用者而不只是维护者的能力编排

可视化工作流模板、研究论文模式、文件与媒体一等对象、桌面壳和宠物状态都把内部能力转换为可发现的产品入口。它的产品语言是“完成一个工作”，而不只是“调用一个模型”。

## 与 XiaoBa 当前实现的真实对照

| 能力维度 | XiaoBa 当前基础 | LeAgent 的做法 | 判断 |
| --- | --- | --- | --- |
| 统一会话循环 | `AgentSession -> ConversationRunner -> ToolManager` 已统一多表面会话；工具结果可进入质量记录 | chat、后台、工作流、子 Agent、GenUI 全部进入同一 kernel | XiaoBa 有良好内核，尚未把后台任务/工作流完全收敛到同一 Run 合同 |
| 角色协作 | Room 有角色会话、私信工具、四回合与工具白名单限制；Engineer/Inspector/Reviewer 有职责工具 | sub-agent、DAG 分支与运行父子关系一体化 | XiaoBa 的角色治理更强，但协作状态仍偏会话/消息，缺少可查询任务图 |
| 工具治理 | 工具策略、授权审计、Tool Quality、Cost Center、受限 Room 工具集均已存在 | 单工具执行器 + schema + path sandbox/permission hooks，并自动生成工作流节点 | XiaoBa 在治理上领先；应在现有 ToolDefinition 上增加工作流元数据，而非另起工具系统 |
| 任务流转 | Issue Tracker 有阶段、负责人、活动流、DM 提示、工作台卡片 | 流程定义可执行，节点并发/重试/暂停/恢复均为运行时能力 | XiaoBa 的 Issue 是“工作编排控制面”，尚未成为可执行 Run 的投影 |
| 证据与回放 | JSONL 会话、工具审计、质量发现、基准/验证/发布门禁已经具备 | checkpoint、workflow state 与 OTel/Prometheus 事件围绕 run 组织 | XiaoBa 的证据质量更工程化；缺少 Run ID 贯穿 session、issue、工具、产物、评测 |
| 技能 | 已有 `SKILL.md` 解析、注册、评测、发布、改进草案和 Skill Factory | 同样采用渐进披露的 Agent Skills，并可接 HTTP registry | 基础方向一致；XiaoBa 更适合先把技能声明补为“可编排元数据” |
| 可视化交付 | Dashboard 是运维/治理控制面，Room 是协作可视化 | Chat 内的声明式 Generative UI 与 ReactFlow 工作流编辑器 | 可借鉴，但必须与 Dashboard 控制面、审计和导出证据结合，不能把任意 HTML/JS 放给模型执行 |

## XiaoBa 最值得落地的学习项

### P0：建立 `ExecutionRun` 与可恢复任务状态（最高杠杆）

目标：使一次 Room 派工、Issue 的 agent 阶段、定时任务或未来工作流执行都生成统一的 `runId`，并显式维护 `parentRunId`、状态、当前步骤、取消原因、重试历史、输入/输出证据引用和预算。

建议边界：

```mermaid
flowchart LR
    subgraph ControlPlane["Dashboard control plane"]
        Issue["Issue Tracker"]
        Room["Room"]
        Review["Reviewer / scorecard"]
    end

    subgraph Runtime["Unified execution runtime"]
        Run["ExecutionRun"]
        Runner["ConversationRunner"]
        Tools["ToolManager"]
        Checkpoint["Checkpoint store"]
    end

    subgraph Evidence["Evidence and governance"]
        Ledger["tool ledger / audit"]
        Artifacts["artifact manifest"]
        Quality["tool quality findings"]
        Cost["cost events"]
    end

    Issue --> Run
    Room --> Run
    Run --> Runner
    Runner --> Tools
    Run --> Checkpoint
    Tools --> Ledger
    Runner --> Quality
    Runner --> Cost
    Tools --> Artifacts
    Ledger --> Review
    Quality --> Issue
```

不应做的事：不重写 `AgentSession`，不先做可视化 DAG，不把 checkpoint 混入现有 provider transcript。先将 `ExecutionRun` 作为协调与证据索引层，让现有 `AgentSession` 仍负责一次模型会话。

验收：中断后的受限 Room 任务可从一个明确 checkpoint 恢复；Dashboard 能以同一 `runId` 查看 Issue、会话、工具审计、成本、质量发现和产物；恢复不会重复已完成且具幂等键的工具调用。

### P1：将 Issue Tracker 从“阶段清单”升级为“执行计划投影”

保留现有 stage block 的人机审批语义，同时增加可选 `execution` 声明：阶段可触发一个有明确输入/输出的角色任务或工作流节点。状态推进只能由可审计的 run 事件、人工决策或明确的失败策略驱动。

这与 XiaoBa 的角色分工天然相符：InspectorCat 创建诊断证据；EngineerCat 的实现 Run 附着变更/测试产物；ReviewerCat 根据 replay/scorecard 决定关闭或重开。这样 “agent_dm_prompt” 从提示文本升级为可追踪的工作委派。

### P1：给现有工具补齐“可编排合同”，自动生成节点目录

扩展 `ToolDefinition`，优先增加以下只读元数据：`inputSchema`、`outputSchema`、`sideEffect`、`idempotency`、`defaultTimeoutMs`、`retryPolicy`、`evidenceKinds`、`requiresApproval`。然后生成一个只读的 Dashboard 工具节点目录，作为未来 DAG/步骤卡的唯一来源。

XiaoBa 已有授权策略与审计链，故必须比 LeAgent 更严格：只有声明为可编排、参数 schema 完整、风险级别符合当前 tenant/role 策略的工具才可进入执行图；写操作默认需要审批或显式阶段 gate。

### P2：有限工作流执行器，先非可视化后可视化

先支持 JSON/YAML 中的顺序、条件、扇出/汇合、超时、退避、暂停与人工 gate；执行器以 `ExecutionRun` 驱动。初版仅允许已白名单的工具和角色任务，且复用 `ToolManager` 的授权、审计、成本和质量事件。

完成上述边界后，再考虑 ReactFlow/节点编辑器。否则容易得到一个“画得出但跑不稳、跑了无法审计”的流程画布。

### P2：证据化生成式工作台，而非自由前端执行

优先场景是 Reviewer 的分数卡、Issue 决策包、成本异常摘要、研究/巡检报告。定义受限组件协议（如 `metric_grid`、`table`、`timeline`、`evidence_link`、`approval_card`），由 Dashboard 渲染；每个组件数据带 `runId`、`evidenceRefs` 和导出 manifest。

这样可吸收 LeAgent “答案即界面”的优势，同时保持 XiaoBa 的控制面不暴露原始工具参数/输出的安全原则。

## 不建议照搬的部分

1. **先堆工具数量。** XiaoBa 的关键风险是角色权限、证据、回放和发布质量，不是能力目录不够长。新增工具必须有权限、日志、测试、工具质量和回放定位。
2. **以 ReactFlow 作为第一阶段。** 图编辑器是最后一层产品化；先形成稳定的 Run、节点合同和恢复语义。
3. **用“模型自纠错”替代 Reviewer 闭环。** LeAgent 的 bounded self-correction 适合媒体/自动化任务；XiaoBa 对代码与治理类任务应继续以 ReviewerCat、测试、replay、scorecard 和显式 reopen 为最终裁决。
4. **将控制面变成执行面。** Dashboard 应发起、观察、审批和路由；真正执行仍在受限运行时，所有高风险动作穿过现有 ToolManager 策略边界。
5. **把全部状态放入单一 JSONL 或 Session。** transcript、运行状态、checkpoint、工具证据、Issue 与产物需要可链接但不互相挤占生命周期。

## 推荐实施顺序

1. 编写 `ExecutionRun` / checkpoint / artifact manifest 的模块 SPEC 与 PLAN，并在目标架构图中确认所有权。
2. 为 Room 的单角色受限任务接入 `runId`、状态事件和取消/恢复；为此补 fake-provider 回归测试。
3. 将 `runId` 写入 Issue activity、工具审计、成本事件、Tool Quality finding 与会话 JSONL，完成一条可追溯链。
4. 为少量无副作用工具补全可编排合同，发布只读工具节点目录。
5. 用一个受限的“Inspector → Engineer → Reviewer”模板验证顺序、人工 gate、失败重试、reopen 与 replay。
6. 只有在模板稳定后，才开发可视化 DAG 编辑和生成式工作台组件。

## 需要量化验证的结果

- 恢复率：被中断的受限任务能否不重复副作用地恢复。
- 追溯完整率：抽样 run 是否能从 Issue 追到工具审计、产物、成本和评测。
- 人工介入质量：高风险节点是否在预期 gate 暂停，是否能带足证据让 Reviewer 关闭/重开。
- 交付效率：同类三角色任务中，端到端完成时间、重试次数、重复诊断率与 token/成本基线。

## 参考

- LeAgent README：总体定位、统一执行模型、工作流、工具、GenUI 与部署边界，https://github.com/vixues/LeAgent
- LeAgent AGENTS.md：子系统布局及“新增工具自动生成工作流节点”的贡献约定，https://github.com/vixues/LeAgent/blob/main/AGENTS.md
- XiaoBa 当前实现：`src/core/agent-session.ts`、`src/core/conversation-runner.ts`、`src/tools/tool-manager.ts`、`src/dashboard/room-channel.ts`、`src/dashboard/issue-tracker-store.ts`、`docs/SPEC.md`、`docs/PLAN.md`
