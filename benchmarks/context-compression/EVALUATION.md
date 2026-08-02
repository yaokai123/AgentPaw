# Context Compression Evaluation

Run:

```powershell
npm.cmd run benchmark:context-compression
npm.cmd run benchmark:context-compression:replay
npm.cmd run benchmark:context-compression:live -- --live
```

Default evaluation uses 16 fixed long-task fixtures repeated five times per strategy. The scorecard is written under `data/context-compression/<run-id>/`.

Adoption requires:

- Candidate task-continuation success is at least 95% and not below baseline. A continuation succeeds only when the next-action fact and the tool schema required to execute it are both available.
- Candidate key-information retention is at least 99% and not below baseline.
- Candidate evidence-reference retention is 100%.
- Candidate prompts stay within the configured prompt budget.
- Mean estimated total token cost does not increase when the baseline also passes the quality floor. If the baseline loses continuation state or required tools, its shorter prompt is reported but is not treated as a valid efficiency target; candidate adoption then requires budget compliance and explicit token monitoring.
- Mean controlled local latency does not increase.

The deterministic lane validates runtime context preparation. It does not prove live-model semantic quality, provider-billed tokens, or network response latency.

The question replay lane uses an uncompressed baseline with the same selected tool schemas. It asks two hard-constraint, two unfinished-item, and two evidence-reference questions per fixture and includes unrelated evidence distractors. It measures exact retrievability and association after context preparation, not generative model reasoning. It reports both final-prompt shortening and an estimated end-to-end total that includes the compaction request and response.

## Latest deterministic result

`context-compression-final-5r` ran 16 fixtures five times (80 samples per strategy):

- Tiered continuation, key-information retention, evidence-reference retention, and prompt-budget compliance: 100% each.
- Tiered prompt-budget utilization P95: 55%.
- Controlled mean latency: 18.13 ms versus legacy 29.98 ms, a 39.53% reduction.
- Estimated total token cost: 4040.88 versus legacy 2739.75, a 47.49% increase.
- Legacy required-tool availability and valid continuation: 0%; its shorter prompt had lost the schema needed for the next action.

Decision: adopt the tiered policy in a bounded rollout with token monitoring. Do not claim provider cost savings until billed-token canary evidence replaces the repository estimator.

## Latest question replay result

`context-compression-question-replay-final-5r` used 24 controlled cases, six questions per case, and five repeats: 720 replay questions per strategy.

- Hard-constraint retention: uncompressed 100%, tiered compression 100%.
- Unfinished-item recall: uncompressed 100%, tiered compression 100%.
- Evidence-reference accuracy: uncompressed 100%, tiered compression 100%.
- Mean final prompt: 10,742.88 estimated tokens uncompressed versus 3,273 compressed, a 69.53% reduction; per-case shortening averaged 69.44% (P50 69.41%, P95 71.89%).
- Mean compaction request/response: 4,731 estimated tokens.
- Mean estimated end-to-end total: 10,742.88 versus 8,004, a 25.49% reduction after adding compaction cost back.
- Prompt-budget compliance: 100% for both strategies.

All deterministic gates passed. This supports a bounded canary, but does not replace live-provider question answering or billed-token evidence.

## Latest live-provider result

`context-compression-live-trace-final-v3` used three redacted real Agent Session traces and the configured OpenAI-compatible `deepseek-v4-pro` endpoint. Earlier 120/512-token attempts are retained only as output-truncation diagnostics; the v3 run used a 2,048-token QA limit.

- Uncompressed: 3/3 successful traces and 9/9 correct answers; hard-constraint, unfinished-item, and evidence-reference accuracy were all 100%.
- Tiered compression, conservative score: 1/3 traces and 3/9 answers correct; all three category accuracies were 33.33%.
- One compressed trace passed all questions using lightweight compaction only; one semantic-compaction trace returned three wrong associations; one semantic-compaction trace exhausted the 2,048-token QA limit and produced no parseable answer.
- Actual QA prompt tokens: 32,039 uncompressed versus 8,080 compressed, a 74.78% reduction.
- Actual end-to-end tokens including compaction: 33,727 versus 26,460, a 21.55% reduction.
- Mean total latency: 8,989.03 ms versus 28,119.12 ms, a 212.82% increase.

Decision: the live quality and latency gates failed. Keep lightweight payload compaction eligible, but do not treat semantic compaction as production-ready until trace-derived fact retention and provider-output truncation are fixed and a repeated live run passes.

## Revised structured-capsule result

After the failed generative-summary lane, the candidate was replaced with a deterministic Structured Task Capsule that keeps verbatim typed facts and evidence links and makes no summary-provider call.

- Deterministic replay (`context-compression-structured-replay-final2-5r`): 720/720 questions per strategy; all three retention metrics 100%; mean estimated prompt tokens 10,742.88 to 3,699 (-65.57%).
- Live replay (`context-compression-structured-live-final`): both uncompressed and structured contexts answered 9/9 correctly.
- Provider-reported prompt tokens: 32,039 to 11,300 (-64.73%).
- Provider-reported total tokens: 34,007 to 13,239 (-61.07%).
- Mean QA latency: 8,627.06 ms to 9,524.61 ms (+10.40%); two of three structured cases were faster, so the small-sample latency regression remains a canary metric rather than a release claim.

Decision at three traces: use the deterministic capsule as the default compression path, retain raw evidence/checkpoints as authority, keep generative summarization opt-in, and require a larger live sample before rollout.

## Expanded live-provider result

`context-compression-structured-live-expanded-12-final` used every one of the 12 distinct Session traces that passed the deterministic hard-constraint, unfinished-item, and evidence-reference eligibility checks across 81 Session files. Selection was stratified by trace length. The same configured OpenAI-compatible `deepseek-v4-pro` endpoint answered 36 questions per strategy. A 4,096-token QA limit eliminated the prior truncation confound; 24/24 provider outputs were parseable. Usage includes every completed call.

- Uncompressed accuracy: 36/36, 100%; Wilson 95% interval 90.36%-100%.
- Structured-capsule accuracy: 23/36, 63.89%; Wilson 95% interval 47.58%-77.52%.
- Structured category accuracy: hard constraints 83.33%, unfinished items 41.67%, evidence references 66.67%.
- Provider prompt tokens: 81,600 to 22,368 (-72.59%).
- Provider total tokens: 88,877 to 39,345 (-55.73%).
- Mean latency: 9,332.81 ms to 24,071.04 ms (+157.92%). P50: 7,780.96 ms to 19,098 ms; P95: 18,069.17 ms to 55,934.45 ms.
- Paired latency: structured faster in 3/12 traces and uncompressed faster in 9/12.

Decision: the expanded live gate fails. The three-trace pass was not representative and is superseded for rollout decisions. Keep raw evidence and checkpoints authoritative, keep generative summarization disabled, and hold automatic semantic capsule compression. Lightweight tool-payload externalization remains eligible. The next candidate must preserve task-fact associations, especially open-item ownership and evidence-to-task links, and pass the same 12-trace lane before canary rollout.

## Task-association repair result

The repair builds the capsule from all history before the current request, not only the older partition. Each fact carries its exact source message and nearest user-task anchor, while raw evidence and checkpoints remain external authorities. The live lane now verifies exact ground-truth presence independently from model answers, excludes distractors also found in the current trace, alternates A/B order, and gates mean/P95/paired latency.

- Deterministic replay (`context-compression-associated-replay-final`): hard constraints, unfinished items, and evidence references remained 100%; estimated prompt tokens fell 57.56%.
- Thinking-mode quality lane (`context-compression-associated-live-12-final`): ground-truth presence 100% for all categories; uncompressed accuracy 94.44%, repaired capsule 97.22%; repaired hard/open/evidence accuracy 100%/91.67%/100%; prompt tokens fell 54.94% and total tokens 40.72%. Mean latency still rose 46.21%, so the latency release criterion failed.
- Non-thinking JSON latency lane (`context-compression-associated-unambiguous-live-12-final`): all outputs parsed, prompt and total tokens fell 54.74%/54.59%, mean latency fell 12.01%, P95 fell 13.14%, and the capsule was faster in 8/12 pairs. Accuracy was only 88.89%, with unfinished-item accuracy 66.67%, so the quality criterion failed.
- Two follow-up formatting experiments (`context-compression-value-first-live-12-final` and `context-compression-associated-contract-live-12-final`) did not restore non-thinking quality and were reverted.

Decision: the targeted association-loss defect is fixed and independently measured, but no single Provider mode passes both quality and latency gates. Keep `XIAOBA_CONTEXT_STRUCTURED_COMPRESSION_ENABLED=false` by default. Release remains limited to raw evidence externalization and lightweight payload compaction until a repeated lane passes both gate families.

## State-aware three-run release gate

Open-item extraction now resolves `active`, `completed`, and `replaced` states with source/terminal evidence. Ambiguous completion text leaves an item active. Ground truth selects the latest active item; two of the previous 12 traces were excluded because their apparent unfinished item was terminal, leaving 10 distinct eligible traces.

The same `deepseek-v4-pro`, thinking-disabled, JSON-output configuration ran three consecutive A/B rounds, 20 provider calls and 30 questions per round:

- All three run scorecards and every child gate passed; the repeat aggregator confirmed identical Provider/model/mode/Trace fingerprints.
- Candidate accuracy: 100% in every round; hard constraint, active unfinished item, evidence reference, and exact fact presence were all 100%.
- Baseline accuracy: 96.67% in every round.
- Provider prompt tokens: 69,501 to 30,942 per round (-55.48%).
- Total tokens: 69,691 to 31,132 per round (-55.33%).
- Mean latency delta: -16.70%, -11.86%, and -14.10%; mean -14.22%, standard deviation 1.98 percentage points.
- Candidate P95 latency: 1,138.07 ms, 976.86 ms, and 975.56 ms; paired wins were 7/10, 10/10, and 9/10.

Decision: open a bounded Structured Task Capsule canary for the validated `deepseek-v4-nonthinking` profile only. Runtime release policy requires explicit enablement, the official DeepSeek endpoint, a V4 model, thinking disabled, and no backup provider. Any mismatch remains fail-closed. Aggregate evidence: `data/context-compression/context-compression-state-live-3r-release/scorecard.json`.

## Million-context trigger contract

The runtime no longer assigns the legacy 120K fallback to registered million-context models. DeepSeek V4 resolves to 1M; supported frontier GPT and Gemini patterns resolve through the same conservative registry, while explicit operator budgets remain authoritative and unknown models retain the existing fallback.

- Million-window optimization levels use actual input tokens: payload pressure at 200K and Structured Task Capsule eligibility at 400K.
- Capacity hard pressure uses projected input plus a 32K reserve and starts at 92% of the registered window.
- Oversized tool payloads are bounded on every provider turn even below 200K; raw evidence references remain present.
- Session restore/pre-turn preparation cannot bypass the semantic release gate: unvalidated modes perform payload-only compaction, and generative summarization still requires its separate explicit flag.
- Focused policy/Runner tests passed 40/40 across the final regression group, build passed, and the docs architecture gate passed 141/141.

Decision: adopt the model-aware trigger policy. This changes when the already-approved `deepseek-v4-nonthinking` capsule may run; it does not expand semantic compression to another Provider mode and does not replace the existing three-run live quality/token/latency gate.

## Conditional 400K refinement

The initial million-window policy made 400K an unconditional semantic trigger. The refinement keeps 400K as an optimization candidate but requires deterministic content evidence before migrating the transcript:

- repeated eligible transcript content is at least 15%; or
- an assistant message records an explicit completed checkpoint/phase/review handoff; or
- the shared task-state resolver finds at least two completed/replaced items ready for consolidation.

Without one of those signals, the pressure level remains non-semantic until 800K. Signal extraction runs only after a million-window request enters the 400K candidate zone, avoiding a full-history scan on ordinary turns. Focused regressions passed 43/43; build and the 141-check docs gate passed. This is deterministic trigger evidence, not a new live-Provider quality claim; the existing same-mode release gate remains authoritative.
