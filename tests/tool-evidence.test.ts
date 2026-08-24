import { afterEach, beforeEach, describe, test } from 'node:test';
import * as assert from 'node:assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { EngineerTaskStatusTool } from '../src/roles/engineer-cat/tools/engineer-task-tools';
import { InspectPendingLogsTool } from '../src/roles/inspector-cat/tools/inspect-pending-logs-tool';
import { RunInspectorBatchTool } from '../src/roles/inspector-cat/tools/run-inspector-batch-tool';
import { RunPendingLogBatchTool } from '../src/roles/inspector-cat/tools/run-pending-log-batch-tool';
import { CodexJobStatusTool } from '../src/roles/reviewer-cat/tools/codex-job-tools';
import { ReviewerEvalPrepareTool } from '../src/roles/reviewer-cat/tools/reviewer-eval-tool';
import { ReviewerModuleTestTool } from '../src/roles/reviewer-cat/tools/module-test-tool';
import { ToolManager } from '../src/tools/tool-manager';
import { ToolCall } from '../src/types/tool';
import { setMysqlEvidenceModuleForTest } from '../src/utils/evidence-store';
import { recordToolEvidence } from '../src/utils/task-evidence-recorder';
import { TaskStore } from '../src/utils/task-store';
import { buildTaskCanvas, renderTaskCanvasMermaid } from '../src/utils/task-canvas';

function toolCall(name: string, args: Record<string, unknown>): ToolCall {
  return {
    id: `${name}-call`,
    type: 'function',
    function: {
      name,
      arguments: JSON.stringify(args),
    },
  };
}

describe('tool structured evidence', () => {
  let testRoot: string;

  beforeEach(() => {
    testRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'xiaoba-tool-evidence-'));
  });

  afterEach(() => {
    if (testRoot && fs.existsSync(testRoot)) {
      fs.rmSync(testRoot, { recursive: true, force: true });
    }
  });

  test('write_file and edit_file return explicit artifact manifests', async () => {
    const manager = new ToolManager(testRoot);

    const write = await manager.executeTool(toolCall('write_file', {
      file_path: 'notes/report.md',
      content: 'alpha\n',
    }));

    const expectedPath = path.join(testRoot, 'notes', 'report.md');
    assert.strictEqual(write.status, 'success');
    assert.deepStrictEqual(write.artifactManifest, [{
      path: expectedPath,
      type: 'md',
      action: 'created',
    }]);

    const edit = await manager.executeTool(toolCall('edit_file', {
      file_path: 'notes/report.md',
      old_string: 'alpha',
      new_string: 'beta',
    }));

    assert.strictEqual(edit.status, 'success');
    assert.deepStrictEqual(edit.artifactManifest, [{
      path: expectedPath,
      type: 'md',
      action: 'updated',
    }]);
    assert.strictEqual(fs.readFileSync(expectedPath, 'utf-8'), 'beta\n');
  });

  test('task canvas exposes recovery, governance, delivery, subagent, checkpoint, approval, and cost nodes', () => {
    const canvas = buildTaskCanvas([
      { node_id: 'build-1', tool_name: 'execute_shell', status: 'failure', summary: 'build failed' },
      { node_id: 'edit-2', tool_name: 'edit_file', status: 'success', summary: 'fixed', artifact_manifest: [{ path: 'src/a.ts', type: 'ts', action: 'updated' }], audit_decision: 'allowed' },
      { node_id: 'spawn-3', tool_name: 'spawn_subagent', status: 'success', subagent: { id: 'sub-1', skillName: 'research' } },
      { node_id: 'send-4', tool_name: 'send_file', status: 'success', delivery_evidence: [{ type: 'file', status: 'sent' }] },
    ], {
      sessionId: 'canvas-session', runId: 'run-1',
      execution: { checkpoint: { reason: 'await verification' }, approval: { status: 'pending' } },
      cost: { totalTokens: 42, estimatedCostUsd: 0.01 },
    });
    assert.ok(canvas.edges.some(edge => edge.relation === 'failure_causes_repair'));
    assert.ok(canvas.nodes.some(node => node.kind === 'artifact'));
    assert.ok(canvas.nodes.some(node => node.kind === 'authorization'));
    assert.ok(canvas.nodes.some(node => node.kind === 'subagent'));
    assert.ok(canvas.nodes.some(node => node.kind === 'delivery'));
    assert.ok(canvas.nodes.some(node => node.kind === 'checkpoint'));
    assert.ok(canvas.nodes.some(node => node.kind === 'approval'));
    assert.ok(canvas.nodes.some(node => node.kind === 'cost'));
    assert.match(renderTaskCanvasMermaid(canvas), /failure → repair/);
  });

  test('send_text and send_file return explicit delivery evidence', async () => {
    const sentText: Array<{ chatId: string; text: string }> = [];
    const sentFiles: Array<{ chatId: string; filePath: string; fileName: string }> = [];
    const manager = new ToolManager(testRoot, {
      surface: 'pet',
      channel: {
        chatId: 'pet-evidence-session',
        reply: async (chatId, text) => {
          sentText.push({ chatId, text });
        },
        sendFile: async (chatId, filePath, fileName) => {
          sentFiles.push({ chatId, filePath, fileName });
        },
      },
    });

    const text = await manager.executeTool(toolCall('send_text', {
      text: 'hello from tool evidence',
    }));

    assert.strictEqual(text.status, 'success');
    assert.deepStrictEqual(sentText, [{
      chatId: 'pet-evidence-session',
      text: 'hello from tool evidence',
    }]);
    assert.deepStrictEqual(text.deliveryEvidence, [{
      type: 'text',
      status: 'sent',
      surface: 'pet',
      chatId: 'pet-evidence-session',
      textPreview: 'hello from tool evidence',
      textLength: 24,
    }]);

    const filePath = path.join(testRoot, 'artifact.txt');
    fs.writeFileSync(filePath, 'artifact');
    const file = await manager.executeTool(toolCall('send_file', {
      file_path: 'artifact.txt',
      file_name: 'artifact.txt',
    }));

    assert.strictEqual(file.status, 'success');
    assert.deepStrictEqual(sentFiles, [{
      chatId: 'pet-evidence-session',
      filePath,
      fileName: 'artifact.txt',
    }]);
    assert.deepStrictEqual(file.artifactManifest, [{
      path: filePath,
      type: 'txt',
      action: 'sent',
    }]);
    assert.deepStrictEqual(file.deliveryEvidence, [{
      type: 'file',
      status: 'sent',
      surface: 'pet',
      chatId: 'pet-evidence-session',
      filePath,
      fileName: 'artifact.txt',
    }]);
  });

  test('inspect_evidence reads raw, ledger, and canvas references inside data/evidence', async () => {
    const manager = new ToolManager(testRoot);
    const evidenceRoot = path.join(testRoot, 'data', 'evidence');
    const rawDir = path.join(evidenceRoot, 'tool-results', '2026-06-17', 'session-a');
    const ledgerDir = path.join(evidenceRoot, 'tool-ledgers', '2026-06-17');
    fs.mkdirSync(rawDir, { recursive: true });
    fs.mkdirSync(ledgerDir, { recursive: true });
    const rawPath = path.join(rawDir, 'execute_shell-001-call-1.json');
    const ledgerPath = path.join(ledgerDir, 'session-a.jsonl');
    const canvasPath = path.join(ledgerDir, 'session-a.mmd');
    fs.writeFileSync(rawPath, JSON.stringify({
      schema_version: 1,
      entry_type: 'tool_result_raw',
      node_id: 'execute_shell-001-call-1',
      tool_name: 'execute_shell',
      status: 'failure',
      error_code: 'TEST_FAILED',
      content: 'AssertionError: expected 1 but actual 2',
    }), 'utf8');
    fs.writeFileSync(ledgerPath, JSON.stringify({
      schema_version: 1,
      entry_type: 'tool_call_summary',
      node_id: 'execute_shell-001-call-1',
      tool_name: 'execute_shell',
      status: 'failure',
      summary: 'focused test failed',
      result_ref: 'data/evidence/tool-results/2026-06-17/session-a/execute_shell-001-call-1.json',
    }) + '\n', 'utf8');
    fs.writeFileSync(canvasPath, 'flowchart LR\n    Start --> N_execute_shell\n', 'utf8');

    const summary = await manager.executeTool(toolCall('inspect_evidence', {
      node_id: 'execute_shell-001-call-1',
      ledger_path: 'data/evidence/tool-ledgers/2026-06-17/session-a.jsonl',
      canvas_path: 'data/evidence/tool-ledgers/2026-06-17/session-a.mmd',
    }));
    assert.strictEqual(summary.status, 'success');
    assert.match(String(summary.content), /evidence_node: execute_shell-001-call-1/);
    assert.match(String(summary.content), /AssertionError/);

    const raw = await manager.executeTool(toolCall('inspect_evidence', {
      raw_path: 'data/evidence/tool-results/2026-06-17/session-a/execute_shell-001-call-1.json',
      mode: 'raw',
    }));
    assert.strictEqual(raw.status, 'success');
    assert.match(String(raw.content), /evidence_raw:/);
    assert.match(String(raw.content), /TEST_FAILED/);

    const ledger = await manager.executeTool(toolCall('inspect_evidence', {
      ledger_path: 'data/evidence/tool-ledgers/2026-06-17/session-a.jsonl',
      mode: 'ledger',
    }));
    assert.strictEqual(ledger.status, 'success');
    assert.match(String(ledger.content), /tool_call_summary/);

    const canvas = await manager.executeTool(toolCall('inspect_evidence', {
      canvas_path: 'data/evidence/tool-ledgers/2026-06-17/session-a.mmd',
      mode: 'canvas',
    }));
    assert.strictEqual(canvas.status, 'success');
    assert.match(String(canvas.content), /flowchart LR/);
  });

  test('inspect_evidence rejects paths outside data/evidence', async () => {
    const manager = new ToolManager(testRoot);
    fs.writeFileSync(path.join(testRoot, 'notes.txt'), 'not evidence', 'utf8');

    const result = await manager.executeTool(toolCall('inspect_evidence', {
      raw_path: 'notes.txt',
      mode: 'raw',
    }));

    assert.strictEqual(result.status, 'failure');
    assert.strictEqual(result.errorCode, 'TOOL_EXECUTION_ERROR');
    assert.match(String(result.content), /data\/evidence/);
  });

  test('inspect_evidence blocks cross-tenant raw evidence reads', async () => {
    const manager = new ToolManager(testRoot, {
      tenantId: 'tenant-a',
      workspaceId: 'workspace-a',
    });
    const evidenceRoot = path.join(testRoot, 'data', 'evidence');
    const rawDir = path.join(evidenceRoot, 'tool-results', '2026-06-18', 'session-b');
    fs.mkdirSync(rawDir, { recursive: true });
    const rawPath = path.join(rawDir, 'execute_shell-tenant-b.json');
    fs.writeFileSync(rawPath, JSON.stringify({
      schema_version: 1,
      entry_type: 'tool_result_raw',
      node_id: 'execute_shell-tenant-b',
      tool_name: 'execute_shell',
      status: 'success',
      identity: {
        tenantId: 'tenant-b',
        workspaceId: 'workspace-a',
      },
      content: 'tenant-b private output',
    }), 'utf8');

    const result = await manager.executeTool(toolCall('inspect_evidence', {
      raw_path: 'data/evidence/tool-results/2026-06-18/session-b/execute_shell-tenant-b.json',
      mode: 'raw',
    }));

    assert.strictEqual(result.status, 'blocked');
    assert.strictEqual(result.errorCode, 'CROSS_TENANT_EVIDENCE_ACCESS');
    assert.doesNotMatch(String(result.content), /tenant-b private output/);
  });

  test('inspect_evidence blocks cross-tenant ledger reads', async () => {
    const manager = new ToolManager(testRoot, {
      tenantId: 'tenant-a',
      workspaceId: 'workspace-a',
    });
    const ledgerDir = path.join(testRoot, 'data', 'evidence', 'tool-ledgers', '2026-06-18');
    fs.mkdirSync(ledgerDir, { recursive: true });
    const ledgerPath = path.join(ledgerDir, 'session-b.jsonl');
    fs.writeFileSync(ledgerPath, JSON.stringify({
      schema_version: 1,
      entry_type: 'tool_call_summary',
      node_id: 'execute_shell-tenant-b',
      tool_name: 'execute_shell',
      status: 'success',
      identity: {
        tenantId: 'tenant-b',
        workspaceId: 'workspace-a',
      },
      summary: 'tenant-b private summary',
    }) + '\n', 'utf8');

    const result = await manager.executeTool(toolCall('inspect_evidence', {
      ledger_path: 'data/evidence/tool-ledgers/2026-06-18/session-b.jsonl',
      mode: 'ledger',
    }));

    assert.strictEqual(result.status, 'blocked');
    assert.strictEqual(result.errorCode, 'CROSS_TENANT_EVIDENCE_ACCESS');
    assert.doesNotMatch(String(result.content), /tenant-b private summary/);
  });

  test('inspect_evidence supports a configured evidence root outside the workspace', async () => {
    const originalEvidenceRoot = process.env.XIAOBA_EVIDENCE_ROOT;
    const externalEvidenceRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'xiaoba-external-evidence-'));
    try {
      process.env.XIAOBA_EVIDENCE_ROOT = externalEvidenceRoot;
      const manager = new ToolManager(testRoot);
      const rawDir = path.join(externalEvidenceRoot, 'tool-results', '2026-06-17', 'session-outside');
      fs.mkdirSync(rawDir, { recursive: true });
      const rawPath = path.join(rawDir, 'execute_shell-001-call-1.json');
      fs.writeFileSync(rawPath, JSON.stringify({
        schema_version: 1,
        entry_type: 'tool_result_raw',
        node_id: 'execute_shell-001-call-1',
        tool_name: 'execute_shell',
        status: 'success',
        privacy: { redacted: true },
        content: 'external evidence root works',
      }), 'utf8');

      const result = await manager.executeTool(toolCall('inspect_evidence', {
        raw_path: rawPath,
        mode: 'raw',
      }));

      assert.strictEqual(result.status, 'success');
      assert.match(String(result.content), /external evidence root works/);

      const blocked = await manager.executeTool(toolCall('inspect_evidence', {
        raw_path: path.join(testRoot, 'not-evidence.json'),
        mode: 'raw',
      }));
      assert.strictEqual(blocked.status, 'failure');
      assert.match(String(blocked.content), /data\/evidence/);
    } finally {
      if (originalEvidenceRoot === undefined) {
        delete process.env.XIAOBA_EVIDENCE_ROOT;
      } else {
        process.env.XIAOBA_EVIDENCE_ROOT = originalEvidenceRoot;
      }
      fs.rmSync(externalEvidenceRoot, { recursive: true, force: true });
    }
  });

  test('mysql evidence backend stores shared raw, ledger, and canvas references', async () => {
    const originalBackend = process.env.XIAOBA_EVIDENCE_BACKEND;
    const originalDsn = process.env.XIAOBA_MYSQL_DSN;
    const rows = new Map<string, { text_payload: string }>();
    setMysqlEvidenceModuleForTest({
      createPool: () => ({
        execute: async (sql: string, params: any[] = []) => {
          if (/INSERT INTO xiaoba_task_evidence_objects/.test(sql) && /CONCAT/.test(sql)) {
            const [referencePath] = params;
            const line = params[5];
            const existing = rows.get(referencePath)?.text_payload || '';
            rows.set(referencePath, { text_payload: existing + line });
            return [];
          }
          if (/INSERT INTO xiaoba_task_evidence_objects/.test(sql)) {
            const [referencePath] = params;
            const textPayload = params[12];
            rows.set(referencePath, { text_payload: textPayload });
            return [];
          }
          if (/SELECT text_payload/.test(sql)) {
            const row = rows.get(params[0]);
            return [row ? [row] : []];
          }
          if (/SELECT reference_path/.test(sql)) {
            return [rows.has(params[0]) ? [{ reference_path: params[0] }] : []];
          }
          return [];
        },
      }),
    });

    try {
      process.env.XIAOBA_EVIDENCE_BACKEND = 'mysql';
      process.env.XIAOBA_MYSQL_DSN = 'mysql://user:pass@127.0.0.1:3306/xiaoba';

      const recorded = await recordToolEvidence({
        tool_call_id: 'call-mysql',
        role: 'tool',
        name: 'execute_shell',
        content: 'mysql shared evidence works',
        ok: true,
        status: 'success',
      }, {
        sessionId: 'session-mysql',
        turn: 1,
        toolCall: toolCall('execute_shell', {}),
      });

      assert.strictEqual(recorded.evidenceReference?.backend, 'mysql');
      assert.match(recorded.evidenceReference!.rawPath, /^mysql:\/\/evidence\/raw\//);
      assert.ok(rows.has(recorded.evidenceReference!.rawPath));
      assert.ok(rows.has(recorded.evidenceReference!.ledgerPath));
      assert.ok(rows.has(recorded.evidenceReference!.canvasPath));

      const manager = new ToolManager(testRoot);
      const raw = await manager.executeTool(toolCall('inspect_evidence', {
        raw_path: recorded.evidenceReference!.rawPath,
        mode: 'raw',
      }));
      assert.strictEqual(raw.status, 'success');
      assert.match(String(raw.content), /mysql shared evidence works/);

      const ledger = await manager.executeTool(toolCall('inspect_evidence', {
        ledger_path: recorded.evidenceReference!.ledgerPath,
        mode: 'ledger',
      }));
      assert.strictEqual(ledger.status, 'success');
      assert.match(String(ledger.content), /tool_call_summary/);

      const canvas = await manager.executeTool(toolCall('inspect_evidence', {
        canvas_path: recorded.evidenceReference!.canvasPath,
        mode: 'canvas',
      }));
      assert.strictEqual(canvas.status, 'success');
      assert.match(String(canvas.content), /flowchart LR/);
    } finally {
      setMysqlEvidenceModuleForTest(null);
      if (originalBackend === undefined) delete process.env.XIAOBA_EVIDENCE_BACKEND;
      else process.env.XIAOBA_EVIDENCE_BACKEND = originalBackend;
      if (originalDsn === undefined) delete process.env.XIAOBA_MYSQL_DSN;
      else process.env.XIAOBA_MYSQL_DSN = originalDsn;
    }
  });

  test('reviewer eval prepare returns explicit artifact manifests', async () => {
    const projectRoot = path.join(testRoot, 'project');
    fs.mkdirSync(projectRoot, { recursive: true });
    fs.writeFileSync(path.join(projectRoot, 'package.json'), JSON.stringify({
      name: 'reviewer-evidence-project',
      scripts: { test: 'node --version' },
    }), 'utf-8');

    const output = await new ReviewerEvalPrepareTool().execute({
      cwd: projectRoot,
      review_id: 'review-evidence',
      output_dir: path.join(testRoot, 'review-run'),
      request: 'review evidence coverage',
    }, {
      workingDirectory: testRoot,
      conversationHistory: [],
      surface: 'agent',
    });

    assert.strictEqual(output.status, 'success');
    assert.strictEqual(output.ok, true);
    assert.ok(output.artifactManifest?.some(item => item.path.endsWith('review-eval-plan.md')));
    assert.ok(output.artifactManifest?.some(item => item.path.endsWith('test-matrix.md')));
    assert.ok(output.artifactManifest?.every(item => item.action === 'created'));
  });

  test('reviewer module test returns report and log artifact manifests', async () => {
    const output = await new ReviewerModuleTestTool().execute({
      cwd: testRoot,
      run_id: 'module-evidence',
      tests: [{
        name: 'node-smoke',
        command: `${JSON.stringify(process.execPath)} -e "console.log('module-ok')"`,
      }],
    }, {
      workingDirectory: testRoot,
      conversationHistory: [],
      surface: 'agent',
    });

    assert.strictEqual(output.status, 'success');
    assert.strictEqual(output.ok, true);
    assert.ok(output.artifactManifest?.some(item => item.path.endsWith('report.json')));
    assert.ok(output.artifactManifest?.some(item => item.path.endsWith('.stdout.log')));
    assert.ok(output.artifactManifest?.some(item => item.path.endsWith('.stderr.log')));
  });

  test('codex job status returns explicit job artifact manifests', async () => {
    const jobId = 'codex-evidence';
    const jobDir = path.join(process.cwd(), 'data', 'codex-jobs', jobId);
    try {
      const paths = {
        dir: jobDir,
        job: path.join(jobDir, 'job.json'),
        events: path.join(jobDir, 'events.jsonl'),
        stderr: path.join(jobDir, 'stderr.log'),
        lastMessage: path.join(jobDir, 'last-message.txt'),
      };
      fs.mkdirSync(jobDir, { recursive: true });
      fs.writeFileSync(paths.events, '', 'utf-8');
      fs.writeFileSync(paths.stderr, '', 'utf-8');
      fs.writeFileSync(paths.lastMessage, 'done', 'utf-8');
      fs.writeFileSync(paths.job, JSON.stringify({
        version: 1,
        jobId,
        kind: 'start',
        status: 'completed',
        cwd: testRoot,
        prompt: 'evidence',
        command: 'codex',
        args: [],
        timeoutMs: 1000,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        startedAt: new Date().toISOString(),
        completedAt: new Date().toISOString(),
        eventCount: 0,
        paths,
      }, null, 2), 'utf-8');
      await TaskStore.getInstance().saveTask('codex_job', jobId, JSON.parse(fs.readFileSync(paths.job, 'utf-8')));

      const output = await new CodexJobStatusTool().execute({ job_id: jobId }, {
        workingDirectory: testRoot,
        conversationHistory: [],
        surface: 'agent',
      });

      assert.notStrictEqual(typeof output, 'string');
      const structured = output as Exclude<typeof output, string>;
      assert.strictEqual(structured.status, 'success');
      assert.ok(structured.artifactManifest?.some(item => item.path.endsWith('job.json')));
      assert.ok(structured.artifactManifest?.some(item => item.path.endsWith('events.jsonl')));
      assert.ok(structured.artifactManifest?.some(item => item.path.endsWith('stderr.log')));
      assert.ok(structured.artifactManifest?.some(item => item.path.endsWith('last-message.txt')));
    } finally {
      await TaskStore.getInstance().deleteTask('codex_job', jobId);
      fs.rmSync(jobDir, { recursive: true, force: true });
    }
  });

  test('engineer task status returns explicit task artifact manifests', async () => {
    const previousCwd = process.cwd();
    process.chdir(testRoot);
    try {
      const taskId = 'engineer-evidence';
      const taskDir = path.join(testRoot, 'data', 'engineer-tasks', taskId);
      const artifacts = {
        dir: taskDir,
        task: path.join(taskDir, 'task.json'),
        plan: path.join(taskDir, 'plan.md'),
        validation: path.join(taskDir, 'validation.md'),
        finalSummary: path.join(taskDir, 'final-summary.md'),
      };
      fs.mkdirSync(taskDir, { recursive: true });
      fs.writeFileSync(artifacts.plan, '# plan\n', 'utf-8');
      fs.writeFileSync(artifacts.validation, '# validation\n', 'utf-8');
      fs.writeFileSync(artifacts.finalSummary, '# summary\n', 'utf-8');
      fs.writeFileSync(artifacts.task, JSON.stringify({
        version: 1,
        taskId,
        status: 'blocked',
        route: 'codex_start',
        cwd: testRoot,
        request: 'evidence',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        validation: {
          status: 'not_configured',
          commands: [],
          source: 'not_configured',
          reasons: [],
          timeoutMs: 1000,
          results: [],
        },
        artifacts,
      }, null, 2), 'utf-8');
      await TaskStore.getInstance().saveTask('engineer_task', taskId, JSON.parse(fs.readFileSync(artifacts.task, 'utf-8')));

      const output = await new EngineerTaskStatusTool().execute({ task_id: taskId }, {
        workingDirectory: testRoot,
        conversationHistory: [],
        surface: 'agent',
      });

      assert.notStrictEqual(typeof output, 'string');
      const structured = output as Exclude<typeof output, string>;
      assert.strictEqual(structured.status, 'blocked');
      assert.strictEqual(structured.ok, false);
      assert.ok(structured.artifactManifest?.some(item => item.path.endsWith('task.json')));
      assert.ok(structured.artifactManifest?.some(item => item.path.endsWith('plan.md')));
      assert.ok(structured.artifactManifest?.some(item => item.path.endsWith('validation.md')));
      assert.ok(structured.artifactManifest?.some(item => item.path.endsWith('final-summary.md')));
    } finally {
      await TaskStore.getInstance().deleteTask('engineer_task', 'engineer-evidence');
      process.chdir(previousCwd);
    }
  });

  test('inspector batch tools return structured blocked states', async () => {
    const originalAutoDevServerUrl = process.env.AUTODEV_SERVER_URL;
    const originalXiaoBaAutoDevServerUrl = process.env.XIAOBA_AUTODEV_SERVER_URL;
    delete process.env.AUTODEV_SERVER_URL;
    delete process.env.XIAOBA_AUTODEV_SERVER_URL;
    try {
      const runBatch = await new RunInspectorBatchTool().execute({}, {
        workingDirectory: testRoot,
        conversationHistory: [],
        surface: 'agent',
      });
      assert.strictEqual(runBatch.status, 'blocked');
      assert.strictEqual(runBatch.ok, false);
      assert.strictEqual(runBatch.errorCode, 'AUTODEV_NOT_CONFIGURED');

      const pendingBatch = await new RunPendingLogBatchTool().execute({}, {
        workingDirectory: testRoot,
        conversationHistory: [],
        surface: 'agent',
      });
      assert.strictEqual(pendingBatch.status, 'blocked');
      assert.strictEqual(pendingBatch.ok, false);
      assert.strictEqual(pendingBatch.errorCode, 'AUTODEV_NOT_CONFIGURED');

      const inspectPending = await new InspectPendingLogsTool().execute({}, {
        workingDirectory: testRoot,
        conversationHistory: [],
        surface: 'agent',
      });
      assert.strictEqual(inspectPending.status, 'blocked');
      assert.strictEqual(inspectPending.ok, false);
      assert.strictEqual(inspectPending.errorCode, 'AUTODEV_NOT_CONFIGURED');
    } finally {
      restoreEnv('AUTODEV_SERVER_URL', originalAutoDevServerUrl);
      restoreEnv('XIAOBA_AUTODEV_SERVER_URL', originalXiaoBaAutoDevServerUrl);
    }
  });
});

function restoreEnv(name: string, value: string | undefined): void {
  if (typeof value === 'string') {
    process.env[name] = value;
  } else {
    delete process.env[name];
  }
}
