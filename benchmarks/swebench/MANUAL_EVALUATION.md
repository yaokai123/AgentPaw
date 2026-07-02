# Manual SWE-bench Evaluation

This guide runs XiaoBa patch generation and the official SWE-bench Docker
Harness as two separate stages. Run every command from:

```powershell
Set-Location D:\XiaoBa-CLI-main
```

## 1. Check prerequisites

```powershell
node --version
npm.cmd --version
git --version
docker version
docker info
```

Docker Desktop must be running with Linux containers enabled. Keep enough free
space on the Docker data drive because SWE-bench images and repository
environments are large.

Install dependencies and verify the project:

```powershell
npm.cmd ci --cache "$env:NPM_CONFIG_CACHE" --prefer-online
npm.cmd run build
npm.cmd test
```

## 2. Configure the model

Set the OpenAI-compatible DeepSeek configuration in `.env`:

```dotenv
XIAOBA_LLM_PROVIDER=openai
XIAOBA_LLM_API_BASE=https://api.deepseek.com/v1
XIAOBA_LLM_API_KEY=replace_with_your_key
XIAOBA_LLM_MODEL=replace_with_your_available_model
```

Do not commit `.env`. If DeepSeek is accessed through another compatible
gateway, use that gateway's base URL and model identifier.

## 3. Check the official Harness

The official Harness checkout must exist at:

```text
data/swebench/harness
```

Build the controller image:

```powershell
npm.cmd run swebench:harness:build
```

Run the gold smoke before spending model tokens:

```powershell
npm.cmd run swebench:harness:gold
```

Continue only when the gold instance resolves successfully.

## 4. Select cases

Edit:

```text
benchmarks/swebench/pilot-selection.json
```

Each entry requires:

```json
{
  "instance_id": "owner__repo-1234",
  "repo": "owner/repo",
  "base_commit": "full_git_commit",
  "problem_statement": "Public issue text"
}
```

For a valid new measurement, select cases that have not appeared in previous
prompts, patches, reports, or official test inspection. The existing Flask,
Requests, and Seaborn cases are regression cases, not unseen score evidence.

Start with three SWE-bench Lite cases and keep `max_workers` at `1` until the
lane is stable.

## 5. Generate XiaoBa patches

Choose a unique run id:

```powershell
$runId = "xiaoba-deepseek-heldout-" + (Get-Date -Format "yyyyMMdd-HHmmss")
$env:XIAOBA_SWEBENCH_RUN_ID = $runId
npm.cmd run swebench:pilot:generate
```

Generation may take up to 20 minutes per case. Outputs are written to:

```text
data/swebench/runs/<run-id>/
```

The default remains one candidate per instance. For an explicit cost experiment
with three independent candidates:

```powershell
$env:XIAOBA_SWEBENCH_CANDIDATES = "3"
npm.cmd run swebench:pilot:generate
Remove-Item Env:XIAOBA_SWEBENCH_CANDIDATES -ErrorAction SilentlyContinue
```

Candidate counts are bounded to `1..3`. Multi-candidate mode uses separate Git
workspaces and writes `candidate-selection.json`; it increases model cost roughly
in proportion to the candidate count and is not an unseen score by itself.

Inspect the generation summary:

```powershell
$runDir = "D:\XiaoBa-CLI-main\data\swebench\runs\$runId"
Get-Content "$runDir\generation-summary.json"
Get-Content "$runDir\predictions.jsonl"
```

For each case, inspect `repo-map.txt`, `validation-guide.txt`, and
`candidate-selection.json`. In multi-candidate mode, complete per-candidate
artifacts live under `generation/<instance>/candidates/candidate-<n>/`.

Inspect each candidate:

```powershell
Get-ChildItem "$runDir\generation" -Recurse -Filter candidate-analysis.json |
  ForEach-Object {
    Write-Host "`n=== $($_.Directory.Name) ==="
    Get-Content $_.FullName
  }
```

Do not run the official evaluation when a case has:

- `status: blocked`
- an empty `model_patch`
- `submission_gate.status: fail`
- no reviewer decision
- a test-only patch

## 6. Run one case again

To regenerate only one selected instance:

```powershell
$env:XIAOBA_SWEBENCH_RUN_ID = $runId
$env:XIAOBA_SWEBENCH_INSTANCE_ID = "owner__repo-1234"
$env:XIAOBA_SWEBENCH_REVIEW_ONLY = "false"
npm.cmd run swebench:pilot:generate
```

To preserve its current workspace patch and run only the reviewer:

```powershell
$env:XIAOBA_SWEBENCH_REVIEW_ONLY = "true"
npm.cmd run swebench:pilot:generate
```

Clear the per-case flags afterwards:

```powershell
Remove-Item Env:XIAOBA_SWEBENCH_INSTANCE_ID -ErrorAction SilentlyContinue
Remove-Item Env:XIAOBA_SWEBENCH_REVIEW_ONLY -ErrorAction SilentlyContinue
```

## 7. Run the official Docker evaluation

Read the instance ids from the frozen selection:

```powershell
$selection = Get-Content "$runDir\selection.json" | ConvertFrom-Json
$instanceIds = @($selection.instances | ForEach-Object { $_.instance_id })
```

Run the official Harness:

```powershell
$dockerRunDir = $runDir.Replace("\", "/")

$dockerArgs = @(
  "run", "--rm",
  "-v", "/var/run/docker.sock:/var/run/docker.sock",
  "-v", "${dockerRunDir}:/work",
  "xiaoba-swebench-harness:4.1.0-f7bbbb2",
  "--dataset_name", "SWE-bench/SWE-bench_Lite",
  "--predictions_path", "predictions.jsonl",
  "--max_workers", "1",
  "--instance_ids"
) + $instanceIds + @(
  "--run_id", $runId
)

& docker @dockerArgs
if ($LASTEXITCODE -ne 0) {
  throw "Official SWE-bench Harness failed with exit code $LASTEXITCODE"
}
```

The controller launches additional Docker containers through the mounted Docker
socket. Do not delete the run directory while evaluation is active.

## 8. Generate the XiaoBa report

```powershell
npm.cmd run swebench:pilot:report -- $runId
```

Open:

```powershell
Get-Content "$runDir\report.md"
Get-Content "$runDir\summary.json"
```

Important fields:

- `resolved_instances`: official solved count.
- `unresolved_instances`: submitted but unsolved.
- `empty_patch_instances`: no usable source patch.
- `error_instances`: Harness or environment failure.
- `FAIL_TO_PASS`: tests that define the requested fix.
- `PASS_TO_PASS`: regression tests that should remain passing.

Only `resolved_ids` from the official report count as solved.

## 9. Preserve evidence

Keep these artifacts:

```text
selection.json
predictions.jsonl
generation-summary.json
generation/<instance>/agent-result.json
generation/<instance>/candidate-analysis.json
generation/<instance>/model.patch
generation/<instance>/stdout.log
logs/run_evaluation/
summary.json
report.md
```

Record the model identifier, date, commit, run id, resolved count, empty patch
count, Harness error count, and token usage. Do not present a three-case pilot
as a full SWE-bench Lite score.

## 10. Clean environment variables

```powershell
Remove-Item Env:XIAOBA_SWEBENCH_RUN_ID -ErrorAction SilentlyContinue
Remove-Item Env:XIAOBA_SWEBENCH_INSTANCE_ID -ErrorAction SilentlyContinue
Remove-Item Env:XIAOBA_SWEBENCH_REVIEW_ONLY -ErrorAction SilentlyContinue
```
