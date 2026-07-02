import { describe, test } from 'node:test';
import * as assert from 'node:assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { spawnSync } from 'child_process';

describe('contract smoke gate', () => {
  test('passes valid session JSONL and fails missing tool status', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'xiaoba-contract-'));
    const validDir = path.join(root, 'valid');
    const invalidDir = path.join(root, 'invalid');
    fs.mkdirSync(validDir, { recursive: true });
    fs.mkdirSync(invalidDir, { recursive: true });

    fs.writeFileSync(
      path.join(validDir, 'session.jsonl'),
      JSON.stringify({
        schema_version: 2,
        entry_type: 'turn',
        turn_id: 'demo.turn.1',
        turn: 1,
        timestamp: new Date().toISOString(),
        session_id: 'demo',
        session_type: 'chat',
        user: { text: 'create a file' },
        assistant: {
          text: 'done',
          tool_calls: [
            {
              id: 'call-1',
              tool_call_id: 'call-1',
              name: 'write_file',
              arguments: { file_path: 'output/report.md' },
              result: '成功创建文件: output/report.md',
              status: 'success',
              artifact_manifest: [
                { path: 'output/report.md', type: 'md', action: 'created' },
              ],
            },
          ],
        },
        tokens: { prompt: 1, completion: 1 },
      }) + '\n',
    );

    fs.writeFileSync(
      path.join(invalidDir, 'session.jsonl'),
      JSON.stringify({
        schema_version: 2,
        entry_type: 'turn',
        turn_id: 'demo.turn.1',
        turn: 1,
        timestamp: new Date().toISOString(),
        session_id: 'demo',
        session_type: 'chat',
        user: { text: 'run tool' },
        assistant: {
          text: '',
          tool_calls: [
            { id: 'call-1', name: 'execute_shell', arguments: {}, result: 'ok' },
          ],
        },
        tokens: { prompt: 1, completion: 1 },
      }) + '\n',
    );

    try {
      const valid = spawnSync(process.execPath, ['scripts/contract-smoke.mjs', validDir], {
        cwd: process.cwd(),
        encoding: 'utf-8',
      });
      assert.equal(valid.status, 0, valid.stderr || valid.stdout);
      assert.match(valid.stdout, /contract-smoke passed/);

      const invalid = spawnSync(process.execPath, ['scripts/contract-smoke.mjs', invalidDir], {
        cwd: process.cwd(),
        encoding: 'utf-8',
      });
      assert.notEqual(invalid.status, 0);
      assert.match(invalid.stderr, /missing status/);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  test('scans local task evidence for privacy and raw-evidence contract fields', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'xiaoba-contract-evidence-'));
    const logsRoot = path.join(root, 'logs', 'sessions');
    const evidenceRoot = path.join(root, 'data', 'evidence');
    const scriptPath = path.join(process.cwd(), 'scripts', 'contract-smoke.mjs');
    const rawDir = path.join(evidenceRoot, 'tool-results', '2026-06-17', 'session-a');
    const ledgerDir = path.join(evidenceRoot, 'tool-ledgers', '2026-06-17');
    fs.mkdirSync(logsRoot, { recursive: true });
    fs.mkdirSync(rawDir, { recursive: true });
    fs.mkdirSync(ledgerDir, { recursive: true });

    fs.writeFileSync(path.join(logsRoot, 'session.jsonl'), '');
    fs.writeFileSync(path.join(rawDir, 'ok.json'), JSON.stringify({
      schema_version: 1,
      entry_type: 'tool_result_raw',
      node_id: 'execute_shell-001-call-1',
      tool_name: 'execute_shell',
      status: 'success',
      privacy: { redacted: true },
      content: 'token=[REDACTED] path=C:\\Users\\[USER]\\repo host=[REDACTED_IP]',
    }));
    fs.writeFileSync(path.join(ledgerDir, 'ok.jsonl'), JSON.stringify({
      schema_version: 1,
      entry_type: 'tool_call_summary',
      node_id: 'execute_shell-001-call-1',
      result_ref: 'data/evidence/tool-results/2026-06-17/session-a/ok.json',
    }) + '\n');

    try {
      const valid = spawnSync(process.execPath, [scriptPath], {
        cwd: root,
        encoding: 'utf-8',
        env: {
          ...process.env,
          XIAOBA_CONTRACT_EVIDENCE_ROOT: evidenceRoot,
        },
      });
      assert.equal(valid.status, 0, valid.stderr || valid.stdout);
      assert.match(valid.stdout, /evidence_files=2/);

      fs.writeFileSync(path.join(rawDir, 'bad.json'), JSON.stringify({
        schema_version: 1,
        entry_type: 'tool_result_raw',
        node_id: 'execute_shell-002-call-2',
        tool_name: 'execute_shell',
        status: 'success',
        content: 'token=super-secret-token path=C:\\Users\\alice\\repo host=10.1.2.3',
      }));

      const invalid = spawnSync(process.execPath, [scriptPath], {
        cwd: root,
        encoding: 'utf-8',
        env: {
          ...process.env,
          XIAOBA_CONTRACT_EVIDENCE_ROOT: evidenceRoot,
        },
      });
      assert.notEqual(invalid.status, 0);
      assert.match(invalid.stderr, /privacy:/);
      assert.match(invalid.stderr, /privacy\.redacted/);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});
