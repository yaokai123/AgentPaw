# XiaoBa-CLI 项目总结与 STAR 简历表述

## 一句话定位

XiaoBa-CLI 是一个基于 TypeScript/Node.js 构建的本地优先、IM 原生 AI Agent 运行时，将大模型、工具调用、多角色协作、持久化状态、分布式任务队列和产品级评测整合为可恢复、可观测、可回放的工程系统。

## 技术栈

`TypeScript`、`Node.js`、`Electron`、`Express`、`Redis`、`MySQL`、`Docker Compose`、`WebSocket`、`Feishu/Lark SDK`、`OpenAI/Anthropic Compatible API`、`GitHub Actions`、`Playwright`

## 核心功能

- 支持 CLI、飞书/Lark、微信、Dashboard、Electron 和桌宠等多入口，共用统一 `AgentSession` 与 `ConversationRunner`。
- 内置 Engineer、Reviewer、Inspector、Researcher、Security、Ops、Memory、Bench 等 8 类角色，通过独立 Prompt、Skill 和工具权限形成职责边界。
- 提供文件、Shell、搜索、编辑、消息、Skill、SubAgent 等工具，并支持后台任务暂停、恢复、取消和状态查询。
- 支持 OpenAI Compatible 与 Anthropic Provider，处理模型重试、限流、故障切换和合法工具调用链。
- 实现上下文压缩、会话恢复、长期记忆归档、结构化 JSONL Trace、工具结果与交付证据。
- 支持本地文件存储，以及可选 Redis 会话/任务状态、MySQL 长期记忆与运行证据持久化。
- 实现分布式租约、消息幂等、乐观版本、任务所有权、心跳续租、故障接管、FIFO 队列、重试与死信。
- 建立 trace → episode → case → replay → verifier → scorecard 的产品评测体系，并接入 CI、夜间任务和发布门禁。
- 完成真实飞书/Lark WebSocket 私聊事件与机器人回复的端到端验证。

## 项目亮点

### 1. 从聊天机器人升级为 Agent Harness

项目没有把大模型直接绑定到平台回调，而是由运行时掌控会话生命周期、Provider Transcript、工具调用闭环、错误状态、上下文预算和交付证据。模型负责提出下一步，Harness 负责保证执行过程合法、可恢复和可审计。

### 2. 多角色协作与职责隔离

将工程实现、问题发现、质量验收、研究、运维和安全拆分为不同角色。角色只加载自身允许的 Skill 和工具，降低万能 Agent 权限过大、流程混乱和验收责任不清的问题。

### 3. 面向多实例部署的状态外部化

在保留本地优先体验的同时，引入文件/Redis SessionStore 与 TaskStore 适配器、Redis 分布式租约和 MySQL 证据持久化，使飞书等渠道请求可以从共享状态恢复，为水平扩展提供基础。

### 4. 可恢复的分布式任务执行

围绕 EngineerTask/CodexJob 建立持久化 FIFO 队列和 Worker：任务先落盘再返回，Worker 原子认领任务，通过所有权 Token 与心跳防止重复执行，并支持租约过期恢复、重试、取消和死信。

### 5. 产品级评测与发布闭环

将传统单元测试扩展为可回放产品 Case、Verifier 和 Scorecard，划分 quick/full/nightly 测试层级，并通过文档门禁、健康检查、状态后端集成测试、基线对比和发布报告约束回归。

### 6. 真实渠道而非仅 Mock 验证

针对飞书/Lark 建立显式 opt-in 的无模型 Canary：预检开放平台域名、确认 WebSocket 达到 `OPEN`、匹配一次性 Challenge、发送严格回执并保存脱敏证据。最终完成真实私聊消息端到端验证。

## STAR 项目经历完整版

### S：Situation

传统 AI 助手通常停留在 CLI 或单轮聊天层面，存在多入口逻辑重复、长任务阻塞主会话、本地状态无法支撑多实例、工具调用失败难追踪、线上行为缺乏可回放评测等问题。项目需要从可演示原型演进为能够接入真实 IM 渠道并具备生产化基础的 Agent 平台。

### T：Task

负责对 XiaoBa-CLI 进行体系化重构与生产加固：

- 统一 CLI、飞书/Lark、微信、Dashboard、Electron 等入口的 Agent 运行时。
- 建立角色、Skill、工具和后台任务的权限及协作边界。
- 将 Session、任务、记忆和运行证据从单机文件抽象为可插拔存储。
- 支持多进程任务认领、故障恢复、消息幂等和可观测运行。
- 建立产品级 Benchmark、回放、基线和发布门禁。
- 完成真实 IM 渠道的端到端验收。

### A：Action

- 设计 `AgentSession → ConversationRunner → Provider/ToolManager` 分层架构，统一处理会话生命周期、上下文压缩、Provider Transcript 合法性及工具结果闭环。
- 构建 8 类角色及 Role-aware ToolManager，根据角色动态注入 Prompt、Skill 和专属工具，实现工程、审查、巡检、研究、运维与安全职责隔离。
- 抽象异步 SessionStore/TaskStore，落地文件和 Redis 双适配器，并通过 MySQL 保存长期记忆及结构化运行证据。
- 实现 Redis 会话租约、入站消息幂等、乐观版本写入，以及任务所有权 Token、心跳续租、租约过期接管和跨进程冷启动恢复。
- 设计持久化 FIFO 任务队列和 Worker，支持原子认领、取消、有限重试、死信、受控重新入队及确定性任务派发 ID。
- 使用 Docker Compose 构建 Redis/MySQL 集成测试环境，并通过多进程测试验证排他租约、唯一认领、故障转移和任务恢复。
- 建立产品评测分层，支持 quick/full/nightly Replay、Verifier、Scorecard、基线刷新、健康检查和结构化 Release Report。
- 为飞书/Lark 开发真实 WebSocket Canary，修复 SDK 异步启动造成的假就绪和开放平台域名不匹配问题，并隔离非 Challenge 消息，避免测试流量进入真实 AgentSession。

### R：Result

- 将项目从单机聊天 CLI 演进为覆盖多入口、多角色、分布式状态和评测闭环的 Agent Harness。
- 完成 8 类 AI 同事角色和 6 类用户入口的统一运行时接入。
- 完成 Redis/MySQL 真实服务集成验证，状态后端集成检查达到 `34/34`。
- 在 4 个独立 Worker 下完成 `12/12` 个 Redis 队列 Staging 任务，覆盖重试、取消、租约失效恢复及终态唯一性。
- 完整测试里程碑达到 `264/264` 通过；后续 Canary 隔离修复的 4 项相关测试继续全部通过。
- 文档架构门禁达到 `126/126` 通过，并形成可追溯的发布报告。
- 完成真实飞书/Lark 私聊事件接收与机器人回执，验证报告状态为 `pass`。

## 简历精简版

**XiaoBa-CLI｜AI Agent 运行时与多角色协作平台｜核心开发**

- 基于 TypeScript/Node.js 设计多入口 Agent Harness，统一接入 CLI、飞书/Lark、微信、Dashboard、Electron 与桌宠，封装会话、上下文压缩、模型调用、工具执行及交付证据链路。
- 构建 Engineer/Reviewer/Inspector 等 8 类角色及 Role-aware 工具权限体系，支持 Skill 动态加载、SubAgent 后台执行和本地 Codex 工程任务编排。
- 抽象文件/Redis SessionStore 与 TaskStore，落地分布式租约、消息幂等、乐观锁、任务心跳、故障接管、FIFO 队列、重试和死信，Redis/MySQL 真实集成检查 `34/34` 通过。
- 建立 Replay、Verifier、Scorecard 和 quick/full/nightly 产品评测门禁；完整测试里程碑 `264/264` 通过，并完成真实飞书/Lark WebSocket 消息收发验证。

## 不同岗位的表述侧重点

### AI Agent / 大模型应用工程师

强调 Agent Harness、Provider Transcript、工具调用闭环、上下文压缩、角色与 Skill 路由、SubAgent 和可回放评测。

### 后端开发工程师

强调 Redis/MySQL 状态外部化、分布式租约、幂等、乐观版本、任务队列、心跳续租、故障接管和 Docker 集成测试。

### 平台工程 / DevOps

强调健康检查、结构化日志、优雅停机、Docker Compose、PM2/生产启动配置、CI/夜间任务、发布门禁和结构化报告。

### 全栈 / 桌面应用工程师

强调 CLI、IM、Express Dashboard、Electron 多端接入，以及统一 Session 和用户可见消息/文件交付。

## 面试讲述稿

“这个项目最初更接近一个本地 AI 聊天 CLI，我后续把它逐步改造成了一个 IM 原生的 Agent 运行时。我的重点不是单纯增加 Prompt，而是把模型外面的工程系统补齐，包括统一会话状态机、角色和工具权限、后台任务、Redis/MySQL 状态外部化、分布式任务恢复，以及产品级回放评测。

其中最有挑战的是分布式任务一致性和真实渠道验证。任务侧我使用 Redis 原子认领、所有权 Token 和心跳租约处理重复执行与故障接管；渠道侧则通过开放平台预检和 WebSocket 就绪检测，发现并解决了 SDK 假就绪以及 Feishu/Lark 域名不匹配问题。最后项目完成了 34 项真实状态后端集成检查、4 Worker 下 12 个队列任务 Staging，以及真实 IM 消息收发闭环。” 

## 可验证证据

- 真实渠道报告：`data/canary/channels/feishu-2026-06-11T07-44-08-021Z-97c1f8b8/report.json`
- Redis Staging 报告：`data/staging/engineer-task/staging-2026-06-11T02-45-10-636Z-b28177e2/report.json`
- 发布门禁报告：`data/release-gates/2026-06-11T03-37-18-726Z.json`
- 项目架构：`docs/SPEC.md`
- 项目里程碑：`docs/PLAN.md`

## 表述边界

- 可以写“具备多实例状态与任务调度基础”，不建议写“已支撑高并发生产流量”，因为仓库目前没有公开压测数据。
- 可以写“完成真实飞书/Lark 渠道验证”，不建议写“已大规模上线”，因为当前证据是受控真实 Canary。
- 可以写“支持本地 Codex 工程任务编排”，不建议写“自主完成任意软件开发”，因为任务仍受角色、权限、验证命令和人工验收约束。
