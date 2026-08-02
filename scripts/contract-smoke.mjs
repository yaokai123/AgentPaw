#!/usr/bin/env node

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

const DEFAULT_ROOT = path.resolve('logs', 'sessions');
const root = path.resolve(process.argv[2] || process.env.XIAOBA_CONTRACT_LOG_ROOT || DEFAULT_ROOT);
const defaultEvidenceRoot = path.resolve('data', 'evidence');
const evidenceRoot = path.resolve(process.env.XIAOBA_CONTRACT_EVIDENCE_ROOT || defaultEvidenceRoot);
const shouldScanEvidence = process.env.XIAOBA_CONTRACT_SCAN_EVIDENCE !== 'false'
  && process.argv.length <= 2
  && existsSync(evidenceRoot);
const MAX_RESULT_LENGTH = Number(process.env.XIAOBA_CONTRACT_MAX_TOOL_RESULT_LENGTH || 10000);
const SECRET_PATTERNS = [
  { id: 'api_key_assignment', pattern: /\b[A-Z0-9_]*(?:API_KEY|APP_SECRET|SECRET|TOKEN|PASSWORD)\b\s*[:=]\s*["']?(?!\[(?:REDACTED|REDACTED_[A-Z_]+)\])[^"'\s]{8,}/i },
  { id: 'bearer_token', pattern: /\bBearer\s+[A-Za-z0-9._~+/=-]{16,}/i },
  { id: 'openai_key', pattern: /\bsk-[A-Za-z0-9_-]{16,}/i },
];
const EVIDENCE_SECRET_PATTERNS = [
  ...SECRET_PATTERNS,
  { id: 'private_ip', pattern: /\b(?:10\.\d{1,3}\.\d{1,3}\.\d{1,3}|127\.\d{1,3}\.\d{1,3}\.\d{1,3}|169\.254\.\d{1,3}\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3})\b/ },
  { id: 'windows_user_path', pattern: /[A-Za-z]:[\\/]+Users[\\/]+(?!\[USER\])[^\\/\\\s"']+/ },
  { id: 'unix_user_path', pattern: /\/(?:Users|home|share\/home)\/(?!\[USER\])[^/\s"']+/ },
];

const failures = [];
let filesChecked = 0;
let entriesChecked = 0;
let evidenceFilesChecked = 0;

function addFailure(file, line, reason) {
  failures.push({ file, line, reason });
}

function listJsonlFiles(dir) {
  if (!existsSync(dir)) {
    return [];
  }

  const files = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...listJsonlFiles(fullPath));
    } else if (entry.isFile() && entry.name.endsWith('.jsonl')) {
      files.push(fullPath);
    }
  }
  return files;
}

function listEvidenceFiles(dir) {
  if (!existsSync(dir)) {
    return [];
  }

  const files = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...listEvidenceFiles(fullPath));
    } else if (
      entry.isFile()
      && (
        entry.name.endsWith('.json')
        || entry.name.endsWith('.jsonl')
        || entry.name.endsWith('.mmd')
      )
    ) {
      files.push(fullPath);
    }
  }
  return files;
}

function scanPrivacy(file, lineNumber, value, rules = SECRET_PATTERNS) {
  const text = typeof value === 'string' ? value : JSON.stringify(value);
  for (const rule of rules) {
    if (rule.pattern.test(text)) {
      addFailure(file, lineNumber, `privacy:${rule.id}`);
    }
  }
}

function validateToolCall(file, lineNumber, toolCall) {
  if (!toolCall || typeof toolCall !== 'object') {
    addFailure(file, lineNumber, 'tool_call must be an object');
    return;
  }

  if (!toolCall.tool_call_id && !toolCall.id) {
    addFailure(file, lineNumber, 'tool_call is missing tool_call_id/id');
  }

  if (!toolCall.name || typeof toolCall.name !== 'string') {
    addFailure(file, lineNumber, 'tool_call is missing name');
  }

  if (!toolCall.status) {
    addFailure(file, lineNumber, `tool_call ${toolCall.name || 'unknown'} is missing status`);
  }

  if (toolCall.status === 'failure' && !toolCall.error_code) {
    addFailure(file, lineNumber, `failed tool_call ${toolCall.name || 'unknown'} is missing error_code`);
  }

  if (typeof toolCall.result === 'string' && toolCall.result.length > MAX_RESULT_LENGTH + 20) {
    addFailure(file, lineNumber, `tool_call ${toolCall.name || 'unknown'} result exceeds max contract length`);
  }

  if (/^(write_file|edit_file|send_file)$/i.test(toolCall.name || '')) {
    const manifest = Array.isArray(toolCall.artifact_manifest) ? toolCall.artifact_manifest : [];
    if (toolCall.status !== 'failure' && manifest.length === 0) {
      addFailure(file, lineNumber, `artifact tool ${toolCall.name} is missing artifact_manifest`);
    }
  }

  if (toolCall.name === 'send_file' && toolCall.status !== 'failure') {
    const receipt = toolCall.delivery_receipt;
    if (!receipt || receipt.schemaVersion !== 1 || !receipt.receiptId || receipt.type !== 'file') {
      addFailure(file, lineNumber, 'send_file is missing a valid delivery_receipt');
    } else if (!['accepted', 'failed'].includes(receipt.status)) {
      addFailure(file, lineNumber, 'delivery_receipt has an invalid status');
    }
  }
}

function validateEntry(file, lineNumber, entry) {
  if (!entry || typeof entry !== 'object') {
    addFailure(file, lineNumber, 'entry must be an object');
    return;
  }

  if (!entry.schema_version) {
    addFailure(file, lineNumber, 'entry is missing schema_version');
  }

  if (!entry.entry_type) {
    addFailure(file, lineNumber, 'entry is missing entry_type');
  }

  if (!entry.session_id || !entry.session_type) {
    addFailure(file, lineNumber, 'entry is missing session_id/session_type');
  }

  if (entry.entry_type === 'turn') {
    if (!entry.turn_id) {
      addFailure(file, lineNumber, 'turn entry is missing turn_id');
    }
    const toolCalls = entry.assistant?.tool_calls;
    if (!Array.isArray(toolCalls)) {
      addFailure(file, lineNumber, 'turn entry assistant.tool_calls must be an array');
    } else {
      for (const toolCall of toolCalls) {
        validateToolCall(file, lineNumber, toolCall);
      }
    }
  }

  scanPrivacy(file, lineNumber, entry);
}

function validateEvidenceJson(file, lineNumber, parsed) {
  if (parsed?.entry_type === 'tool_result_raw') {
    if (!parsed.node_id || !parsed.tool_name) {
      addFailure(file, lineNumber, 'raw evidence is missing node_id/tool_name');
    }
    if (!parsed.privacy?.redacted) {
      addFailure(file, lineNumber, 'raw evidence is missing privacy.redacted=true');
    }
    if (typeof parsed.content === 'string' && parsed.content.length > Number(process.env.XIAOBA_CONTRACT_MAX_RAW_EVIDENCE_LENGTH || 200000)) {
      addFailure(file, lineNumber, 'raw evidence exceeds max contract length');
    }
  }
  if (parsed?.entry_type === 'tool_call_summary') {
    if (!parsed.node_id || !parsed.result_ref) {
      addFailure(file, lineNumber, 'ledger evidence is missing node_id/result_ref');
    }
  }
}

function validateEvidenceFile(file) {
  evidenceFilesChecked++;
  const text = readFileSync(file, 'utf-8');
  scanPrivacy(file, 1, text, EVIDENCE_SECRET_PATTERNS);

  if (file.endsWith('.json')) {
    try {
      validateEvidenceJson(file, 1, JSON.parse(text));
    } catch (error) {
      addFailure(file, 1, `invalid evidence JSON: ${error.message}`);
    }
    return;
  }

  if (file.endsWith('.jsonl')) {
    text.split(/\r?\n/).forEach((line, index) => {
      if (!line.trim()) return;
      try {
        validateEvidenceJson(file, index + 1, JSON.parse(line));
      } catch (error) {
        addFailure(file, index + 1, `invalid evidence JSONL: ${error.message}`);
      }
    });
  }
}

const files = listJsonlFiles(root);
for (const file of files) {
  filesChecked++;
  const lines = readFileSync(file, 'utf-8').split(/\r?\n/);
  lines.forEach((line, index) => {
    if (!line.trim()) {
      return;
    }
    const lineNumber = index + 1;
    entriesChecked++;
    try {
      validateEntry(file, lineNumber, JSON.parse(line));
    } catch (error) {
      addFailure(file, lineNumber, `invalid JSONL: ${error.message}`);
    }
  });
}

if (shouldScanEvidence) {
  for (const file of listEvidenceFiles(evidenceRoot)) {
    validateEvidenceFile(file);
  }
}

if (failures.length > 0) {
  console.error(`contract-smoke failed: ${failures.length} issue(s)`);
  for (const failure of failures.slice(0, 50)) {
    console.error(`- ${failure.file}:${failure.line} ${failure.reason}`);
  }
  if (failures.length > 50) {
    console.error(`... ${failures.length - 50} more`);
  }
  process.exit(1);
}

console.log(`contract-smoke passed: files=${filesChecked}, entries=${entriesChecked}, root=${root}, evidence_files=${evidenceFilesChecked}`);
