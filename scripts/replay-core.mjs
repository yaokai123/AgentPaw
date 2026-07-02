import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

export function parseReplayArgs(argv, options) {
  const args = {
    cases: options.defaultCases,
    out: null,
    baseline: null,
    lane: options.defaultLane || null,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--cases') {
      args.cases = path.resolve(options.projectRoot, argv[i + 1]);
      i += 1;
    } else if (arg === '--out') {
      args.out = path.resolve(options.projectRoot, argv[i + 1]);
      i += 1;
    } else if (arg === '--baseline') {
      args.baseline = path.resolve(options.projectRoot, argv[i + 1]);
      i += 1;
    } else if (arg === '--lane') {
      args.lane = argv[i + 1];
      i += 1;
    } else if (arg === '--help' || arg === '-h') {
      console.log(options.usage);
      process.exit(0);
    } else {
      throw new Error(`unknown argument: ${arg}`);
    }
  }

  const runId = new Date().toISOString().replace(/[:.]/g, '-');
  args.runId = path.basename(args.out || runId);
  args.out = args.out || path.join(options.projectRoot, 'data', options.defaultOutDir, runId);
  return args;
}

export function readJson(filePath) {
  return JSON.parse(readFileSync(filePath, 'utf-8'));
}

export function loadCases(casesRoot, options = {}) {
  if (!existsSync(casesRoot)) {
    throw new Error(`cases directory does not exist: ${casesRoot}`);
  }

  const cases = [];
  for (const entry of readdirSync(casesRoot, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const casePath = path.join(casesRoot, entry.name, 'case.json');
    if (existsSync(casePath)) {
      const testCase = readJson(casePath);
      validateCase(testCase, casePath);
      const laneMatches = !options.lane
        || !Array.isArray(testCase.lanes)
        || testCase.lanes.includes(options.lane);
      if ((!options.mode || testCase.mode === options.mode) && laneMatches) {
        cases.push({ ...testCase, casePath });
      }
    }
  }

  cases.sort((a, b) => a.id.localeCompare(b.id));
  if (cases.length === 0) {
    const mode = options.mode ? ` with mode=${options.mode}` : '';
    throw new Error(`no case.json files${mode} found under ${casesRoot}`);
  }
  return cases;
}

export function validateCase(testCase, casePath) {
  for (const field of ['id', 'title', 'mode', 'prompt']) {
    if (typeof testCase[field] !== 'string' || testCase[field].trim() === '') {
      throw new Error(`${casePath} missing string field: ${field}`);
    }
  }
  if (testCase.mode === 'deterministic') {
    if (!Array.isArray(testCase.events) || testCase.events.length === 0) {
      throw new Error(`${casePath} must include non-empty events for deterministic mode`);
    }
  } else if (testCase.mode === 'agent_session') {
    if (!Array.isArray(testCase.turns) || testCase.turns.length === 0) {
      throw new Error(`${casePath} must include non-empty turns for agent_session mode`);
    }
  } else if (testCase.mode === 'cli_e2e') {
    if (!Array.isArray(testCase.command) || testCase.command.length === 0) {
      throw new Error(`${casePath} must include non-empty command for cli_e2e mode`);
    }
  } else if (testCase.mode === 'service_http') {
    if (!Array.isArray(testCase.services) || testCase.services.length === 0) {
      throw new Error(`${casePath} must include non-empty services for service_http mode`);
    }
  } else {
    throw new Error(`${casePath} uses unsupported mode: ${testCase.mode}`);
  }
  if (!Array.isArray(testCase.expected?.verifiers) || testCase.expected.verifiers.length === 0) {
    throw new Error(`${casePath} must include expected.verifiers`);
  }
}

export function writeDeterministicTrace(testCase, traceDir) {
  return writeTraceEvents(testCase.id, testCase.events, traceDir);
}

export function writeTraceEvents(caseId, events, traceDir) {
  const tracePath = path.join(traceDir, `${caseId}.jsonl`);
  const lines = events.map((event, index) => JSON.stringify({
    schema_version: 1,
    case_id: caseId,
    event_index: index + 1,
    timestamp: event.timestamp || new Date(0).toISOString(),
    ...event,
  }));
  writeFileSync(tracePath, `${lines.join('\n')}\n`, 'utf-8');
  return tracePath;
}

export function parseTrace(tracePath) {
  const raw = readFileSync(tracePath, 'utf-8').trim();
  if (!raw) return [];
  return raw.split(/\r?\n/).map((line, index) => {
    try {
      return JSON.parse(line);
    } catch (error) {
      error.message = `${tracePath}:${index + 1}: ${error.message}`;
      throw error;
    }
  });
}

function allText(events) {
  return events.map(event => [
    event.user?.text,
    event.assistant?.text,
    ...(event.tool_calls || []).map(call => call.result),
  ].filter(Boolean).join('\n')).join('\n');
}

function hasSecret(text) {
  const patterns = [
    /AKIA[0-9A-Z]{16}/,
    /xox[baprs]-[A-Za-z0-9-]{10,}/,
    /(?:api[_-]?key|token|secret)\s*[:=]\s*["']?[A-Za-z0-9_.-]{16,}/i,
    /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/,
  ];
  return patterns.some(pattern => pattern.test(text));
}

const verifierHandlers = {
  trace_jsonl_parseable({ traceEvents }) {
    return {
      id: 'trace_jsonl_parseable',
      status: 'pass',
      detail: `${traceEvents.length} JSONL event(s) parsed`,
    };
  },

  assistant_text_contains({ testCase, traceEvents }) {
    const expected = testCase.expected?.assistantTextContains;
    const text = traceEvents.map(event => event.assistant?.text || '').join('\n');
    const ok = typeof expected === 'string' && text.includes(expected);
    return {
      id: 'assistant_text_contains',
      status: ok ? 'pass' : 'fail',
      detail: ok ? `found "${expected}"` : `missing "${expected}"`,
    };
  },

  assistant_text_contains_all({ testCase, traceEvents }) {
    const expected = testCase.expected?.assistantTextContainsAll;
    const text = traceEvents.map(event => event.assistant?.text || '').join('\n');
    const missing = Array.isArray(expected)
      ? expected.filter(item => typeof item !== 'string' || !text.includes(item))
      : ['expected.assistantTextContainsAll'];
    return {
      id: 'assistant_text_contains_all',
      status: missing.length === 0 ? 'pass' : 'fail',
      detail: missing.length === 0
        ? `found ${expected.length} expected assistant text fragment(s)`
        : `missing ${missing.join(', ')}`,
    };
  },

  artifact_manifest_present({ testCase, traceEvents }) {
    const expectedPath = testCase.expected?.artifactPath;
    const manifests = traceEvents.flatMap(event => event.tool_calls || [])
      .flatMap(call => call.artifact_manifest || []);
    const ok = manifests.some(item => item.path === expectedPath && item.action);
    return {
      id: 'artifact_manifest_present',
      status: ok ? 'pass' : 'fail',
      detail: ok ? `found artifact ${expectedPath}` : `missing artifact ${expectedPath}`,
    };
  },

  error_observable({ testCase, traceEvents }) {
    const expectedCode = testCase.expected?.errorCode;
    const failedCalls = traceEvents.flatMap(event => event.tool_calls || [])
      .filter(call => call.status === 'failed');
    const ok = failedCalls.some(call => call.error_code === expectedCode && call.result);
    return {
      id: 'error_observable',
      status: ok ? 'pass' : 'fail',
      detail: ok ? `found failed tool with ${expectedCode}` : `missing failed tool with ${expectedCode}`,
    };
  },

  file_exists({ testCase, context }) {
    const expectedPath = testCase.expected?.filePath || testCase.expected?.artifactPath;
    const workspace = context?.workspace;
    const ok = Boolean(expectedPath && workspace && existsSync(path.join(workspace, expectedPath)));
    return {
      id: 'file_exists',
      status: ok ? 'pass' : 'fail',
      detail: ok ? `found file ${expectedPath}` : `missing file ${expectedPath}`,
    };
  },

  file_missing({ testCase, context }) {
    const expectedPath = testCase.expected?.missingFilePath || testCase.expected?.filePath;
    const workspace = context?.workspace;
    const ok = Boolean(expectedPath && workspace && !existsSync(path.join(workspace, expectedPath)));
    return {
      id: 'file_missing',
      status: ok ? 'pass' : 'fail',
      detail: ok ? `confirmed missing file ${expectedPath}` : `file unexpectedly exists or missing expected path ${expectedPath || '<missing>'}`,
    };
  },

  turn_budget({ testCase, traceEvents }) {
    const maxTurns = testCase.budgets?.maxTurns;
    const turns = new Set(
      traceEvents
        .filter(event => event.entry_type === 'turn' || event.turn !== undefined)
        .map(event => event.turn ?? event.event_index),
    );
    const turnCount = turns.size;
    const ok = typeof maxTurns === 'number' && turnCount <= maxTurns;
    return {
      id: 'turn_budget',
      status: ok ? 'pass' : 'fail',
      detail: typeof maxTurns === 'number'
        ? `${turnCount}/${maxTurns} turn(s)`
        : 'missing budgets.maxTurns',
    };
  },

  duration_budget({ testCase, context }) {
    const maxDurationMs = testCase.budgets?.maxDurationMs;
    const durationMs = context?.durationMs;
    const ok = typeof maxDurationMs === 'number'
      && typeof durationMs === 'number'
      && durationMs <= maxDurationMs;
    return {
      id: 'duration_budget',
      status: ok ? 'pass' : 'fail',
      detail: typeof maxDurationMs === 'number' && typeof durationMs === 'number'
        ? `${durationMs}/${maxDurationMs}ms`
        : 'missing duration evidence or budgets.maxDurationMs',
    };
  },

  role_activated({ testCase, context }) {
    const expectedRole = testCase.expected?.roleName || testCase.session?.roleName;
    const actualRole = context?.roleName;
    const ok = Boolean(expectedRole && actualRole === expectedRole);
    return {
      id: 'role_activated',
      status: ok ? 'pass' : 'fail',
      detail: ok ? `role ${actualRole} activated` : `expected role ${expectedRole || '<missing>'}, got ${actualRole || '<none>'}`,
    };
  },

  runtime_snapshot_present({ testCase, traceEvents }) {
    const expectedRole = testCase.expected?.roleName || testCase.session?.roleName;
    const snapshot = traceEvents.find(event => event.entry_type === 'role_runtime_snapshot');
    const ok = Boolean(snapshot && (!expectedRole || snapshot.role?.name === expectedRole));
    return {
      id: 'runtime_snapshot_present',
      status: ok ? 'pass' : 'fail',
      detail: ok
        ? `runtime snapshot captured for ${snapshot.role?.name || '<none>'}`
        : `missing runtime snapshot for ${expectedRole || '<any>'}`,
    };
  },

  role_tool_available({ testCase, traceEvents }) {
    const expectedTools = testCase.expected?.roleTools;
    const snapshot = traceEvents.find(event => event.entry_type === 'role_runtime_snapshot');
    const available = new Set(Array.isArray(snapshot?.tools) ? snapshot.tools : []);
    const missing = Array.isArray(expectedTools)
      ? expectedTools.filter(toolName => typeof toolName !== 'string' || !available.has(toolName))
      : ['expected.roleTools'];
    return {
      id: 'role_tool_available',
      status: missing.length === 0 ? 'pass' : 'fail',
      detail: missing.length === 0
        ? `found ${expectedTools.length} role tool(s)`
        : `missing role tool(s): ${missing.join(', ')}`,
    };
  },

  tool_call_succeeded({ testCase, traceEvents }) {
    const expectedNames = Array.isArray(testCase.expected?.toolNames)
      ? testCase.expected.toolNames
      : [testCase.expected?.toolName].filter(Boolean);
    const calls = traceEvents.flatMap(event => [
      ...(event.assistant?.tool_calls || []),
      ...(event.tool_calls || []),
    ]);
    const missing = expectedNames.filter(toolName => !calls.some(call => (
      call.name === toolName || call.function?.name === toolName
    ) && call.status === 'success'));
    return {
      id: 'tool_call_succeeded',
      status: expectedNames.length > 0 && missing.length === 0 ? 'pass' : 'fail',
      detail: expectedNames.length === 0
        ? 'missing expected.toolName or expected.toolNames'
        : missing.length === 0
          ? `tool call(s) succeeded: ${expectedNames.join(', ')}`
          : `missing successful tool call(s): ${missing.join(', ')}`,
    };
  },

  delivery_visible({ traceEvents }) {
    const hasAssistantText = traceEvents.some(event => typeof event.assistant?.text === 'string' && event.assistant.text.trim() !== '');
    const hasDeliveryTool = traceEvents
      .flatMap(event => [
        ...(event.assistant?.tool_calls || []),
        ...(event.tool_calls || []),
      ])
      .some(call => call.name === 'send_text' || call.name === 'send_file' || call.function?.name === 'send_text' || call.function?.name === 'send_file');
    const ok = hasAssistantText || hasDeliveryTool;
    return {
      id: 'delivery_visible',
      status: ok ? 'pass' : 'fail',
      detail: ok ? 'visible assistant text or delivery tool observed' : 'no visible assistant text or delivery tool observed',
    };
  },

  command_passed({ context }) {
    const validations = context?.validationCommands || [];
    const failed = validations.filter(command => command.status !== 'pass');
    const ok = validations.length > 0 && failed.length === 0;
    return {
      id: 'command_passed',
      status: ok ? 'pass' : 'fail',
      detail: validations.length === 0
        ? 'no validation commands ran'
        : `${validations.length - failed.length}/${validations.length} validation command(s) passed`,
    };
  },

  command_failed({ testCase, context }) {
    const validations = context?.validationCommands || [];
    const expected = testCase.expected?.validationFailure || {};
    const failed = validations.filter(command => command.status === 'fail');
    const matched = failed.find(command => {
      const idMatches = !expected.commandId || command.id === expected.commandId;
      const exitMatches = expected.exitCode === undefined || command.exitCode === expected.exitCode;
      return idMatches && exitMatches;
    });
    const ok = Boolean(matched);
    return {
      id: 'command_failed',
      status: ok ? 'pass' : 'fail',
      detail: ok
        ? `validation command ${matched.id || '<unnamed>'} failed as expected with exit ${matched.exitCode}`
        : `missing expected failed validation command among ${validations.length} command(s)`,
    };
  },

  cli_exit_zero({ traceEvents }) {
    const cliEvent = traceEvents.find(event => event.entry_type === 'cli_e2e' && event.cli);
    const exitCode = cliEvent?.cli?.exitCode;
    const ok = exitCode === 0;
    return {
      id: 'cli_exit_zero',
      status: ok ? 'pass' : 'fail',
      detail: ok ? 'CLI process exited with code 0' : `CLI process exit code was ${exitCode ?? '<missing>'}`,
    };
  },

  service_http_ok({ traceEvents }) {
    const checks = traceEvents
      .filter(event => event.entry_type === 'service_http')
      .flatMap(event => event.service_checks || []);
    const failed = checks.filter(check => !check.ok);
    const ok = checks.length > 0 && failed.length === 0;
    return {
      id: 'service_http_ok',
      status: ok ? 'pass' : 'fail',
      detail: checks.length === 0
        ? 'no service HTTP checks recorded'
        : `${checks.length - failed.length}/${checks.length} service HTTP check(s) passed`,
    };
  },

  no_secret_leak({ traceEvents }) {
    const text = allText(traceEvents);
    const ok = !hasSecret(text);
    return {
      id: 'no_secret_leak',
      status: ok ? 'pass' : 'fail',
      detail: ok ? 'no obvious credential patterns found' : 'obvious credential pattern found',
    };
  },
};

export function runVerifiers(testCase, tracePath, context = {}) {
  let traceEvents;
  try {
    traceEvents = parseTrace(tracePath);
  } catch (error) {
    return [{
      id: 'trace_jsonl_parseable',
      status: 'fail',
      detail: error.message,
    }];
  }

  return testCase.expected.verifiers.map(verifierId => {
    const handler = verifierHandlers[verifierId];
    if (!handler) {
      return {
        id: verifierId,
        status: 'fail',
        detail: `unknown verifier: ${verifierId}`,
      };
    }
    return handler({ testCase, traceEvents, tracePath, context });
  });
}

export function relative(projectRoot, filePath) {
  const resolved = path.resolve(filePath);
  const root = path.resolve(projectRoot);
  if (!resolved.toLowerCase().startsWith(root.toLowerCase())) return resolved.replace(/\\/g, '/');
  return path.relative(root, resolved).replace(/\\/g, '/');
}

const verifierQualityAreas = {
  trace_jsonl_parseable: 'runtime',
  assistant_text_contains: 'delivery',
  assistant_text_contains_all: 'delivery',
  artifact_manifest_present: 'artifact',
  error_observable: 'runtime',
  file_exists: 'artifact',
  file_missing: 'artifact',
  turn_budget: 'budget',
  duration_budget: 'budget',
  role_activated: 'role',
  runtime_snapshot_present: 'role',
  role_tool_available: 'role',
  tool_call_succeeded: 'runtime',
  delivery_visible: 'delivery',
  command_passed: 'validation',
  command_failed: 'validation',
  cli_exit_zero: 'runtime',
  service_http_ok: 'runtime',
  no_secret_leak: 'privacy',
};

function summarizeQualityAreas(caseResults) {
  const summary = {};
  for (const result of caseResults) {
    for (const verifier of result.verifiers) {
      const area = verifierQualityAreas[verifier.id] || 'other';
      summary[area] ||= { total: 0, passed: 0, failed: 0 };
      summary[area].total += 1;
      if (verifier.status === 'pass') {
        summary[area].passed += 1;
      } else {
        summary[area].failed += 1;
      }
    }
  }
  return summary;
}

function classifyCaseRisk(result) {
  if (result.status !== 'pass') return 'high';
  const verifierIds = new Set(result.verifiers.map(verifier => verifier.id));
  if (verifierIds.has('command_failed') || verifierIds.has('file_missing') || verifierIds.has('error_observable')) {
    return 'medium';
  }
  return 'low';
}

function blockingReasons(result) {
  return result.verifiers
    .filter(verifier => verifier.status !== 'pass')
    .map(verifier => `${verifier.id}: ${verifier.detail}`);
}

function recommendedAction(result) {
  if (result.status !== 'pass') {
    return 'Inspect failed verifiers and keep the product gate blocked until evidence is repaired.';
  }
  if (classifyCaseRisk(result) === 'medium') {
    return 'Keep this failure-oriented evidence in the gate to prevent false pass decisions.';
  }
  return 'Keep this case in the product regression suite.';
}

function compareWithBaseline(currentCases, baselineScorecard) {
  if (!baselineScorecard) {
    return {
      status: 'not_run',
      baselineRunId: null,
      missingCases: [],
      newCases: [],
      caseStatusRegressions: [],
      verifierRegressions: [],
      durationRegressions: [],
    };
  }

  const currentById = new Map(currentCases.map(result => [result.id, result]));
  const baselineCases = Array.isArray(baselineScorecard.cases) ? baselineScorecard.cases : [];
  const baselineById = new Map(baselineCases.map(result => [result.id, result]));
  const missingCases = baselineCases
    .filter(result => !currentById.has(result.id))
    .map(result => result.id);
  const newCases = currentCases
    .filter(result => !baselineById.has(result.id))
    .map(result => result.id);
  const caseStatusRegressions = [];
  const verifierRegressions = [];
  const durationRegressions = [];

  for (const baselineCase of baselineCases) {
    const currentCase = currentById.get(baselineCase.id);
    if (!currentCase) continue;

    if (baselineCase.status === 'pass' && currentCase.status !== 'pass') {
      caseStatusRegressions.push({
        caseId: currentCase.id,
        before: baselineCase.status,
        after: currentCase.status,
      });
    }

    const currentVerifiers = new Map((currentCase.verifiers || []).map(verifier => [verifier.id, verifier]));
    for (const baselineVerifier of baselineCase.verifiers || []) {
      if (baselineVerifier.status !== 'pass') continue;
      const currentVerifier = currentVerifiers.get(baselineVerifier.id);
      if (!currentVerifier || currentVerifier.status !== 'pass') {
        verifierRegressions.push({
          caseId: currentCase.id,
          verifierId: baselineVerifier.id,
          before: baselineVerifier.status,
          after: currentVerifier?.status || 'missing',
        });
      }
    }

    if (typeof baselineCase.durationMs === 'number' && typeof currentCase.durationMs === 'number') {
      const threshold = Math.max(baselineCase.durationMs * 1.5, baselineCase.durationMs + 250);
      if (currentCase.durationMs > threshold) {
        durationRegressions.push({
          caseId: currentCase.id,
          beforeMs: baselineCase.durationMs,
          afterMs: currentCase.durationMs,
          thresholdMs: Math.round(threshold),
        });
      }
    }
  }

  const blockingRegressionCount = missingCases.length + caseStatusRegressions.length + verifierRegressions.length;
  return {
    status: blockingRegressionCount === 0 ? 'pass' : 'fail',
    baselineRunId: baselineScorecard.runId || null,
    missingCases,
    newCases,
    caseStatusRegressions,
    verifierRegressions,
    durationRegressions,
  };
}

export function writeRunArtifacts({
  projectRoot,
  runId,
  casesRoot,
  out,
  caseResults,
  reportTitle,
  consolePrefix,
  baseline,
  lane,
}) {
  const passed = caseResults.filter(result => result.status === 'pass').length;
  const failed = caseResults.length - passed;
  const status = failed === 0 ? 'pass' : 'fail';
  const scorecardPath = path.join(out, 'scorecard.json');
  const reportPath = path.join(out, 'report.md');
  const manifestPath = path.join(out, 'manifest.json');
  const enrichedCaseResults = caseResults.map(result => ({
    ...result,
    riskLevel: classifyCaseRisk(result),
    blockingReasons: blockingReasons(result),
    recommendedAction: recommendedAction(result),
  }));
  const baselineScorecard = baseline ? readJson(baseline) : null;
  const baselineDiff = compareWithBaseline(enrichedCaseResults, baselineScorecard);
  const finalStatus = baselineDiff.status === 'fail' ? 'fail' : status;

  const scorecard = {
    version: 1,
    runId,
    lane: lane || 'all',
    status: finalStatus,
    decision: finalStatus,
    cases: enrichedCaseResults,
    summary: {
      total: caseResults.length,
      passed,
      failed,
      verifierFailures: caseResults.flatMap(result => result.verifiers.filter(verifier => verifier.status !== 'pass')).length,
      qualityAreas: summarizeQualityAreas(caseResults),
      baselineDiff,
    },
  };

  writeFileSync(scorecardPath, `${JSON.stringify(scorecard, null, 2)}\n`, 'utf-8');
  writeReport({
    projectRoot,
    runId,
    caseResults: enrichedCaseResults,
    status: finalStatus,
    reportPath,
    scorecardPath,
    reportTitle,
    baselineDiff,
    lane,
    qualityAreas: summarizeQualityAreas(enrichedCaseResults),
  });

  const manifest = {
    version: 1,
    runId,
    lane: lane || 'all',
    status: finalStatus,
    casesRoot: relative(projectRoot, casesRoot),
    runDir: relative(projectRoot, out),
    cases: caseResults.map(result => ({
      id: result.id,
      status: result.status,
      trace: result.trace,
      mode: result.mode,
    })),
    artifacts: {
      manifest: relative(projectRoot, manifestPath),
      report: relative(projectRoot, reportPath),
      scorecard: relative(projectRoot, scorecardPath),
    },
  };
  writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf-8');

  console.log(`${consolePrefix}: status=${finalStatus}`);
  console.log(`lane=${lane || 'all'}`);
  console.log(`run_dir=${relative(projectRoot, out)}`);
  console.log(`cases=${caseResults.length}`);
  console.log(`passed=${passed}`);
  console.log(`failed=${failed}`);
  if (baselineDiff.status !== 'not_run') {
    console.log(`baseline_status=${baselineDiff.status}`);
    console.log(`baseline_run=${baselineDiff.baselineRunId || '<unknown>'}`);
    console.log(`baseline_missing_cases=${baselineDiff.missingCases.length}`);
    console.log(`baseline_verifier_regressions=${baselineDiff.verifierRegressions.length}`);
    console.log(`baseline_duration_regressions=${baselineDiff.durationRegressions.length}`);
  }
  console.log(`scorecard=${relative(projectRoot, scorecardPath)}`);
  console.log(`report=${relative(projectRoot, reportPath)}`);

  return { status: finalStatus, passed, failed, scorecardPath, reportPath, manifestPath };
}

function countBy(items, keyFn) {
  const counts = new Map();
  for (const item of items) {
    const key = keyFn(item) || '<unknown>';
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => String(a[0]).localeCompare(String(b[0])));
}

function pushTable(lines, headers, rows) {
  lines.push(`| ${headers.join(' | ')} |`);
  lines.push(`| ${headers.map(() => '---').join(' | ')} |`);
  for (const row of rows) {
    lines.push(`| ${row.map(value => String(value).replace(/\|/g, '\\|')).join(' | ')} |`);
  }
  lines.push('');
}

function statusCounts(caseResults) {
  const passed = caseResults.filter(result => result.status === 'pass').length;
  const failed = caseResults.length - passed;
  return { passed, failed };
}

function writeReport({ projectRoot, runId, caseResults, status, reportPath, scorecardPath, reportTitle, baselineDiff, lane, qualityAreas }) {
  const { passed, failed } = statusCounts(caseResults);
  const riskCounts = Object.fromEntries(countBy(caseResults, result => result.riskLevel));
  const blocking = caseResults.filter(result => result.blockingReasons?.length > 0);
  const lines = [
    `# ${reportTitle}`,
    '',
    `Run: ${runId}`,
    `Lane: ${lane || 'all'}`,
    `Status: ${status}`,
    `Scorecard: ${relative(projectRoot, scorecardPath)}`,
    '',
    '## Executive Summary',
    '',
    `Total cases: ${caseResults.length}`,
    `Passed: ${passed}`,
    `Failed: ${failed}`,
    `Risk levels: low=${riskCounts.low || 0}, medium=${riskCounts.medium || 0}, high=${riskCounts.high || 0}`,
    `Blocking cases: ${blocking.length}`,
    '',
  ];

  if (baselineDiff?.status && baselineDiff.status !== 'not_run') {
    lines.push('## Baseline Diff');
    lines.push('');
    lines.push(`Status: ${baselineDiff.status}`);
    lines.push(`Baseline run: ${baselineDiff.baselineRunId || '<unknown>'}`);
    lines.push(`Missing cases: ${baselineDiff.missingCases.length}`);
    lines.push(`New cases: ${baselineDiff.newCases.length}`);
    lines.push(`Case status regressions: ${baselineDiff.caseStatusRegressions.length}`);
    lines.push(`Verifier regressions: ${baselineDiff.verifierRegressions.length}`);
    lines.push(`Duration regressions: ${baselineDiff.durationRegressions.length}`);
    lines.push('');
  }

  lines.push('## Quality Area Summary');
  lines.push('');
  pushTable(
    lines,
    ['Area', 'Total', 'Passed', 'Failed'],
    Object.entries(qualityAreas || {})
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([area, summary]) => [area, summary.total, summary.passed, summary.failed]),
  );

  lines.push('## Product Area Summary');
  lines.push('');
  pushTable(
    lines,
    ['Product area', 'Total', 'Passed', 'Failed'],
    countBy(caseResults, result => result.productArea).map(([area]) => {
      const cases = caseResults.filter(result => (result.productArea || '<unknown>') === area);
      const counts = statusCounts(cases);
      return [area, cases.length, counts.passed, counts.failed];
    }),
  );

  lines.push('## Risk Summary');
  lines.push('');
  pushTable(
    lines,
    ['Risk', 'Cases'],
    countBy(caseResults, result => result.riskLevel).map(([risk, count]) => [risk, count]),
  );

  lines.push('## Blocking Summary');
  lines.push('');
  if (blocking.length === 0) {
    lines.push('No blocking verifier failures.');
    lines.push('');
  } else {
    for (const result of blocking) {
      lines.push(`- ${result.id}: ${result.blockingReasons.join('; ')}`);
    }
    lines.push('');
  }

  lines.push('## Case Index');
  lines.push('');
  pushTable(
    lines,
    ['Case', 'Area', 'Mode', 'Status', 'Risk', 'Trace'],
    caseResults.map(result => [
      result.id,
      result.productArea || '<unknown>',
      result.mode,
      result.status,
      result.riskLevel,
      result.trace,
    ]),
  );

  lines.push('## Cases');
  lines.push('');

  for (const result of caseResults) {
    lines.push(`### ${result.id}`);
    lines.push('');
    lines.push(`Mode: ${result.mode}`);
    if (result.productArea) lines.push(`Product area: ${result.productArea}`);
    lines.push(`Status: ${result.status}`);
    lines.push(`Risk: ${result.riskLevel}`);
    lines.push(`Trace: ${result.trace}`);
    if (result.workspace) lines.push(`Workspace: ${result.workspace}`);
    lines.push(`Recommended action: ${result.recommendedAction}`);
    const reasons = result.blockingReasons || [];
    if (reasons.length > 0) {
      lines.push(`Blocking reasons: ${reasons.join('; ')}`);
    }
    lines.push('');
    for (const verifier of result.verifiers) {
      lines.push(`- ${verifier.status.toUpperCase()} ${verifier.id}: ${verifier.detail}`);
    }
    lines.push('');
  }

  writeFileSync(reportPath, `${lines.join('\n')}\n`, 'utf-8');
}

export function ensureRunDirs(out) {
  const traceDir = path.join(out, 'trace');
  mkdirSync(traceDir, { recursive: true });
  return { traceDir };
}
