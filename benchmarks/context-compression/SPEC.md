# Context Compression Benchmark SPEC

## Scope

This benchmark compares the legacy full-schema 50% semantic-compaction trigger with the evidence-aware, model-capacity-aware staged policy. It measures deterministic task continuation, critical-information retention, estimated token cost, and controlled local latency. It does not claim live-provider quality or billed-token results.

## Current Architecture

```mermaid
flowchart LR
    Fixtures["Fixed long-task fixtures"] --> Legacy["Legacy 50% policy"]
    Signals["Redundancy / phase / lifecycle signals"] --> Tiered
    Capacity["Provider/model capacity registry"] --> Tiered["Standard 60/75/90 or million conditional 400K / default 800K / hard 92%"]
    Fixtures --> Tiered
    Legacy --> Score["Continuation / retention / tokens / latency"]
    Tiered --> Score
    Score --> Gate["Adopt or reject"]
```

## Target Architecture

```mermaid
flowchart LR
    Traces["Fresh trace-derived fixtures"] --> Replay["Repeated A/B replay"]
    Capacity["Provider model capacity"] --> Policy["Optimization gate + capacity gate"]
    Policy --> Replay
    Replay --> Structured["Deterministic state + evidence references"]
    Replay --> Provider["Optional live-provider continuation"]
    Structured --> Scorecard["Statistical scorecard"]
    Provider --> Scorecard
    Scorecard --> Release["Context policy release gate"]
```

## Contracts

- The candidate must not reduce task-continuation success or critical-information retention. Continuation requires both the next-action fact and the provider-visible tool schema needed to execute it.
- Evidence references must remain present after provider-context preparation.
- Estimated total token cost includes the final prompt plus any compaction request and response.
- Quality gates precede efficiency ranking: a strategy that loses required continuation state or tools is not a valid low-token baseline. The scorecard must still disclose its token result, and a higher-cost candidate may only pass through explicit prompt-budget compliance plus a token-monitoring recommendation.
- Controlled latency uses identical fixed delays for both strategies and is not reported as internet latency.
- A live-provider extension must remain a separate result lane and must not overwrite deterministic evidence.

## Question Replay Lane

The question replay lane compares the tiered policy with an uncompressed provider context using the same selected tool schemas. Each controlled case contains labeled hard constraints, unfinished items, evidence references, and cross-case distractors. Exact-answer replay verifies that compression preserves both the value and its task association.

- Hard-constraint retention must be at least 99%.
- Unfinished-item recall must be at least 95%.
- Evidence-reference accuracy must be 100%.
- Final prompts must stay within budget and mean estimated prompt tokens must decrease by at least 20% from the uncompressed input. The scorecard must also add compaction request/response tokens back into an estimated end-to-end total so prompt shortening cannot hide summarization cost.
- Results must label deterministic replay separately from live-model question answering.

## Live Trace Lane

The live lane selects redacted historical Session JSONL traces that contain an early/middle hard constraint, unfinished item, and evidence reference. A real configured provider answers the same three multiple-choice questions from the uncompressed and tiered contexts. Candidate end-to-end usage includes both the real semantic-compaction call and final QA call.

- Raw trace filenames are stored only as non-reversible short hashes in reports.
- Trace text is passed through the shared privacy redactor before external transmission.
- Provider-reported prompt/completion usage and latency are recorded per call.
- Eligible traces are ordered by source length and sampled at deterministic intervals so the lane covers short, medium, and long histories instead of only the largest files.
- Token and latency totals include every completed provider call, including calls whose final answer is truncated or cannot be parsed.
- Reports include overall-accuracy Wilson 95% intervals, P50/P95 latency, and paired latency wins.
- Strategy order alternates by trace to reduce first/second-call timing bias, and distractors that also occur in the current trace are excluded.
- OpenAI-compatible QA may explicitly record thinking mode and JSON response mode; results from different reasoning modes remain separate lanes.
- Unfinished-item ground truth must come from the shared lifecycle resolver and select an `active` item. Historical candidates marked `completed` or `replaced` remain provenance evidence but are not valid unfinished-item answers.
- Semantic compression release requires three consecutive runs in one Provider mode; aggregate reporting must include per-run gates and must not average away a failed run.
- Million-context trigger changes must prove that the resolved model window is correct, oversized payloads are still bounded below the percentage gates, 400K remains non-semantic without a deterministic optimization signal, 800K provides a default semantic backstop, and hard protection remains below the provider capacity limit.
- The live lane requires an explicit `--live` flag and a bounded call/output budget.
- Small-sample results authorize only a bounded canary, not general production claims.
