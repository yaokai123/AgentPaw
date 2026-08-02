# XiaoBa Agent 项目简历优化稿

## 简历定位调整

这版不再把重点放在“我用了 TypeScript、Node、Electron、Redis、MySQL”这种技术栈堆砌，也不再把 Runtime 层、协作层、Role/Skill 层写成模块清单。那些能力是 Agent 项目的基础设施，能说明项目完整，但很难说明你水平高。

更值得突出的主线是：

- **证据系统**：把长程 Agent 工作中的工具输出、失败原因、产物、审计、上下文节点沉淀为可检索证据，而不是让模型靠一次性上下文硬记。
- **评测与回放**：把真实任务执行轨迹转成可复用 replay case，通过 verifier/scorecard 长期回归，接近 AI 开发里的“案例驱动”和“最小改动验证”原则。
- **垂类专家沉淀**：项目不去和 Codex 这类通用 Coding Agent 正面竞争，而是把企业 IM、行业角色、Skill Factory 和知识沉淀结合起来，走“垂直领域专家 Agent”路线。
- **产品可用性**：真实接入飞书/微信/Dashboard/桌面端，解决“开发出来到底能不能被人用”的问题，而不是只停留在本地 demo。

## 前两张图能力点与项目对应

| 图中能力点 | 项目中是否有对应亮点 | 建议表述 |
| --- | --- | --- |
| Agent Harness + Rules/Hooks 控制 | 有，但不建议作为简历第一亮点。它是底座，应该服务于证据、评测和治理。 | 可以简写为“设计 Agent Harness 执行底座，统一管理状态机、工具闭环和安全边界”。 |
| Reflexion / 反思记忆 | 有对应机制：SWE-bench 连续失败反思门、长期记忆、ContextCompressor、Evidence Ledger。 | 重点写“失败证据沉淀 + 反思纠偏”，不要写未经验证的复发率数字。 |
| 信息压缩 / 上下文治理 | 有强对应：工具结果外置、摘要引用、动态工具 schema、token/cost 事件。 | 写成“把上下文从堆日志改成证据引用和任务摘要”，比单纯写 token 节省更有价值。 |
| PreToolUse/PostToolUse Hooks | 有强对应：工具授权、ABAC、审计、沙箱、成本、证据记录。 | 放在安全治理或企业落地里写，不要单独堆“10+ hooks”。 |
| MCTS 剪枝 | 没有真正实现 MCTS。项目有动态工具 schema 和 Skill 按需加载。 | 不写 MCTS。可写“任务感知工具裁剪，减少无关能力进入模型上下文”。 |
| Skill 能力封装 | 有，但别写成套路化 Role/Skill 分层。 | 写成“Skill Factory 让垂类专家知识可测评、可发布、可回滚、可复用”。 |

## 推荐项目名称

如果要把项目名从 `XiaoBa-CLI` 改成更符合内容的展示名，建议使用：

**XiaoBa AgentOS**

原因：

- `CLI` 已经无法覆盖当前项目能力，项目已经包含 IM、Dashboard、Electron、评测、治理和企业状态后端。
- `AgentOS` 能表达“AI 同事运行时 + 控制台 + 证据系统 + Skill 工厂”的整体感。
- 保留命令行品牌 `xiaoba`，不会影响已有使用习惯。

简历和 README 中可以写成：

**XiaoBa AgentOS | 企业 AI 同事运行时与评测治理平台**

## 简历项目经历

**XiaoBa AgentOS | 企业 AI 同事运行时与评测治理平台**　　　　　　　　　**2026.01 - 至今**

- **设计并落地 Agent 证据系统**：针对长程编码、评审和企业 IM 任务中上下文膨胀、工具输出丢失、失败原因不可追踪的问题，构建 raw evidence、tool ledger、Mermaid task canvas、metadata 四层证据结构；完整工具结果落外部存储，模型上下文仅保留节点 ID、摘要和引用路径，使 Agent 能先读轻量证据再按需下钻，降低长任务中“反复搜索、重复读取、凭记忆决策”的概率。
- **构建产品级评测与回放体系**：将真实 Agent 执行链路抽象为 trace -> episode -> case -> replay -> verifier -> scorecard，通过历史轨迹生成最小可复现任务案例，重新驱动当前 runtime 生成 fresh trace 并做回归评分；该机制把一次性 demo 变成可长期验证的案例库，符合 AI 开发中“任务驱动、最小改动、证据验收”的工程原则。
- **强化强推理任务的失败纠偏能力**：围绕 SWE-bench / Coding Agent 场景增加 Repo Map、框架化验证指南、阶段化工具限制和连续失败反思门；当模型多次 shell 验证失败时，强制进入策略复盘而不是继续盲目编辑，配合官方结果反馈和候选补丁 review，提升复杂代码任务的可诊断性与迭代效率。
- **落地企业 IM 可用闭环**：项目定位不是与 Codex 等通用 Coding Agent 直接竞争，而是基于飞书、微信、Dashboard、桌面端等真实入口，把 Agent 能力接到企业工作流中；通过 Issue Tracker、任务活动流、Agent 工位卡、真实飞书 canary 和可视化控制台验证“能被业务人员使用、能被运维观测、能被管理者治理”。
- **建设垂类专家能力沉淀路线**：通过 Skill Factory 将行业经验和团队 SOP 从零散 prompt 升级为可登记、可测评、可发布、可回滚、可观测的 Skill 资产；支持围绕工程、评审、巡检、研究等方向沉淀垂类专家能力，解决通用 Coding Agent 难以承载企业私有流程和行业知识的问题。
- **补齐企业级治理与成本感知**：接入租户/工作区/用户身份贯穿、RBAC/ABAC 工具授权、审计查询、成本中心、token/轮次/模型成本统计、预算阈值和异常告警；使 Agent 从“能调用工具”升级为“能被限制边界、能被追责、能被核算成本”的生产系统。

## LaTeX 简历可直接粘贴版本

```latex
\sectiontag{代表项目}

\projhead{XiaoBa AgentOS：企业 AI 同事运行时与评测治理平台 \textnormal{｜开源地址：\href{https://github.com/yaokai123/XiaoBa-CLI}{yaokai123/XiaoBa-CLI}}}{2026 年 1 月 -- 至今}
\begin{itemize}
  \item \textbf{技术栈：} TypeScript、Node.js、Electron、Express、Redis、MySQL、Docker、Python、Feishu/Lark SDK、OpenAI/Anthropic Compatible API。
  \item \textbf{Agent Harness 与证据系统：} 设计 `AgentSession -> ConversationRunner -> ToolManager` 执行链路，统一管理多轮状态机、工具调用闭环、异常恢复与用户可见交付；进一步构建 raw evidence / tool ledger / task canvas / metadata 四层证据结构，将完整工具输出外置持久化，模型上下文仅保留摘要、节点 ID 和引用路径，提升长程编码与评审任务的可追踪性和上下文可控性。
  \item \textbf{评测回放与强推理纠错：} 构建 trace$\rightarrow$episode$\rightarrow$case$\rightarrow$replay$\rightarrow$verifier$\rightarrow$scorecard 的产品级评测链路，把真实执行轨迹转化为最小可复现案例；面向 SWE-bench / Coding Agent 场景加入 Repo Map、框架验证指南、阶段工具限制和连续失败反思门，减少复杂仓库任务中的盲目搜索、重复试错和无效编辑。
  \item \textbf{企业落地与垂类 Skill 沉淀：} 打通飞书、微信、Dashboard、Electron 等真实入口，建设租户策略、工具授权审计、成本中心、Issue Tracker、Agent 工位卡与 Skill Factory；项目定位不是复刻 Codex，而是将企业 SOP、行业知识和历史案例沉淀为可测评、可发布、可回滚的垂类专家 Skill 资产。
  \item \textbf{量化成果：} 仓库内已沉淀 21 个 product benchmark cases、4 个 Skill Eval 基础文件、8 类内置 Agent 角色、96 个测试文件和 63 条 npm 工程脚本；release gate 报告记录 8/8 步骤通过、docs gate 126/126 checks 通过；Redis staging 使用 4 个 worker 完成 12/12 个任务，dead-letter=0、stranded=0；真实飞书 WebSocket P2P canary 完成 6/6 检查。
\end{itemize}
```

## 中文简历正文版本

**XiaoBa AgentOS：企业 AI 同事运行时与评测治理平台｜开源地址：[yaokai123/XiaoBa-CLI](https://github.com/yaokai123/XiaoBa-CLI)**　　　　　**2026.01 - 至今**

- **技术栈：** TypeScript、Node.js、Electron、Express、Redis、MySQL、Docker、Python、Feishu/Lark SDK、OpenAI/Anthropic Compatible API。
- **Agent Harness 与证据系统：** 设计 `AgentSession -> ConversationRunner -> ToolManager` 执行链路，统一管理多轮状态机、工具调用闭环、异常恢复与用户可见交付；构建 raw evidence / tool ledger / task canvas / metadata 四层证据结构，将完整工具输出外置持久化，模型上下文仅保留摘要、节点 ID 和引用路径，提升长程编码与评审任务的可追踪性。
- **评测回放与强推理纠错：** 构建 trace -> episode -> case -> replay -> verifier -> scorecard 的产品级评测链路，把真实执行轨迹转化为最小可复现案例；面向 SWE-bench / Coding Agent 场景加入 Repo Map、框架验证指南、阶段工具限制和连续失败反思门，减少复杂仓库任务中的盲目搜索和无效编辑。
- **企业落地与垂类 Skill 沉淀：** 打通飞书、微信、Dashboard、Electron 等真实入口，建设租户策略、工具授权审计、成本中心、Issue Tracker、Agent 工位卡与 Skill Factory；项目定位不是复刻 Codex，而是将企业 SOP、行业知识和历史案例沉淀为可测评、可发布、可回滚的垂类专家 Skill 资产。
- **量化成果：** 仓库已沉淀 21 个 product benchmark cases、4 个 Skill Eval 基础文件、8 类内置 Agent 角色、96 个测试文件和 63 条 npm 工程脚本；release gate 报告记录 8/8 步骤通过、docs gate 126/126 checks 通过；Redis staging 使用 4 个 worker 完成 12/12 个任务，dead-letter=0、stranded=0；真实飞书 WebSocket P2P canary 完成 6/6 检查。

## 数据来源

- Product benchmark cases：`benchmarks/product/cases`，当前 21 个 case 文件。
- Skill Eval 基础文件：`benchmarks/skills`，当前 4 个基础文件。
- 内置 Agent 角色：`roles`，当前 8 类角色。
- 测试文件：`tests`，当前 96 个测试文件。
- 工程脚本：`package.json`，当前 63 条 npm scripts。
- Release gate：`data/release-gates/2026-06-11T03-37-18-726Z.json`，`summary.passedSteps=8/8`，`docs_gate.checks=126`。
- Redis staging：`data/staging/engineer-task/staging-2026-06-11T02-45-10-636Z-b28177e2/report.json`，`taskCount=12`，`workerCount=4`，`completed=12`，`deadLetter=0`，`stranded=0`。
- Feishu canary：`data/canary/channels/feishu-2026-06-11T07-44-08-021Z-97c1f8b8/report.json`，6 项检查全部通过，`chatType=p2p`。

## 面试讲法

可以这样讲：

> 我这个项目不是想再造一个 Codex。Codex 这类通用 Coding Agent 已经很强，直接竞争没有意义。所以 XiaoBa 的切入点是企业里的垂类 Agent：把飞书、微信、Dashboard、任务流、Skill Factory、证据系统和评测回放连起来，让企业能把自己的 SOP、行业经验和历史案例沉淀成可复用的专家能力。
>
> 技术上我最重视的是证据系统和评测回放。Agent 长程任务失败，很多时候不是模型完全不会，而是上下文被日志撑爆、工具结果无法追溯、失败经验没有沉淀。我把工具原始结果、摘要 ledger、任务画布和轻量 metadata 分层存储，让模型上下文只带必要摘要，需要时再下钻证据。然后把真实执行 trace 抽成 replay case，用 verifier 和 scorecard 做长期回归，这样项目就不再是套一个聊天壳，而是有持续评测和持续改进能力的 Agent 工程系统。

## 不建议写法

- 不建议把项目第一句话写成“基于 TypeScript、Node、Electron、Redis、MySQL 实现……”，技术栈可以放在末尾或不写。
- 不建议把 Runtime 层、协作层、Role/Skill 层写成长段模块介绍，这些更像基础结构，面试区分度不高。
- 不建议写“和 Codex 竞争”或“替代 Codex”，更好的定位是“面向企业垂类场景的 Agent 运行、治理、评测和知识沉淀平台”。
- 不建议使用没有固定实验报告支撑的通过率、复发率、token 下降百分比。可以讲机制和验证路径，数字必须绑定具体 run/report。
