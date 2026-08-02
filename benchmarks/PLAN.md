# Evaluation Gates PLAN

状态：Active
最后更新：2026-05-30
Owner：Evaluation maintainers

本文维护 XiaoBa 评测回归层的工程推进计划。`SPEC.md` 定义 `benchmarks/`、`tests/`、replay、verifier、scorecard 和 release gate 的架构与 contract；本文定义优先级、owner、验收条件和当前状态。

当前主线：

```text
Contract smoke first, trace catalog second, replay benchmark next.
```

BioBench 是第一个落地对象。

## Plan 和 Spec 的关系

| 文档 | 作用 |
| --- | --- |
| [`SPEC.md`](SPEC.md) | 通用架构、数据层级、日志 contract、case metadata、replay/eval 模型 |
| [`BioBench/SPEC.md`](BioBench/SPEC.md) | 生信 trace 的领域 taxonomy、清洗状态和实现差距 |
| [`BioBench/EVALUATION.md`](BioBench/EVALUATION.md) | BioBench 的质量/效率评分、A/B、branch lane 和 verifier 设计 |
| `PLAN.md` | 把上述 spec 拆成可执行工程任务，并维护状态 |

## 当前状态

Official SWE-bench integration is tracked under `benchmarks/swebench/`. XiaoBa's existing product replay remains a separate repository-specific benchmark; no official SWE-bench agent score exists yet.

| 层级 | 状态 | 说明 |
| --- | --- | --- |
| Trace catalog | Done local-only | `sessions.zip` 可清洗成 BioBench v0；trace-derived artifacts 默认不提交 |
| Requirement-driven cases | Not started | 已进入 `SPEC.md` 架构；还没有标准 case 文件布局和验收模板 |
| Contract / invariant cases | Not started | 已进入 `SPEC.md` 架构；优先补 transcript、redaction、JSONL schema、timeout、artifact evidence |
| Episode dataset | Done local-only | harness 可生成 `episodes.jsonl`；公开仓库只保留规范和评测方案 |
| Case mining | Done local-only | harness 可生成 selected cases；进入仓库前必须做隐私审查和 fixture 化 |
| Case routing | Done v0 | 已有 `runtime_case` / `skill_case` / `hybrid_case` |
| Replay case spec | Partial smoke baseline | `benchmarks/smoke/cases/*/case.json` now defines the first deterministic runnable cases; BioBench domain cases are still not started. |
| AgentSession replay | Partial smoke baseline | `replay:agent-session` runs real `AgentSession.handleMessage()` with scripted provider responses; fixture setup, role activation, tool mocks, and domain cases are still not started. |
| AgentSession E2E load | Done local baseline | `benchmark:agent-session-load` runs real AgentSession/ConversationRunner/ToolManager/filesystem EvidenceStore with a deterministic Provider Stub and reports concurrency, throughput, P50/P95/P99, errors, duplicate tools, and evidence completeness. |
| E2E replay subset | Partial | ReviewerCat 已有通用 `reviewer_xiaoba_cli_e2e`，尚未接 BioBench case |
| Verifiers | Partial smoke baseline | `replay:smoke` includes basic trace, assistant text, artifact manifest, error observability, and privacy smoke verifiers. |
| Scorecard | Partial smoke baseline | `replay:smoke` writes `scorecard.json`; baseline diff and BioBench scorecard are still not started. |
| Product benchmark | Partial baseline | `benchmarks/product` and `npm run replay:product` cover 3 minimal product cases without live model credentials. |
| CI gate | Partial local release gate | 已有 `npm run contract:smoke`、`npm run replay:smoke`、`npm run replay:agent-session`、`npm run replay:product` 和 `npm run release:gate` 本地门禁；还没有 `biobench:replay` / `biobench:report` |
| Log feedback | Partial | JSONL 主线已统一；部分字段仍由 logger 推断 |
| Spec / Plan governance | Done | `benchmarks/SPEC.md` 已补齐 Current Architecture 和 Target Architecture Mermaid |

## Milestones

### AgentSession E2E Load Baseline

Status: completed local baseline on 2026-08-02.

- Added `scripts/agent-session-load-benchmark.ts`, package command `benchmark:agent-session-load`, and a focused regression test.
- Formal run `agent-session-load-2026-08-02T02-59-02-402Z-9e24a5f8` executed concurrency 1/4/8/16, 50 tasks per repeat, and three repeats per level (600 tasks total).
- All 600 tasks completed with 0 errors, 0 duplicate tool executions, and 100% raw/ledger/canvas evidence completeness.
- Throughput peaked at 5.01 tasks/s at concurrency 4; concurrency 16 remained correct but reached P95/P99 latency of 5.56/6.52 seconds, so higher concurrency is not a performance promotion result.
- The lane is filesystem-only and Provider-Stub-only. Live Provider latency, same-session leases, and Redis/MySQL deployment capacity are explicitly out of scope.

### M0. Catalog Hygiene

目标：保证 trace catalog 可重复生成、可读、可审查。

状态：Done v0。

Owner：InspectorCat / harness。

验收条件：

- `sessions.zip` 可生成 `benchmark.json`、`episodes.jsonl`、`cases.jsonl`、`dataset-card.md`、`summary.md`。
- 输出不包含原始私密路径、credential、真实用户 id。
- `logs/YYYY-MM-DD/*.log` 不再作为 runtime trace 主线。
- `logs/sessions/**/*.jsonl` 是唯一 session trace 输入主线。

后续改进：

- 把 `runtimeEventCount > 0` 这类弱 selection signal 改成 `runtime_issue_signal`。
- 把 `requiresArtifact` 重命名或拆分为 `has_artifact_signal` / `requires_delivered_artifact`。

### M1. Case Selection v1

目标：把当前粗粒度 `scoreEpisodeCase()` 升级成更可解释的 case mining score。

Owner：InspectorCat / harness。

Spec reference：

- [`SPEC.md`](SPEC.md) 的 “模块 2：Episode 到 Case”
- [`BioBench/SPEC.md`](BioBench/SPEC.md) 的 “当前代码实现状态”

任务：

- 定义 `case_mining_score` 分项：
  - complexity：turns、tool calls、tokens
  - failure：timeout、tool failure、context pressure、platform mismatch
  - artifact：script、image、table、send_file
  - domain：plot、annotation、script editing
  - replayability：fixture/verifier 是否可构造
  - diversity：category/kind/source 覆盖约束
- 在 `cases.jsonl` 里输出 score breakdown。
- 保留 `runtime_case` / `skill_case` / `hybrid_case`，不要硬二分。

验收条件：

- 每个 selected case 能解释为什么被选中。
- selected cases 继续覆盖 runtime / skill / hybrid。
- 高失败、高产物、高上下文压力 case 不会被普通长对话挤掉。

### M2. Replay Case Spec

目标：把 selected case 从 metadata 升级为可复跑 case。

Owner：ReviewerCat / harness。

Spec reference：

- [`SPEC.md`](SPEC.md) 的 “模块 3：Replay 与验收”
- [`BioBench/EVALUATION.md`](BioBench/EVALUATION.md) 的 “Verifier 设计”

任务：

- 创建 `benchmarks/BioBench/cases/<case-id>/case.json` schema。
- 每个 case 至少包含：
  - task prompt
  - target role
  - replay modes
  - fixture path
  - expected artifacts / behavior
  - verifier ids
  - budgets
- 先挑 3 个最小可复跑 case：
  - `plot_generation`
  - `r_script_editing`
  - `artifact_delivery`

验收条件：

- 3 个 case 可以在干净 workspace 独立 setup。
- case spec 不依赖真实私有服务器或真实用户路径。
- case spec 能被 runner 机器读取。

### M3. AgentSession Replay Runner

Status update 2026-06-03:

- Deterministic replay smoke baseline is complete under `benchmarks/smoke`.
- `npm run replay:smoke` reads 3 fixture cases, writes trace JSONL, verifier results, `report.md`, `manifest.json`, and `scorecard.json`.
- Stage 10 adds `npm run replay:agent-session`, which uses real `AgentSession.handleMessage()` with scripted provider responses and converts session JSONL into the same trace/verifier/scorecard contract.
- Remaining M3 work is fixture setup, target role activation, scripted tool mocks, artifact capture, and domain case coverage.

目标：实现高频、便宜、稳定的白盒 replay。

Owner：ReviewerCat / harness。

Spec reference：

- [`SPEC.md`](SPEC.md) 的 “Replay lane 策略”
- `AgentSession` in `src/core/agent-session.ts`

任务：

- 实现 `AgentSessionReplayRunner`。
- 支持：
  - fixture setup
  - target role activation
  - scripted user turns
  - mock channel callbacks
  - session JSONL capture
  - artifact capture
- 增加 package script：
  - `biobench:replay`

验收条件：

- 能跑 M2 的 3 个 case。
- 每个 run 输出 `runs/<run-id>/manifest.json`、`trace.jsonl`、`report.md`。
- 失败时能给出 case id、失败阶段、失败证据路径。

### M4. Verifier Runner

目标：让 replay 结果可机器判定。

Owner：ReviewerCat。

任务：

- 实现 verifier runner。
- 第一批 verifier：
  - `privacy_scan`
  - `artifact_manifest`
  - `file_exists`
  - `image_decode`
  - `r_script_static`
  - `runtime_trace`
- 每个 verifier 输出结构化 result：
  - pass/fail/blocked
  - evidence paths
  - failure reasons

验收条件：

- 每个 replay case 至少绑定一个 verifier。
- artifact case 必须有 artifact evidence。
- privacy failure 是 hard fail。

### M5. Scorecard and A/B

目标：把 verifier 结果聚合成可回归的质量/效率分。

Owner：ReviewerCat。

Spec reference：

- [`BioBench/EVALUATION.md`](BioBench/EVALUATION.md) 的 “Quality / Efficiency 双轴评估”

任务：

- 实现 `scorecard.json`。
- 输出：
  - `quality_score`
  - `efficiency_score`
  - hard failures
  - token/tool/latency metrics
  - baseline diff
  - A/B decision
- 增加 package script：
  - `biobench:report`

验收条件：

- 同一个 case 可以比较 baseline 和 candidate。
- hard fail 不能被效率分抵消。
- scorecard 能被 CI 或 ReviewerCat 直接消费。

### M6. E2E Replay Subset

目标：覆盖真实入口、role 激活、session、channel 和文件交付。

Owner：ReviewerCat。

任务：

- 复用或扩展 `reviewer_xiaoba_cli_e2e`。
- 把 BioBench 中少量 `artifact_delivery` / role activation case 接入 E2E。
- 支持 selected subset，不要求全量 E2E。

验收条件：

- 真实 CLI 入口可以启动目标 role。
- session JSONL 真实落盘。
- artifact delivery case 能证明 `send_file` 或等价交付路径。

### M7. CI Gate

Status update 2026-06-03:

- Partial CI baseline is complete.
- Pull requests run `npm run release:gate -- --quick`.
- Main branch pushes and tag release preflight run full `npm run release:gate`.
- CI uploads `data/release-gates/*.json` as workflow artifacts.
- Release gate report `version: 2` includes environment metadata, parsed step summaries, bounded output tails, and `--out` support.
- `replay:smoke` and `replay:agent-session` now run in quick and full release gates as replay/verifier/scorecard artifact-contract baselines.
- `replay:product` provides the first product-level benchmark baseline with 3 cases and release report summaries.
- Remaining M7 work is nightly/replay/scorecard CI, including `biobench:replay` and `biobench:report`.

目标：把 replay 接入持续回归。

Owner：ReviewerCat / release owner。

任务：

- 定义 PR / nightly / release 三层 gate。
- PR 默认跑 ingest + selected AgentSession replay。
- release 跑 selected suite + E2E subset。

验收条件：

- CI 能输出 scorecard path。
- regression threshold 明确。
- ReviewerCat 可以根据 scorecard 判定 pass / fail / blocked。

### M7a. Contract Smoke Baseline

目标：在 replay runner 完成前，先提供一条无模型、无外部依赖的基础 contract gate。

状态：Done v0 local.

Owner：BenchCat / SecurityCat.

任务：

- 扫描 `logs/sessions/**/*.jsonl` 或指定 fixture 目录。
- 检查 JSONL 可解析、基础 entry 字段、turn/tool 字段、失败工具 `error_code`、artifact 工具 `artifact_manifest` 和明显 credential 泄露。
- 增加 package script：`contract:smoke`。

验收条件：

- 命令可以在无模型凭证环境运行。
- malformed JSONL、缺失 tool status、缺失 artifact manifest、明显 credential leak 会失败。
- 历史日志兼容问题解决前，不把它接为全量 CI hard gate。

当前状态：

- 已完成本地 baseline：`npm run contract:smoke` 被纳入 `npm run release:gate`。
- `npm run release:gate -- --quick` 覆盖 docs gate、ops health、contract smoke、replay smoke、AgentSession replay smoke、memory audit 和 build。
- 完整 `npm run release:gate` 追加 `npm test`，并写入 `data/release-gates/<run-id>.json`。

### M8. Log Feedback Loop

目标：让未来 trace 更容易清洗，减少离线推断。

Owner：EngineerCat / runtime。

任务：

- tool executor 显式传入：
  - `status`
  - `error_code`
  - `artifact_manifest`
- skill runtime 显式传入：
  - `skill_id`
  - active skill state
- context compressor 写入：
  - context budget
  - compaction event
- 评估是否需要 runtime-level episode hint。

验收条件：

- ingestion 代码对文本启发式依赖下降。
- artifact delivery 可以区分 created / updated / sent。
- runtime issue signal 比 `runtimeEventCount > 0` 更有区分度。

## 当前推荐执行顺序

1. M1：先修 case mining score，让 selected cases 更可信。
2. M7a：把 release gate report 和 contract smoke 放到 curated fixtures / CI retention，避免被历史日志噪音阻塞。
3. M2：补 3 个最小 replay case spec。
4. M3：实现 AgentSession replay。
5. M4：补最小 verifier runner。
6. M5：输出 scorecard。
7. M6：挑 artifact delivery 做 E2E subset。
8. M7：接 CI gate。
9. M8：把 replay 中发现的日志缺口反哺 runtime。

## 状态维护规则

- spec 变更如果新增字段、阶段或职责，必须同步更新本 plan。
- plan 中某个 milestone 完成后，必须回写对应 spec 的 “当前状态”。
- `BioBench` 的领域细节放在 `BioBench/SPEC.md` 和 `BioBench/EVALUATION.md`；通用执行计划放在本文。
- 不把 trace catalog 包装成完整 replay benchmark；只有 M2-M5 完成后，才称为 runnable benchmark。
