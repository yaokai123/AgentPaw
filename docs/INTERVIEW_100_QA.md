# XiaoBa-CLI 大厂面试 100 问

> 适用项目：面向长程编码、代码评审与企业 IM 协作的 Agent 执行与治理平台。  
> 回答原则：区分“已经实现并验证”“本地合同验证”“目标架构”；不把本地历史 Trace 说成线上生产流量，不把字符压缩说成模型计费 Token，不把通道接受回执说成用户最终查收。

## 一、项目定位与总体架构

### 1. 请用一分钟介绍这个项目。

**回答：**

XiaoBa-CLI 不是简单的“LLM 调工具”应用，而是一个 local-first、message-native 的 Agent Harness。项目把模型放在受控运行时中：模型负责提出下一步，Harness 负责会话状态、工具闭环、权限校验、任务恢复、证据落盘、回放评测和发布门禁。

核心链路是 `AgentSession -> ConversationRunner -> ToolManager`。外围由飞书、微信、Dashboard、Electron 等入口接入，底层通过 Session Store、ExecutionRun、四层证据、Skill Factory、Replay/Verifier/Scorecard 等模块，使任务具备可恢复、可追溯、可评测和可发布能力。

### 2. 这个项目解决的核心问题是什么？

**回答：**

传统 ChatBot 式 Agent 的主要问题不是“不会调用工具”，而是执行链路缺少工程约束：长任务上下文持续膨胀，工具输出可能丢失；中断后只能重放聊天记录，无法从确定节点恢复；工具调用、交付结果和失败原因难审计；修改 Prompt 或 Skill 后也缺少稳定回归。

因此项目把问题拆成四层：运行时负责状态和执行，证据层负责事实外置，评测层负责回放与验收，治理层负责身份、权限、Skill 发布和交付边界。

### 3. 为什么叫 Agent Harness，而不是 Agent Framework？

**回答：**

Framework 更偏开发抽象，例如节点编排或模型 SDK；Harness 强调“把模型约束在可运行、可观测、可测试的工程边界里”。在本项目中，模型不是状态真相来源，也不能直接决定权限、持久化和发布结果。

Harness 负责保证 Provider transcript 合法、每个 tool call 都有 matching result、失败被结构化记录、上下文压缩不丢当前目标、交付动作产生回执、历史运行能够转成回放 Case。这些是运行治理职责，而不只是调用封装。

### 4. 项目的总体模块如何划分？

**回答：**

项目划分为六类边界：

1. Surfaces：CLI、飞书、微信、Pet、Dashboard、Electron。
2. Harness Runtime：`AgentSession`、`ConversationRunner`、Provider 和 Tool。
3. Policy：Role、Skill、工具权限策略。
4. State & Evidence：Session、ExecutionRun、日志、Raw Evidence、Ledger、Canvas、Artifact。
5. Enterprise Governance：Runtime Identity、RBAC/ABAC、审计、成本和 Skill 生命周期。
6. Evaluation Gates：Case、Replay、Verifier、Scorecard、Release Gate。

这样入口适配、模型推理、执行副作用和治理策略不会混在同一个类里。

### 5. 为什么采用 `AgentSession -> ConversationRunner -> ToolManager` 三层链路？

**回答：**

三层分别对应不同生命周期。`AgentSession` 生命周期最长，拥有会话恢复、busy/interrupt、Skill 激活、身份上下文和 Session 日志；`ConversationRunner` 只负责一轮或多轮推理循环，维护 Provider transcript、turn budget、压缩和工具调用顺序；`ToolManager` 是副作用边界，负责参数解析、权限检查、执行、错误归一化和证据生成。

如果合并在一起，平台入口逻辑会侵入工具，工具异常也会污染会话状态。分层后可以独立替换 Provider、复用 ToolExecutor，并对恢复、回放和授权分别测试。

### 6. 为什么不直接使用 LangGraph 或 LangChain？

**回答：**

项目并不否定编排框架，而是核心问题更偏运行治理：Provider transcript 合法性、跨入口身份传播、持久化租约、工具审计、交付回执、证据引用和 Release Gate 都需要项目自己的数据合同。

如果引入 LangGraph，可以把它放在 Workflow 层，但不能让它取代 `AgentSession`、Tool authorization 或 Evidence Store。我的设计原则是框架可以替换，运行状态和治理合同不能绑定到某个第三方抽象。

### 7. local-first 的设计理由是什么？

**回答：**

开发和企业内协作经常涉及私有代码、日志和文件。local-first 让默认路径可以在无云服务、无模型凭证的情况下完成工具执行、证据记录和确定性回归，降低数据外传和调试成本。

但 local-first 不等于只能单机。Session/Task/Evidence 都抽象了外部后端路径：Redis 用于租约、幂等和任务状态，MySQL 用于结构化持久化；未配置时才使用文件回退。面试中我会明确，这是一条渐进式外部化路线，而不是已经完成无限水平扩展。

### 8. 当前架构和目标架构最大的差距是什么？

**回答：**

当前已经具备共享 Harness、四层证据、外部状态适配、权限审计、Skill Factory 和回归门禁，但部分能力仍是本地基线或合同验证。比如治理的 24/24 是命名的本地回归，不是生产 SLA；入口合同存在，不等于每个外部平台都做过长期压测。

目标架构会进一步强化 Docker 工具隔离、统一租户元数据、结构化 ToolResult、成本中心和更深的端到端线上验证。简历只写当前可验证结果，不把目标图当成已上线事实。

### 9. 这个项目最有技术含量的四个点是什么？

**回答：**

第一是运行内核，把聊天过程提升为有状态、可恢复的 ExecutionRun；第二是证据分层，把大结果从 Provider 上下文移出但保留可追溯引用；第三是评测闭环，不只看退出码，而是验证目标 Case 实际执行并产生硬证据；第四是企业治理，把身份、权限、Skill 发布和交付结果纳入同一运行边界。

这四点相互依赖：没有运行 ID 无法关联证据，没有证据无法可靠回放，没有 Verifier 无法安全发布，没有权限与隔离则不能用于企业场景。

### 10. 项目中最重要的数据合同有哪些？

**回答：**

包括 `ExecutionRunRecord`、`ExecutionCheckpoint`、`ToolResult`、`ToolEvidenceReference`、`DeliveryReceipt`、`RuntimeIdentityContext`、Skill manifest 和 Scorecard。它们共同回答：谁在什么任务中调用了什么工具、结果是什么、证据在哪里、是否交付、从哪里恢复、是否通过发布门。

数据合同都带明确状态或 schema version，并避免只依赖自然语言日志。文本日志仍用于诊断，但状态迁移和 Verifier 不应靠模糊字符串猜测。

### 11. 如何保证架构文档不会和代码脱节？

**回答：**

仓库采用 SPEC/PLAN 耦合规则。项目和长期模块都维护 `SPEC.md` 与 `PLAN.md`，SPEC 必须包含当前架构和目标架构，PLAN 记录完成项、下一步、验收条件和证据。

`docs:gate` 会检查文档存在性、Mermaid 架构章节、脚本和 CI 契约。最新门禁为 141/141 通过。不过文档门禁只能验证结构和部分契约，不能自动证明所有文字都正确，所以重大实现后仍需人工同步 Current Architecture。

### 12. 为什么模型不能成为运行状态的唯一来源？

**回答：**

模型输出是概率性的，而且上下文会被压缩、截断或恢复。如果只让模型“记住做到哪一步”，任务重启后可能重复写文件、重复发送消息，或者遗漏审批节点。

项目把完成步骤、Checkpoint、Approval、Evidence Ref 和 Artifact Path 存进 `ExecutionRunRecord`。恢复时以持久化状态判断已完成节点，模型只负责对当前状态提出下一步，从而把事实状态与生成式推理解耦。

### 13. 为什么没有把所有功能都做成微服务？

**回答：**

项目当前首先解决合同清晰和可验证性，过早微服务化会引入网络一致性、部署和观测成本。local-first 单体内通过接口隔离 Provider、Tool、Store、Surface 和 Benchmark，更适合快速迭代。

真正需要分布式语义的地方，例如 Redis 租约、消息幂等、TaskStore 和 MySQL Evidence，已经建立适配边界。后续拆服务可以围绕这些稳定合同进行，而不是先拆进程再补状态语义。

### 14. 项目如何支持不同模型后端？

**回答：**

Provider 层定义统一 AIService/Provider 合同，当前代码包含 OpenAI 和 Anthropic 适配器。`ConversationRunner` 只依赖统一消息、工具定义和响应结构，不直接依赖某家 SDK。

但“支持两个 Provider”只代表适配和本地合同能力。在线双 Provider 低成本实验在缺少凭证时会标记 `blocked`，不会用 Mock 伪装成线上通过；这是我对实验可信度的控制。

### 15. 如果团队要接入第三个 Provider，你会怎么做？

**回答：**

先实现 Provider Adapter，完成消息角色、工具调用、流式输出、错误码和 Token usage 的归一化；然后加入 provider × tool category × workflow 的合同矩阵，尤其验证 tool call/result 顺序和超长上下文错误。

最后再跑真实低成本 Canary，记录请求次数、输出上限和成本边界。只有本地矩阵和在线样本都通过，才会对外宣称完整支持。

## 二、运行内核、并发与任务恢复

### 16. `AgentSession` 具体负责什么？

**回答：**

`AgentSession` 管理会话级消息、初始化、busy/interrupt、Skill 激活、Context Compressor、SessionTurnLogger、Runtime Identity 和持久化恢复。它还在处理消息时获取 Session lease，并基于平台 message ID 做幂等 claim。

它不负责具体工具业务，也不把平台发送逻辑硬编码进 Runtime；平台通过 ChannelCallbacks 和 ToolExecutionContext 注入。

### 17. `ConversationRunner` 的核心循环是什么？

**回答：**

每轮先根据任务和阶段选择 Provider 可见工具 Schema，检查 Prompt budget，然后请求模型。如果模型返回 tool calls，Runner 顺序执行工具、补齐 tool results、记录指标与证据，再进入下一轮；如果返回最终文本或触发 pause/cancel，则结束。

循环同时受 max turns、成本预算、外部中断、Skill turn budget 和重试上限约束，避免模型无限自循环。

### 18. `ToolManager` 为什么是安全边界？

**回答：**

因为真正产生副作用的是工具，不是模型文本。`ToolManager` 在执行前完成工具名解析、参数 JSON 解析、Surface allowlist 和 RBAC/ABAC 授权；拒绝时直接返回 `blocked/POLICY_DENIED`，不会先执行再记录。

执行后它归一化 `status`、`errorCode`、`retryable`、Artifact、DeliveryReceipt、Sandbox 和 Audit evidence，并把大结果交给 Evidence Recorder。

### 19. ExecutionRun 的状态机是什么？

**回答：**

当前状态包括 `planned`、`running`、`paused`、`succeeded`、`failed`、`cancelled`。`start` 只允许从 planned/paused 进入 running；Checkpoint 和 Approval 会进入 paused；成功、失败和取消是受约束的终态迁移。

状态迁移集中在 `ExecutionRunStore`，非法迁移会抛错，例如 succeeded 之后不能再 fail，从而避免业务代码任意改状态。

### 20. Checkpoint 保存哪些内容？

**回答：**

Checkpoint 包含唯一 ID、递增 sequence、暂停原因、下一个步骤 ID、已完成步骤列表和创建时间。Run 本身还持有 evidence refs、artifact paths、approval 和 failure 信息。

它不是完整聊天快照，而是恢复所需的确定性控制状态；会话上下文由 Session Store 负责。两者分开可以避免把所有历史消息当成工作流状态。

### 21. 如何避免恢复后重复执行已完成节点？

**回答：**

每完成一个步骤就把稳定的 `stepId` 写入 `completedStepIds`，Checkpoint 同时保存已完成集合。恢复执行器根据集合跳过完成节点，而不是依赖模型回忆。

写操作还要求更强的 write contract，包括 `run_node_attempt` 幂等键策略、`resume_safe` 恢复语义和成功前 Verifier。定向实验中 5 轮恢复全部通过，已完成节点重复执行数为 0。

### 22. 10 轮恢复实验具体指什么？

**回答：**

实验拆成 5 轮自然退出探针和 5 轮 Checkpoint-resume 探针，共 10/10 通过。自然退出 P95 为 3818 ms，包含本机 Node/tsx 启动开销；恢复探针验证已完成节点不会再次执行。

因此简历写“10 轮退出及恢复实验”，而不是泛化成生产可用性或线上故障恢复率。

### 23. 为什么自然退出也要单独测试？

**回答：**

测试逻辑通过不等于进程能退出。项目曾出现租约续期定时器和共享 Redis/MySQL 资源让 Node 测试进程无法自然结束的问题；如果依赖 `--test-force-exit`，会掩盖真实资源泄漏。

修复方式包括结束 turn 后 clearInterval、对 lease renewal 调用 `unref()`，并提供 `closeRuntimeResources()` 关闭共享连接。自然退出探针不使用 force-exit，超时就失败。

### 24. Session lease 如何实现并发互斥？

**回答：**

本地后端使用带 token 和 expiresAt 的内存 lease；Redis 后端通过 `SET NX PX` 获取租约，并用校验 token 的 Lua 语义续租和释放，避免一个实例误删另一个实例的租约。

默认 TTL 是 120 秒，运行中按间隔续租。拿不到租约时不会并发写同一 Session，而是返回可观察的忙碌状态。

### 25. 消息幂等和节点幂等有什么区别？

**回答：**

消息幂等处理平台重复投递：用稳定 message/event ID 对 Session 做 claim，默认幂等 TTL 为 24 小时；处理完成后标记 complete，失败时可以释放 claim。

节点幂等处理任务恢复：以 run、node、attempt 形成写操作键，配合 completedStepIds 和 Verifier 防止恢复时重复副作用。前者针对入口至少一次投递，后者针对内部工作流重放。

### 26. 为什么 lease renewal 要 `unref()`？

**回答：**

`setInterval` 默认会保持 Node event loop 存活，即使任务已经结束，进程也可能无法自然退出。`unref()` 表示该定时器不应成为进程存活的唯一原因。

但 `unref()` 不是资源清理替代品，所以 finally 中仍会 clearInterval 并释放 lease。两者分别解决生命周期保障和正常清理。

### 27. 文件回退存储如何处理并发写？

**回答：**

`ExecutionRunStore` 对同一文件维护 mutation queue，在一次临界区内读取、克隆、修改并写回，避免单进程异步操作互相覆盖；结果数量也做上限控制。

这只解决本地单进程/共享模块内的串行化，不等同于跨机器事务。多实例模式应使用 MySQL/Redis 后端，不能把文件回退包装成分布式一致性。

### 28. MySQL 和文件存储谁是权威源？

**回答：**

当状态配置为 MySQL 或 hybrid 且提供 DSN 时，`ExecutionRunStore` 使用 MySQL 作为权威源；文件只作为未配置外部后端时的 local fallback，不做双主合并。

这样避免同一 Run 在两个源之间产生冲突。真正的生产部署还需要数据库迁移、备份、连接池和故障演练，这些不能仅靠代码适配器证明。

### 29. 人工审批如何进入运行状态机？

**回答：**

高风险节点调用 `requestApproval`，Run 从 running 进入 paused，同时生成 pending approval 和 Checkpoint，记录 nodeId、消息、参数摘要、目标节点及已完成步骤。

审批通过后才能重新 start；拒绝则进入 cancelled 并记录原因。审批不是聊天文本约定，而是可查询的结构化状态。

### 30. 如果审批后参数被替换怎么办？

**回答：**

Approval 结构预留 `argsDigest` 和 `targetNodeId`，用于把批准对象绑定到具体参数摘要和目标节点。执行层应在恢复时重新核对摘要，避免“批准 A、执行 B”。

当前简历没有宣称完整审批防篡改系统；这是已有数据合同和受限工作流基础上的安全约束，后续可加入签名、审批版本和强制 digest verifier。

### 31. 工具失败如何分类？

**回答：**

`ToolResultStatus` 包括 `success`、`failure`、`timeout`、`cancelled`、`blocked`，还记录 `errorCode`、`retryable`、`retryCount` 和 `durationMs`。

这样 Provider transcript 中始终有 matching tool result，运行时也能区分业务失败、权限拒绝和超时，而不是所有异常都变成字符串 `Error`。

### 32. 重试策略如何避免无限循环？

**回答：**

Runner 有固定最大重试次数，当前工具重试常量上限为 2，并对 rate limit 或显式 retryable 错误做指数/固定基线等待。受限工作流还可以为工具声明 retryLimit 和 defaultTimeout。

不可重试错误、权限拒绝和非幂等副作用不会盲目重试。达到上限后生成失败结果，让上层决定变更策略或终止。

### 33. 为什么写工具不能直接加入通用工作流？

**回答：**

受限工作流采取显式 opt-in：工具必须声明 `workflow.eligible`。如果有 workspace/external 副作用，还必须声明 requiresApproval、幂等性和 writeContract，包括 Verifier。

缺少元数据默认不允许进入工作流，这比“所有注册工具默认可编排”更安全，也避免升级旧工具时意外扩大权限。

### 34. 如何处理用户中断？

**回答：**

`AgentSession` 维护 interruptRequested，ToolExecutionContext 传递 AbortSignal，Runner 每轮检查 shouldContinue。可取消工具应响应信号并返回 cancelled，而不是留下 dangling tool call。

中断前后的 Session 日志和 Run 状态要可观察；如果任务可恢复则保存上下文和 Checkpoint，而不是简单丢弃内存。

### 35. 如何支持 SubAgent 和任务队列恢复？

**回答：**

SubAgent、EngineerTask 和 CodexJob 统一使用异步 TaskStore 合同，可落到文件或 Redis；任务 claim 带 owner token、heartbeat 和 lease-expiry failover，防止两个实例同时拥有同一活跃任务。

这与 Session 恢复不同：Session 保存对话语境，TaskStore 保存后台任务生命周期。项目用两进程 Redis 测试验证租约排他、消息幂等和冷启动恢复。

## 三、上下文治理与四层证据

### 36. 四层证据系统分别是什么？

**回答：**

Raw Evidence 保存经过脱敏的完整工具结果；Tool Ledger 用 JSONL 记录节点、工具、状态、路径和元数据；Task Canvas 用 Mermaid 表达任务节点关系和进度；Metadata/Identity 负责 Session、Run、Tenant、Workspace、User 等关联字段。

Provider transcript 不再携带完整大结果，而是接收 `ToolEvidenceReference`，包含 nodeId、摘要、raw/ledger/canvas 路径和原始字符数。

### 37. 为什么不直接把工具输出截断？

**回答：**

直接截断能省上下文，但会永久丢失尾部证据，后续无法回答“原始命令到底返回了什么”。四层证据把“Provider 可见内容”和“可审计事实”拆开：模型只看摘要与引用，完整结果仍可通过 `inspect_evidence` 按需取回。

因此压缩不是删除，而是外置加引用；这是长程任务可追溯性的关键。

### 38. 307 次工具调用的 96.0% 是怎么计算的？

**回答：**

定向实验扫描 63 份持久化历史 Session，找到 307 次带 evidence reference 的工具调用。原始工具输出合计 5,152,589 字符，Provider 可见引用合计 207,014 字符，减少 4,945,575 字符，比例为 95.98%。

这是历史本地 Trace 的字符量对比，不是线上 A/B，也不是 Provider 账单 Token。字符指标的价值是可复核、与具体 tokenizer 无关，但不能直接等价为成本下降 96%。

### 39. 为什么简历写“上下文字符量”，而不是 Token？

**回答：**

本次 307 次调用实验直接记录的是原始内容字符数和引用字符数，没有对每家模型使用真实 tokenizer 或读取账单 usage，所以写字符量最严谨。

项目另有 Token estimator 的 Trace-derived A/B，但估算值必须标注 estimated。面试中宁可使用口径更保守、可复算的 96.0% 字符减少，也不把它包装成计费 Token。

### 40. 306/307 具备完整证据关联，缺失的 1 次如何解释？

**回答：**

实验在当前工作区检查 raw、ledger 和 canvas 的可用性，306 次三类关联完整，1 次当前 Artifact 不完整，因此可用率是 99.67%，没有把它四舍五入成 100%。

可能原因包括历史数据生成于旧版本、保留策略清理或文件迁移。正确处理是保留失败样本并做迁移/清理审计，而不是删除样本来得到全绿数字。

### 41. Evidence nodeId 如何生成和使用？

**回答：**

每次被记录的工具调用生成稳定节点标识，Raw、Ledger、Canvas 和 transcript reference 都携带该 nodeId。后续日志、Verifier 和 `inspect_evidence` 可以通过节点把摘要与完整事实关联。

nodeId 解决“文件路径会变化、摘要可能相似”的问题；路径是存储位置，nodeId 才是逻辑关联键。

### 42. Raw Evidence 如何防止泄密？

**回答：**

结果落盘前经过 privacy redaction，授权审计的 args preview 也会对 token、secret、password、key 等字段打码，并限制长度。Evidence Store 还保存 Runtime Identity，读取时检查租户和工作区作用域。

但自动正则脱敏不可能覆盖所有业务敏感信息，因此生产环境还需分类分级、加密、保留期限和 DLP。项目当前证明的是安全基线，不是完整合规认证。

### 43. `inspect_evidence` 如何防止跨租户读取？

**回答：**

Evidence 中保存 tenantId、workspaceId 等身份；读取工具归一化请求身份和证据身份，逐项比较作用域。发现 tenant/workspace 不匹配就拒绝，而不是仅靠路径不可猜测性。

这属于“先授权、后读取”。24 项治理回归覆盖跨租户证据隔离，但该通过率只适用于命名本地 Case。

### 44. Tool Ledger 为什么使用 JSONL？

**回答：**

JSONL 适合 append-only 事件：单行可解析、局部损坏影响较小、便于流式采集和命令行处理，也容易迁移到 MySQL 或日志平台。

Ledger 记录的是工具事实而不是完整会话文本，后续能按 node、run、status 或 identity 建索引。缺点是文件查询效率有限，所以外部化后需要数据库索引。

### 45. Mermaid Task Canvas 有什么实际价值？

**回答：**

Ledger 适合机器查询，但人很难快速理解任务依赖。Canvas 把节点、状态和关系渲染成任务图，方便 Dashboard、复盘和交接时查看“做到哪里、为什么暂停、证据在哪”。

Canvas 不是权威状态源，权威状态仍是 Run/Ledger；它是可重建的可视化投影，避免人工图和真实执行脱节。

### 46. Evidence Reference 进入模型上下文时包含什么？

**回答：**

引用包含 nodeId、精简 summary、Raw/Ledger/Canvas reference path 和原始 contentChars。`ToolResultCompactor` 优先把有 reference 的 ToolResult格式化为引用，而不是再次注入完整结果。

如果模型需要细节，可以调用 `inspect_evidence` 定向读取。这形成“先摘要、后按需展开”的检索模式。

### 47. 如何避免模型反复读取同一证据？

**回答：**

节点 ID 和摘要留在 working trace，使模型能判断证据已存在；结构化记忆层还会保留任务摘要、文件摘要和确认决策，避免把同一事实当未知信息。

不过“重复读文件从 60 降到 0”来自特定记忆依赖实验，不适合泛化到所有任务。本版简历没有使用这个数字，采用可解释性更强的 307 次真实调用字符实验。

### 48. Context Compressor 的设计原则是什么？

**回答：**

压缩时必须优先保留当前任务、用户硬约束、最近交互、工具调用闭环和关键 Artifact 状态。不能只按消息时间截断，否则可能留下 tool result 却删掉对应 tool call，导致 Provider transcript 非法。

Runner 先进行语义/结构化压缩，仍超预算时再执行 hard trim，并按 transcript group 处理相关消息。

### 49. 如何保证压缩后 tool call/result 仍合法？

**回答：**

Runner 会把 transcript 按关联组处理，并运行 sanitize/normalize：每个 assistant tool call 必须有匹配 tool result；异常、超时和取消也会生成合成结果。不能完整保留的组整体压缩或移除。

这是硬合同，不依赖模型自行修复。Provider-specific 的 block order 也有独立回归测试。

### 50. 动态 Tool Schema 是怎么工作的？

**回答：**

执行器保留完整注册工具集合，但发给 Provider 的定义根据 Surface、角色、Skill、任务关键词和当前阶段做保守选择。目标是减少无关 Schema 占用，同时不能因为选择过激导致需要的工具消失。

不确定任务使用安全 fallback；实验也保留 unchanged case，不能为了追求压缩百分比强行删工具。

### 51. 动态 Schema 和权限控制有什么区别？

**回答：**

动态 Schema 是上下文优化：决定模型“看到哪些候选工具”；权限控制是执行安全：即使模型构造出未展示的工具调用，ToolManager 仍要进行 allowlist 和 RBAC/ABAC 校验。

前者不能充当安全边界，后者不能替代 Prompt 优化。两层分开可以防止把“没有告诉模型”误认为“模型绝对不能执行”。

### 52. 证据系统会带来哪些成本？

**回答：**

主要是磁盘/数据库写放大、索引维护、脱敏计算和保留策略复杂度。大输出外置减少 Provider 上下文，却会增加 Evidence Store 容量。

因此项目提供 retention cleanup、MySQL 持久化路径和 raw/reference/saved 指标。实际部署应按租户配置保留期限，对大对象做压缩或对象存储，并监控证据写失败。

## 四、评测、回放与发布门禁

### 53. 为什么设计 `trace -> episode -> case -> replay -> verifier -> scorecard`？

**回答：**

Trace 是原始运行事实，通常过长且含隐私；Episode 切出单一任务；Case 对 Episode 脱敏并补齐 fixture 与期望；Replay 重新执行；Verifier 判断硬合同或领域结果；Scorecard 聚合并供 Release Gate 使用。

每层职责不同，避免直接拿日志做测试，也避免测试用例失去真实失败来源。

### 54. Session、Episode、Turn、Tool Call 有什么区别？

**回答：**

Session 是会话和日志边界，可能包含多个任务；Episode 是可独立评测的任务边界；Turn 是一次用户到助手的交互；Tool Call 是 Turn 内的一次执行动作。

Catalog 约定通常 `1 episode -> 1 case`。如果把 Session 直接当 Case，会导致用例过长、失败归因不清。

### 55. Case 有哪几种来源？

**回答：**

三类：trace-derived Case 验证真实历史场景是否改善；requirement-driven Case 验证新需求；contract/invariant Case 验证工具闭环、脱敏、Artifact 和恢复等不可破坏的底层契约。

发布门优先接入便宜且确定的 contract Case，质量型或主观任务再增加领域 Verifier、LLM Judge 或人工抽样。

### 56. 什么是 fresh trace？

**回答：**

Replay 不能复用历史运行的旧结论，而要在当前候选代码上重新产生 trace。Verifier 检查 fresh trace 的事件、Artifact 和结果，从而判断修改后的系统真实行为。

否则“历史 Case 通过”可能只是读取了旧 Scorecard，无法证明当前版本没有回归。

### 57. 为什么退出码为 0 仍可能是假通过？

**回答：**

Node test runner 在 name pattern 没命中目标测试时，可能仍以文件级通过结束，输出 exit code 0 和 aggregate `pass 1`，但实际目标测试 marker 为 0。

定向实验专门注入未命中 selector，复现了这一现象。它说明只看进程状态和汇总数字不足以证明命名 Case 执行。

### 58. 你如何修复评测假通过？

**回答：**

Verifier 从“exit code + pass summary”升级为同时校验目标测试标题的真实执行 marker。每个 Catalog entry 都必须找到对应执行标记；负对照应满足原始进程成功但硬 Verifier 失败。

最终负对照 1/1 被拦截，修正两个过期测试名称后，10/10 故障 Case 和 8/8 高风险路径通过。

### 59. 为什么负对照比全部通过更有说服力？

**回答：**

如果评测系统从未面对一个应该失败的样本，无法证明 Verifier 有区分能力；它可能永远返回 pass。负对照明确制造“进程看似成功但目标未执行”的样本，验证门禁能够拒绝。

这相当于测试测试系统本身，避免绿色 Scorecard 只是统计幻觉。

### 60. 10 类故障注入覆盖什么思路？

**回答：**

故障目录围绕运行不变量设计，包括超时/取消、重试耗尽、恢复、消息与租约、证据关联、工作区漂移等命名路径。每个 Probe 绑定具体测试标题和执行证据。

简历只写 10/10 命名故障注入，不说“覆盖所有故障”。生产仍需网络分区、数据库主从切换、磁盘满等更复杂 Chaos 实验。

### 61. 8 类高风险路径为什么单独验证？

**回答：**

高风险路径跨越多个模块且有副作用，包括文件变更与 Artifact、Shell 安全、DeliveryReceipt、Skill Runtime、SubAgent resume、Approval recovery、Evidence reference 和 Verifier Scorecard。

单元测试通过不能证明这些组合边界正确，所以用端到端或集成路径单独运行，并要求命名 Probe 实际执行。

### 62. Scorecard 应包含哪些信息？

**回答：**

至少包含 run id、时间、Case 明细、通过/失败、Verifier 证据、分子分母、输入来源和 claim boundary。失败样本必须保留，不能只输出总分。

对于效率指标还应记录 baseline、candidate、差值和是否为估算；对于 blocked 的在线实验要记录缺少凭证或审批，而不是写成 pass。

### 63. Release Gate 如何使用 Scorecard？

**回答：**

Release Gate 按 lane 执行文档、构建、合同、回放、记忆审计和基线比较。硬合同失败直接 block；非阻断质量指标可先观察，再逐步提升为门禁。

项目有 Quick、Full、Nightly 和基线文件，CI/Release workflow 会运行对应脚本并上传报告。最新文档架构检查为 141/141。

### 64. Quick、Full、Nightly 应如何分层？

**回答：**

Quick 面向 PR，要求便宜、确定、快速，覆盖核心合同；Full 面向主分支或发布前，覆盖更多集成和历史 Case；Nightly 可以运行耗时、重复、稳定性和更大样本实验。

分层的目的不是减少质量，而是把反馈速度和覆盖深度平衡，避免所有 PR 都等待重型 Agent 评测。

### 65. 如何处理 flaky Case？

**回答：**

先区分模型随机性、外部依赖抖动和测试本身不确定。硬合同尽量使用确定性 Provider/fixture；随机任务固定输入、记录 seed/模型版本并重复 3–5 轮，报告均值、标准差和失败分布。

不能简单重跑到绿。重复实验中稳定指标三轮标准差为 0，说明当时本地确定性套件稳定，但不代表在线模型也会零方差。

### 66. 为什么不完全依赖 LLM-as-Judge？

**回答：**

工具闭环、文件是否存在、hash、状态迁移、权限拒绝等可以程序化判断，使用 LLM Judge 反而更贵且不稳定。项目优先 hard verifier，再对开放式质量使用领域 Judge 或人工评审。

LLM Judge 也需要版本、Prompt、温度和偏差校准，不能作为所有发布问题的唯一裁判。

### 67. 如何防止 Benchmark 被“刷分”？

**回答：**

保留 trace-derived 与 hidden/negative Case，Verifier 检查结构化证据而不是关键词；失败 Scorecard 不覆盖；基线更新走独立脚本和人工审查。

同时区分用于开发的 requirement Case 和用于泛化验证的历史/线上样本，不能根据失败结果反复改 fixture 直到通过。

### 68. 当前评测体系的局限是什么？

**回答：**

当前强项是本地合同、故障恢复和高风险路径；弱项是生产真实流量、在线双 Provider 样本规模和长期质量趋势。部分历史数据来自本地 Session，外部依赖实验在无凭证时会 blocked。

所以项目已经形成产品级闭环基础，但不能宣称完成所有线上评测或生产 SLA 验证。

## 五、企业身份、安全与治理

### 69. Runtime Identity 包含哪些维度？

**回答：**

核心字段包括 tenantId、workspaceId、userId、agentId、sessionId、taskId、runId 和 roleName。不同 Surface 在入口处创建身份，沿 AgentSession、ToolExecutionContext、Evidence、Memory、Cost 和 Audit 传播。

身份不是只写日志，而是权限判断和跨租户隔离的输入。

### 70. 为什么身份必须在入口处生成？

**回答：**

入口最清楚平台用户、会话和工作区映射。如果到 Tool 层才从字符串猜身份，容易丢字段或被 Prompt 伪造。

飞书、微信、Dashboard/Electron 等入口通过统一 helper 构建 Runtime Identity，内部模块只接受结构化上下文，并在缺省本地模式使用明确的 `local` 身份。

### 71. RBAC 和 ABAC 在项目中如何结合？

**回答：**

RBAC 按 tenant、user、role 配置工具 allow/deny、继承和 default policy；ABAC 再根据 resource type、action、sensitivity、path pattern 和是否在 workspace 内判断具体资源。

例如某角色可以使用 read_file，但 ABAC 仍能拒绝读取 workspace 外或 secret 类路径。显式 deny 优先，用户 disabled 也直接拒绝。

### 72. 工具授权的决策优先级是什么？

**回答：**

先读取持久化 tenant policy，处理用户禁用、global/tenant/role/user deny、资源规则、allowlist 和 default-deny；若没有命中，再考虑环境变量 denylist/allowlist；最终才是 default allow。

所有决策生成 `ToolAuditEvidence`，包括 policyId、risk、resource scope、脱敏参数摘要和身份。

### 73. 为什么强调 deny-before-side-effect？

**回答：**

如果先执行工具再记录拒绝，文件、命令或外部消息已经产生不可逆副作用。`ToolManager` 把 authorize 放在 `tool.execute` 前，拒绝直接返回 blocked result。

治理回归会用副作用计数器证明被拒绝工具没有被调用，而不是只检查响应里出现“拒绝”二字。

### 74. 如何对工具做风险分级？

**回答：**

当前基线将 shell、写/改文件、send_file 和 skill 视为高风险；读文件、inspect_evidence、grep/glob 和 spawn_subagent 为中风险；其余默认低风险。

风险等级进入审计证据，便于策略、审批和告警。它是工程基线，不是最终企业分类，实际部署应按业务资源和数据敏感度扩展。

### 75. 审计日志如何避免泄露凭证？

**回答：**

参数摘要只保留必要的字符串、数值和布尔值，长度受限；键名命中 token、secret、password、key 时替换为 `[redacted]`，复杂对象只记 `[object]`。

日志和 Evidence 还经过通用隐私脱敏。需要强调的是，脱敏属于纵深防御，最敏感凭证仍不应作为工具参数或 URL 进入系统。

### 76. Dashboard 如何做鉴权？

**回答：**

非 loopback 绑定需要配置 Dashboard auth token，API 对请求做 token 校验；安全回归覆盖未授权访问和配置边界。前端不应把 token 长期放在 localStorage，也不通过 URL query 传递，避免 XSS 和访问日志泄漏。

本地 loopback 的便利模式和远程部署的安全模式要区分，不能把 localhost 默认配置原样暴露到公网。

### 77. 为什么 URL token 风险很大？

**回答：**

URL 会进入浏览器历史、代理日志、Referer、截图和监控系统，泄漏面比 Authorization header 大。即使使用 HTTPS，服务端和中间件仍可能记录完整 URL。

因此应使用 Header 或安全 Cookie，并缩短有效期、支持轮换；前端渲染还要防 XSS，否则任何可读 token 都可能被窃取。

### 78. 项目如何处理 XSS？

**回答：**

原则是用户输入和日志默认按文本渲染，避免直接拼接 `innerHTML`；必须展示富文本时使用可信解析与白名单清洗。Dashboard API 也不能把远程 Skill 描述当可信 HTML。

安全回归应覆盖脚本标签、事件属性、javascript URL 等载荷，同时检查 token 不在 URL 和持久化浏览器存储中。

### 79. 远程 Skill 为什么要“收紧展示/安装”？

**回答：**

Skill 本质是会影响模型行为和工具使用的指令资产，远程内容可能包含 Prompt injection、恶意工具建议或路径逃逸。仅展示一段描述也可能诱导用户误信，安装则会改变本地执行策略。

因此远程 Skill 默认不能静默安装，要显示来源、版本、Owner、权限提示和评测状态；安装需显式操作，entry 不能逃出包目录，发布还需 Scorecard。

### 80. 跨租户隔离只靠数据库 where 条件够吗？

**回答：**

不够。项目在数据中持久化 Runtime Identity，读取 Evidence/Memory 时再次执行 scope assertion，工具授权也根据 tenant/workspace 判断。数据库过滤、应用层断言和审计应形成纵深防御。

生产还需要数据库账号隔离、行级策略或独立库、对象存储前缀权限以及跨租户攻击测试。

### 81. Docker Tool Sandbox 的边界是什么？

**回答：**

工具可在 Docker 中以受限 workspace mount、network、CPU、memory 和 timeout 执行，并记录 Sandbox Evidence，例如镜像、挂载模式、网络和退出码。

Sandbox 是企业目标架构中的重要能力，已有实现和测试基线，但不能等同于经过完整容器逃逸评估。镜像供应链、seccomp、rootless 和宿主机隔离仍需继续加固。

### 82. 成本治理如何进入运行时？

**回答：**

Runner 记录 provider、model、prompt/completion usage、turn、role、skill 和 identity 等 Cost Event，并在调用前后评估 tenant/task 预算策略。策略可 warn 或 block，告警通过通道异步交付。

估算 Token 与 Provider 实际 usage 分开记录，避免把 estimator 当账单。成本中心的目标是解释“钱花在哪里、哪个 Skill 产生收益”，而不仅是一个总 Token 数。

### 83. 24/24 企业治理回归具体证明什么？

**回答：**

它覆盖四类入口合同，以及 Runtime Identity、RBAC/ABAC、拒绝前置、审计脱敏、Dashboard 鉴权、远程 Skill 限制、Skill 测评/发布/回滚、DeliveryReceipt 和跨租户 Evidence 隔离。

它证明命名的本地合同全部通过，不证明外部平台 uptime、并发吞吐、合规认证或所有攻击面，因此简历使用“24 项治理回归”这一受限表述。

### 84. 如果出现权限系统故障，默认放行还是拒绝？

**回答：**

对明确配置的企业策略和高风险路径应 fail closed：策略文件无效、用户 disabled、资源规则拒绝或审批缺失时不执行副作用。对于未配置策略的本地开发模式，当前保留 default allow 兼容性。

生产部署应通过配置门禁要求 tenant policy 存在并使用 default-deny，不能依赖开发默认值。

## 六、Skill Factory、企业入口与交付

### 85. Skill 和 Tool 的区别是什么？

**回答：**

Tool 是有参数和副作用边界的可执行能力；Skill 是领域工作流、策略和 SOP 指令，告诉 Agent 如何组合工具。Skill 不能绕过 Tool authorization，也不拥有 Runtime 状态。

这种分离让业务经验可以版本化，而文件写入、Shell 和发送仍由统一安全边界控制。

### 86. Skill Factory 解决什么问题？

**回答：**

普通 `SKILL.md` 缺少 Owner、版本、可见范围、评测、发布状态和回滚记录。Skill Factory 在既有 SkillManager 上增加 Registry、manifest audit、Eval、Release pointer、Metrics 和 Improvement draft。

目标是把团队 SOP 从“散落 Prompt”变成可登记、可测评、可发布、可回滚、可观测的资产。

### 87. Skill manifest 包含哪些关键字段？

**回答：**

包括 schema version、id、name、version、scope、tenantId、owner、visibility、status、tags、entry 和 toolPolicy hints。tenant scope 必须声明 tenantId，entry 不能逃出包目录。

旧 Skill 没有 manifest 时仍以 legacy 状态进入 Registry，保证兼容，但不能自动获得 production-ready 身份。

### 88. Skill 发布门如何工作？

**回答：**

发布前 Registry 校验 package，Eval Runner 生成 Scorecard；默认只有通过评测的版本才能 publish，发布后更新 active version pointer 并写 metric event。强制发布必须是显式 operator 行为，不能静默绕门。

需要说明：manifest 的 toolPolicy 是评测与治理元数据，运行时硬授权仍由 RBAC/ABAC 负责。

### 89. Skill 回滚是重新复制文件吗？

**回答：**

不是简单覆盖文件。Release state 维护每个 Skill 的版本记录和 active pointer，rollback 将 active version 指向已存在的目标版本，同时记录 release event。

这样能保留历史与审计，不会因为覆盖目录丢失“从哪个版本回到哪个版本”的信息。

### 90. 自动 Skill 改进如何避免自我污染？

**回答：**

失败 Scorecard 和 review notes 只生成 improvement draft，不直接发布；Draft 仍需重新评测、审批和发布。运行指标是改进输入，不是自动上线授权。

同样，协作任务记忆在确认样本不足时保持自动写入关闭，体现“先证明价值，再扩大自动化”的治理原则。

### 91. 四类入口如何共用同一 Runtime？

**回答：**

入口负责把平台消息转换为统一 Session key、ChannelCallbacks、Surface 和 Runtime Identity，再交给 MessageSessionManager/AgentSession。回复文本和文件通过回调注入，而不是 Runtime 直接依赖飞书或微信 SDK。

Dashboard 和 Electron 共享服务 API，Electron 更像桌面壳；这种结构减少不同入口各自实现一套 Agent loop。

### 92. DeliveryReceipt 解决什么问题？

**回答：**

过去工具返回“发送成功”只是文本，无法追溯具体文件。`DeliveryReceipt` 记录 receiptId、类型、状态、surface、chatId、attemptedAt，以及文件名、大小、SHA-256 或错误码。

它让 Verifier 能证明发生过哪次交付尝试，并把交付与 ToolResult、Session log 和 Run 关联。

### 93. `accepted` 是否代表用户收到并打开文件？

**回答：**

不代表。代码合同明确：`accepted` 只表示配置的 Surface callback 接受了交付，最多证明平台适配层没有立即报错；它不是用户打开、下载或业务确认。

如果要证明最终送达，需要平台 message ID、服务端 delivery status、用户 read receipt 或业务确认事件，应该设计新的状态而不是扩大 accepted 的语义。

### 94. 如何验证文件交付内容没有被替换？

**回答：**

文件 Receipt 记录 fileSizeBytes 和 SHA-256，Verifier 可以对 Artifact 重新计算 hash 并核对。Run 同时保存 artifact path 和 evidence refs，形成“执行节点—文件—回执”关联。

Hash 证明内容一致，不证明文件无恶意，也不证明收件人身份正确；仍需恶意文件扫描和目标授权。

## 七、实验数据、项目难点与高阶追问

### 95. 你认为简历中最可信的一个数据是什么？为什么？

**回答：**

我会选 307 次工具调用的字符实验，因为它来自 63 份持久化历史 Session，分子分母和原始/引用字符数都能从 Scorecard 复核，而且保留了 1 个 Artifact 不完整样本。

它不是人为构造的 100% 指标，也明确说明不是计费 Token，因此既能体现效果，也经得住口径追问。

### 96. 为什么有多个 100% 结果，如何避免让面试官觉得“刷数据”？

**回答：**

所有 100% 都必须带分母和实验边界，例如恢复 10/10、高风险 8/8、治理 24/24；这些是命名合同回归，不是总体线上成功率。更重要的是报告保留了 306/307 和早期失败运行，没有只展示完美结果。

面试中我会先讲 Case 如何选、Verifier 如何证明实际执行，再讲通过率；如果只报 100%，数据几乎没有解释力。

### 97. 项目中最典型的一次失败和修复是什么？

**回答：**

最典型的是评测假通过：首次定向运行显示 18/18，但进一步检查发现 Node 在测试名未命中时仍可能 exit 0、summary pass 1。我们加入负对照，并要求真实测试标题 marker，随后旧测试名被正确判失败；修正 Catalog 后才得到最终 18/18。

这次经历说明评测系统也需要被测试。真正的闭环不是“跑绿”，而是能发现自己的盲点。

### 98. 如果重新设计一次，你会优先改什么？

**回答：**

我会更早统一 Runtime Event schema 和外部状态接口，减少早期文本日志和文件格式的迁移成本；同时从第一天就为每个 Benchmark entry 保存稳定 case ID，而不是依赖易变化的测试标题。

另外会提前建设线上小流量 Canary 和故障注入环境，让本地合同结果更快连接到真实 Provider、网络和数据库行为。

### 99. 这个项目距离真正企业上线还缺什么？

**回答：**

需要完成生产环境容量与稳定性验证、在线双 Provider 样本、数据库备份恢复和网络分区演练、容器安全加固、密钥管理、监控告警、合规审计及灰度回滚。四入口也需要各自的真实平台 SLA 和权限审核。

当前可以说“具备企业级治理架构与本地回归基线”，不能说“已经没有问题、达到所有生产上线标准”。

### 100. 如果面试官质疑这是个人项目、缺少真实业务价值，你怎么回答？

**回答：**

我不会用虚构 DAU 或线上收入回应，而是展示工程证据：63 份历史 Session、307 次真实工具调用的压缩结果；ExecutionRun/Checkpoint 的恢复实验；负对照发现评测假通过；以及 24 项治理合同。它们证明系统针对真实执行痛点做了可复现实验。

同时承认样本来自本地协作和历史 Trace，尚不能替代企业生产流量。项目价值在于建立了从 Runtime、Evidence、Replay 到 Release 的完整工程方法，并清楚知道下一步需要哪些线上证据，而不是把 Demo 包装成成熟商业平台。

## 面试表达建议

回答每道题时可使用统一结构：

1. **问题背景**：传统方案为什么不够。
2. **关键设计**：自己做了什么取舍，边界在哪里。
3. **实现证据**：指出具体合同、状态或模块。
4. **实验结果**：给出带分母的数据。
5. **限制与下一步**：说明什么尚未被当前数据证明。

建议重点熟练掌握第 1、5、21、24、38、48、57、58、71、83、92、97、99、100 题。这些题最容易形成连续追问，也最能体现项目不是简单的 Agent API 封装。

## 事实依据索引

- 项目总体边界：`docs/SPEC.md`、`docs/PLAN.md`
- Harness 设计：`docs/harness/SPEC.md`、`src/core/agent-session.ts`、`src/core/conversation-runner.ts`
- 运行恢复：`src/core/execution-run-store.ts`、`src/utils/session-store.ts`
- 工具合同：`src/types/tool.ts`、`src/tools/tool-manager.ts`
- 证据分层：`docs/state-evidence/SPEC.md`、`src/utils/task-evidence-recorder.ts`、`src/utils/evidence-store.ts`
- 权限治理：`src/tools/authorization/tool-authorization.ts`、`src/tools/authorization/tool-policy-store.ts`
- Skill Factory：`docs/skills/SPEC.md`、`src/skills/skill-registry.ts`、`src/skills/skill-release-manager.ts`
- 定向实验：`scripts/resume-highlight-benchmark.ts`
- 最终报告：`data/resume-highlight/resume-highlight-2026-07-26-hardened-final/report.md`
- 最终 Scorecard：`data/resume-highlight/resume-highlight-2026-07-26-hardened-final/scorecard.json`
