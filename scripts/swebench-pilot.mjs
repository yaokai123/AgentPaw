import 'dotenv/config';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { analyzeCandidate } from './swebench-candidate.mjs';
import { selectSwebenchCandidate } from './swebench-candidate-selection.mjs';
import { buildRegressionFeedback } from './swebench-regression-feedback.mjs';
import {
  assertSwebenchRunFingerprint,
  captureSwebenchRunFingerprint,
} from './swebench-run-provenance.mjs';
import { cleanSwebenchWorkspaceArtifacts } from './swebench-workspace-hygiene.mjs';

const root = process.cwd();
const selection = JSON.parse(fs.readFileSync(
  path.join(root, 'benchmarks', 'swebench', 'pilot-selection.json'),
  'utf-8',
));
const runId = process.env.XIAOBA_SWEBENCH_RUN_ID
  || `xiaoba-deepseek-pilot-${new Date().toISOString().replace(/[:.]/g, '-')}`;
const onlyInstance = String(process.env.XIAOBA_SWEBENCH_INSTANCE_ID || '').trim();
const reviewOnly = String(process.env.XIAOBA_SWEBENCH_REVIEW_ONLY || '').toLowerCase() === 'true';
const regressionSourceRunId = String(process.env.XIAOBA_SWEBENCH_REGRESSION_SOURCE_RUN_ID || '').trim();
const requestedCandidateCount = Number.parseInt(
  String(process.env.XIAOBA_SWEBENCH_CANDIDATES || '1'),
  10,
);
const candidateCount = reviewOnly
  ? 1
  : Math.max(1, Math.min(3, Number.isFinite(requestedCandidateCount) ? requestedCandidateCount : 1));
const runDir = path.join(root, 'data', 'swebench', 'runs', runId);
const workspaceRoot = path.join(root, 'data', 'swebench', 'workspaces');
const predictionsPath = path.join(runDir, 'predictions.jsonl');
const summaryPath = path.join(runDir, 'generation-summary.json');
const manifestPath = path.join(runDir, 'run-manifest.json');
const predictions = new Map(readJsonLines(predictionsPath).map(item => [item.instance_id, item]));
const generation = new Map(
  readJson(summaryPath, { generation: [] }).generation.map(item => [item.instance_id, item]),
);

fs.mkdirSync(runDir, { recursive: true });
fs.mkdirSync(workspaceRoot, { recursive: true });
const runtimeFingerprint = captureSwebenchRunFingerprint(root);
const existingManifest = readJson(manifestPath, null);
if (
  existingManifest?.runtime?.fingerprint
  && existingManifest.runtime.fingerprint !== runtimeFingerprint.fingerprint
) {
  throw new Error(
    `swebench_run_resume_fingerprint_mismatch: expected=${existingManifest.runtime.fingerprint} current=${runtimeFingerprint.fingerprint}`,
  );
}
fs.writeFileSync(
  manifestPath,
  `${JSON.stringify({
    schema_version: 1,
    run_id: runId,
    started_at: existingManifest?.started_at || new Date().toISOString(),
    runtime: runtimeFingerprint,
    regression_source_run_id: regressionSourceRunId || null,
  }, null, 2)}\n`,
);
fs.writeFileSync(
  path.join(runDir, 'selection.json'),
  `${JSON.stringify(selection, null, 2)}\n`,
);

for (const item of selection.instances.filter(item => !onlyInstance || item.instance_id === onlyInstance)) {
  assertSwebenchRunFingerprint(root, runtimeFingerprint);
  const caseDir = path.join(runDir, 'generation', item.instance_id);
  fs.mkdirSync(caseDir, { recursive: true });

  const problemFile = path.join(caseDir, 'problem.txt');
  fs.writeFileSync(problemFile, `${item.problem_statement}\n`);

  const startedAt = Date.now();
  const candidates = [];
  for (let index = 1; index <= candidateCount; index += 1) {
    const candidateDir = candidateCount === 1
      ? caseDir
      : path.join(caseDir, 'candidates', `candidate-${index}`);
    const workspace = candidateCount === 1
      ? path.join(workspaceRoot, item.instance_id)
      : path.join(workspaceRoot, item.instance_id, `candidate-${index}`);
    fs.mkdirSync(candidateDir, { recursive: true });
    prepareWorkspace(item, workspace, reviewOnly);
    candidates.push(runCandidate({
      item,
      index,
      candidateDir,
      workspace,
      problemFile,
      candidateCount,
      regressionSourceRunId,
    }));
    assertSwebenchRunFingerprint(root, runtimeFingerprint);
  }
  const selectionResult = selectSwebenchCandidate(candidates);
  const selected = selectionResult.selected;
  const analysis = selected.analysis;
  fs.writeFileSync(path.join(caseDir, 'model.patch'), selected.patch);
  fs.writeFileSync(
    path.join(caseDir, 'candidate-analysis.json'),
    `${JSON.stringify(analysis, null, 2)}\n`,
  );
  fs.writeFileSync(
    path.join(caseDir, 'candidate-selection.json'),
    `${JSON.stringify({
      candidate_count: candidateCount,
      selected_candidate: selected.index,
      reason: selectionResult.reason,
      ranking: selectionResult.ranking,
    }, null, 2)}\n`,
  );

  predictions.set(item.instance_id, {
    instance_id: item.instance_id,
    model_name_or_path: `xiaoba/${process.env.XIAOBA_LLM_MODEL || 'configured-model'}`,
    model_patch: analysis.submission_gate.status === 'pass' ? analysis.source_patch : '',
  });
  generation.set(item.instance_id, {
    instance_id: item.instance_id,
    status: analysis.submission_gate.status === 'pass' ? 'generated' : 'blocked',
    selected_candidate: selected.index,
    candidate_count: candidateCount,
    selection_reason: selectionResult.reason,
    exit_code: selected.result.status,
    process_error: selected.result.error?.code || null,
    duration_ms: Date.now() - startedAt,
    patch_bytes: analysis.exported_patch_bytes,
    full_patch_bytes: analysis.full_patch_bytes,
    source_files: analysis.source_files,
    test_files: analysis.test_files,
    validation_attempted: analysis.validation.attempted,
    validation_passed: analysis.validation.passed,
    blocking_reasons: analysis.submission_gate.blocking_reasons,
    candidates: selectionResult.ranking,
  });
}

assertSwebenchRunFingerprint(root, runtimeFingerprint);
fs.writeFileSync(
  predictionsPath,
  `${[...predictions.values()].map(item => JSON.stringify(item)).join('\n')}\n`,
);
fs.writeFileSync(
  summaryPath,
  `${JSON.stringify({ runId, generation: [...generation.values()] }, null, 2)}\n`,
);

console.log(`swebench_pilot_generation: status=complete run_id=${runId}`);
console.log(`predictions=${path.relative(root, predictionsPath)}`);

function runCandidate({
  item,
  index,
  candidateDir,
  workspace,
  problemFile,
  candidateCount,
  regressionSourceRunId,
}) {
  const resultFile = path.join(candidateDir, 'agent-result.json');
  const regressionFeedbackFile = writeRegressionFeedback({
    item,
    candidateDir,
    regressionSourceRunId,
  });
  const result = spawnSync(
    process.execPath,
    [
      path.join(root, 'node_modules', 'tsx', 'dist', 'cli.mjs'),
      path.join(root, 'scripts', 'swebench-agent-case.ts'),
      '--workspace', workspace,
      '--problem-file', problemFile,
      '--instance-id', candidateCount === 1
        ? item.instance_id
        : `${item.instance_id}:candidate-${index}`,
      '--output-file', resultFile,
      ...(reviewOnly ? ['--review-only'] : []),
    ],
    {
      cwd: root,
      env: {
        ...process.env,
        XIAOBA_APP_ROOT: root,
        DOTENV_CONFIG_PATH: path.join(root, '.env'),
        AUTODEV_ENABLED: 'false',
        LOG_INGEST_AUTO_ENABLED: 'false',
        ...(regressionFeedbackFile
          ? { XIAOBA_SWEBENCH_REGRESSION_FEEDBACK_FILE: regressionFeedbackFile }
          : {}),
      },
      encoding: 'utf-8',
      maxBuffer: 50 * 1024 * 1024,
      timeout: 20 * 60 * 1000,
    },
  );
  fs.writeFileSync(path.join(candidateDir, 'stdout.log'), result.stdout || '');
  fs.writeFileSync(
    path.join(candidateDir, 'stderr.log'),
    `${result.stderr || ''}${result.error ? `\nspawn_error=${result.error.stack || result.error.message}\n` : ''}`,
  );
  const patchResult = spawnSync('git', ['diff', '--binary'], {
    cwd: workspace,
    encoding: 'utf-8',
    maxBuffer: 50 * 1024 * 1024,
  });
  const patch = patchResult.stdout || '';
  fs.writeFileSync(path.join(candidateDir, 'model.patch'), patch);
  const agentResult = readJson(resultFile, {});
  const analysis = analyzeCandidate(patch, agentResult.passEvidence || [], {
    problem: item.problem_statement,
    workspace,
    requirePassingValidation: true,
  });
  fs.writeFileSync(
    path.join(candidateDir, 'candidate-analysis.json'),
    `${JSON.stringify(analysis, null, 2)}\n`,
  );
  const cleanup = cleanSwebenchWorkspaceArtifacts(workspace);
  fs.writeFileSync(
    path.join(candidateDir, 'workspace-cleanup.json'),
    `${JSON.stringify(cleanup, null, 2)}\n`,
  );
  return { index, workspace, result, patch, analysis };
}

function writeRegressionFeedback({ item, candidateDir, regressionSourceRunId }) {
  if (!regressionSourceRunId) return null;
  const feedback = buildRegressionFeedback({
    root,
    sourceRunId: regressionSourceRunId,
    instanceId: item.instance_id,
  });
  const feedbackFile = path.join(candidateDir, 'regression-feedback.txt');
  fs.writeFileSync(feedbackFile, feedback);
  return feedbackFile;
}

function prepareWorkspace(item, workspace, preserveChanges) {
  if (!fs.existsSync(path.join(workspace, '.git'))) {
    fs.mkdirSync(workspace, { recursive: true });
    run('git', ['init'], workspace);
    run('git', ['remote', 'add', 'origin', `https://github.com/${item.repo}.git`], workspace);
  }
  retryRun('git', ['fetch', '--depth', '1', 'origin', item.base_commit], workspace, 3);
  if (!preserveChanges) {
    run('git', ['reset', '--hard', item.base_commit], workspace);
    run('git', ['clean', '-fdx'], workspace);
  } else {
    const current = spawnSync('git', ['rev-parse', 'HEAD'], {
      cwd: workspace,
      encoding: 'utf-8',
      shell: false,
    });
    if (current.status !== 0 || current.stdout.trim() !== item.base_commit) {
      throw new Error(`review-only workspace is not at ${item.base_commit}: ${workspace}`);
    }
  }
}

function run(file, args, cwd) {
  const result = spawnSync(file, args, { cwd, stdio: 'inherit', shell: false });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}

function retryRun(file, args, cwd, attempts) {
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    const result = spawnSync(file, args, { cwd, stdio: 'inherit', shell: false });
    if (!result.error && result.status === 0) return;
    if (attempt === attempts) {
      if (result.error) throw result.error;
      process.exit(result.status ?? 1);
    }
    const waitUntil = Date.now() + attempt * 2_000;
    while (Date.now() < waitUntil) {
      // Bounded synchronous retry delay keeps workspace preparation deterministic.
    }
  }
}

function readJsonLines(file) {
  if (!fs.existsSync(file)) return [];
  return fs.readFileSync(file, 'utf-8')
    .split(/\r?\n/)
    .filter(Boolean)
    .map(line => JSON.parse(line));
}

function readJson(file, fallback) {
  if (!fs.existsSync(file)) return fallback;
  return JSON.parse(fs.readFileSync(file, 'utf-8'));
}
