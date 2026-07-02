import fs from 'node:fs';
import path from 'node:path';
import { parseSwebenchMetrics } from './swebench-metrics.mjs';

const root = process.cwd();
const runId = process.argv[2];
if (!runId) throw new Error('usage: node scripts/swebench-report.mjs <run-id>');

const runDir = path.join(root, 'data', 'swebench', 'runs', runId);
const selection = readJson(path.join(runDir, 'selection.json'));
const generation = readJson(path.join(runDir, 'generation-summary.json')).generation;
const predictions = readJsonLines(path.join(runDir, 'predictions.jsonl'));
const officialPath = findLatestOfficialReport(runDir);
if (!officialPath) throw new Error(`official report not found in ${runDir}`);
const official = readJson(officialPath);

const cases = selection.instances.map(instance => {
  const id = instance.instance_id;
  const prediction = predictions.find(item => item.instance_id === id);
  const generated = generation.find(item => item.instance_id === id);
  const caseDir = path.join(runDir, 'generation', id);
  const agentResult = readJson(path.join(caseDir, 'agent-result.json'), {});
  const candidateAnalysis = readJson(path.join(caseDir, 'candidate-analysis.json'), null);
  const metrics = parseSwebenchMetrics(readText(path.join(caseDir, 'stdout.log')));
  const caseReportPath = findCaseReport(runDir, officialPath, id);
  const caseReport = readJson(caseReportPath, {});
  const testStatus = caseReport[id]?.tests_status || {};
  const failToPass = summarizeTestGroup(testStatus.FAIL_TO_PASS);
  const passToPass = summarizeTestGroup(testStatus.PASS_TO_PASS);
  const harnessError = Array.isArray(official.error_ids) && official.error_ids.includes(id);
  const outcome = official.resolved_ids.includes(id)
    ? 'resolved'
    : official.unresolved_ids.includes(id)
      ? 'unresolved'
      : official.empty_patch_ids.includes(id)
        ? 'empty_patch'
        : harnessError
          ? 'harness_error'
          : 'not_completed';

  return {
    instance_id: id,
    outcome,
    diagnosis: harnessError
      ? 'harness_environment_error'
      : failToPass.failure > 0
      ? 'incomplete_or_wrong_fix'
      : passToPass.failure > 0
        ? 'regression_or_environment_failure'
        : outcome === 'resolved'
          ? 'resolved'
          : 'no_actionable_test_result',
    patch_bytes: Buffer.byteLength(prediction?.model_patch || ''),
    process_exit_code: generated?.exit_code ?? null,
    agent_duration_ms: agentResult.startedAt && agentResult.completedAt
      ? new Date(agentResult.completedAt).getTime() - new Date(agentResult.startedAt).getTime()
      : null,
    ai_calls: metrics.aiCalls,
    input_tokens: metrics.inputTokens,
    output_tokens: metrics.outputTokens,
    total_tokens: metrics.inputTokens + metrics.outputTokens,
    estimated_prompt_breakdown: metrics.estimatedPromptBreakdown,
    phase_metrics: metrics.phases,
    fail_to_pass: failToPass,
    pass_to_pass: passToPass,
    submission_gate: candidateAnalysis?.submission_gate || null,
    validation: candidateAnalysis?.validation || null,
    evidence: {
      patch: relative(path.join(caseDir, 'model.patch')),
      agent_result: relative(path.join(caseDir, 'agent-result.json')),
      stdout: relative(path.join(caseDir, 'stdout.log')),
      candidate_analysis: candidateAnalysis
        ? relative(path.join(caseDir, 'candidate-analysis.json'))
        : null,
      official_case_report: caseReportPath ? relative(caseReportPath) : null,
    },
  };
});

const baseline = readJson(
  path.join(root, 'data', 'swebench', 'runs', 'xiaoba-deepseek-pilot-2026-06-12', 'summary.json'),
  null,
);
const summary = {
  run_id: runId,
  dataset: 'SWE-bench/SWE-bench_Lite',
  model: predictions[0]?.model_name_or_path || 'unknown',
  official_report: relative(officialPath),
  official,
  generation: {
    generated_patches: cases.filter(item => item.patch_bytes > 0).length,
    empty_patches: cases.filter(item => item.patch_bytes === 0).length,
    total_ai_calls: sum(cases, 'ai_calls'),
    total_input_tokens: sum(cases, 'input_tokens'),
    total_output_tokens: sum(cases, 'output_tokens'),
    total_tokens: sum(cases, 'total_tokens'),
    estimated_prompt_breakdown: sumPromptBreakdowns(cases),
    phase_metrics: sumPhaseMetrics(cases),
    cost: null,
    cost_note: 'Provider pricing was not captured with the run.',
  },
  comparison: baseline ? {
    baseline_run_id: baseline.run_id,
    baseline_generated_patches: baseline.generation.generated_patches,
    current_generated_patches: cases.filter(item => item.patch_bytes > 0).length,
    baseline_empty_patches: baseline.generation.empty_patches,
    current_empty_patches: cases.filter(item => item.patch_bytes === 0).length,
    baseline_resolved: baseline.official.resolved_instances,
    current_resolved: official.resolved_instances,
  } : null,
  cases,
  interpretation: [
    'This is a three-instance directional pilot, not a full SWE-bench Lite score.',
    'Resolved claims come only from the official Docker harness.',
    `The official Docker harness resolved ${official.resolved_instances}/${official.total_instances} submitted instances.`,
    'These instances have now been inspected through official tests and must not be reused as unseen benchmark evidence.',
  ],
};

fs.writeFileSync(path.join(runDir, 'summary.json'), `${JSON.stringify(summary, null, 2)}\n`);
fs.writeFileSync(path.join(runDir, 'report.md'), renderMarkdown(summary));
console.log(`swebench_pilot_report: status=pass run_id=${runId}`);
console.log(`summary=${relative(path.join(runDir, 'summary.json'))}`);
console.log(`report=${relative(path.join(runDir, 'report.md'))}`);

function renderMarkdown(value) {
  const rows = value.cases.map(item => [
    item.instance_id,
    item.outcome,
    item.patch_bytes,
    item.ai_calls,
    item.total_tokens,
    renderPhaseTokens(item.phase_metrics),
    item.diagnosis,
  ].join(' | '));
  return `# XiaoBa DeepSeek SWE-bench Pilot

Run: \`${value.run_id}\`

## Official Result

- Resolved: ${value.official.resolved_instances}/${value.official.total_instances}
- Empty patches: ${value.official.empty_patch_instances}
- Harness errors: ${value.official.error_instances}

## Baseline Comparison

- Generated patches: ${value.comparison?.baseline_generated_patches ?? 'n/a'} -> ${value.comparison?.current_generated_patches ?? 'n/a'}
- Empty patches: ${value.comparison?.baseline_empty_patches ?? 'n/a'} -> ${value.comparison?.current_empty_patches ?? 'n/a'}
- Resolved: ${value.comparison?.baseline_resolved ?? 'n/a'} -> ${value.comparison?.current_resolved ?? 'n/a'}

## Cases

Instance | Outcome | Patch bytes | AI calls | Tokens | Phase tokens | Diagnosis
--- | --- | ---: | ---: | ---: | --- | ---
${rows.join('\n')}

## Interpretation

The official Docker harness resolved ${value.official.resolved_instances}/${value.official.total_instances}. This run is now a regression-development set; use a new unseen selection for the next valid measurement.

Official evidence: \`${value.official_report}\`
`;
}

function findLatestOfficialReport(directory) {
  return fs.readdirSync(directory)
    .filter(name => name.endsWith('.json'))
    .map(name => path.join(directory, name))
    .filter(file => {
      const value = readJson(file, {});
      return Number.isInteger(value.submitted_instances)
        && Array.isArray(value.resolved_ids)
        && Array.isArray(value.unresolved_ids);
    })
    .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0];
}

function findCaseReport(runDirectory, officialFile, instanceId) {
  const officialRunId = path.basename(officialFile, '.json').split('.').at(-1);
  const logsRoot = path.join(runDirectory, 'logs', 'run_evaluation', officialRunId || '');
  if (!fs.existsSync(logsRoot)) return null;
  const stack = [logsRoot];
  while (stack.length) {
    const current = stack.pop();
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const target = path.join(current, entry.name);
      if (entry.isDirectory()) stack.push(target);
      else if (entry.name === 'report.json' && target.includes(instanceId)) return target;
    }
  }
  return null;
}

function sumPromptBreakdowns(items) {
  return items.reduce((total, item) => {
    const current = item.estimated_prompt_breakdown || {};
    for (const key of Object.keys(total)) {
      total[key] += Number(current[key] || 0);
    }
    return total;
  }, {
    system: 0,
    user: 0,
    assistant: 0,
    tool_results: 0,
    tool_definitions: 0,
    total: 0,
  });
}

function sumPhaseMetrics(items) {
  const phases = {};
  for (const item of items) {
    for (const [phase, metrics] of Object.entries(item.phase_metrics || {})) {
      phases[phase] ||= {
        aiCalls: 0,
        inputTokens: 0,
        outputTokens: 0,
        totalTokens: 0,
      };
      phases[phase].aiCalls += Number(metrics.aiCalls || 0);
      phases[phase].inputTokens += Number(metrics.inputTokens || 0);
      phases[phase].outputTokens += Number(metrics.outputTokens || 0);
      phases[phase].totalTokens += Number(metrics.inputTokens || 0) + Number(metrics.outputTokens || 0);
    }
  }
  return phases;
}

function renderPhaseTokens(phases = {}) {
  return Object.entries(phases)
    .map(([phase, metrics]) =>
      `${phase}:${Number(metrics.inputTokens || 0) + Number(metrics.outputTokens || 0)}`,
    )
    .join(', ') || 'unattributed';
}

function summarizeTestGroup(group = {}) {
  return {
    success: Array.isArray(group.success) ? group.success.length : 0,
    failure: Array.isArray(group.failure) ? group.failure.length : 0,
  };
}

function sum(items, field) {
  return items.reduce((total, item) => total + item[field], 0);
}

function readJson(file, fallback) {
  if (!file || !fs.existsSync(file)) {
    if (fallback !== undefined) return fallback;
    throw new Error(`missing JSON file: ${file}`);
  }
  return JSON.parse(fs.readFileSync(file, 'utf-8'));
}

function readJsonLines(file) {
  return readText(file).split(/\r?\n/).filter(Boolean).map(line => JSON.parse(line));
}

function readText(file) {
  return fs.existsSync(file) ? fs.readFileSync(file, 'utf-8') : '';
}

function relative(file) {
  return path.relative(root, file).replace(/\\/g, '/');
}
