#!/usr/bin/env node

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

const root = path.resolve(process.argv[2] || path.join('memory', 'sessions'));
const REQUIRED_SECTIONS = [
  'Stable Preferences',
  'Work Habits',
  'Instructions',
  'Facts',
];
const TRANSIENT_PATTERN = /(当前任务|这次任务|下一步|待办|todo|刚才|本轮|临时|报错|失败|修复|实现|运行测试|npm test|文件路径|commit|pull request|\bPR\b)/i;
const SECRET_PATTERNS = [
  { id: 'api_key_assignment', pattern: /\b[A-Z0-9_]*(?:API_KEY|APP_SECRET|SECRET|TOKEN|PASSWORD)\b\s*[:=]\s*["']?[^"'\s]{8,}/i },
  { id: 'bearer_token', pattern: /\bBearer\s+[A-Za-z0-9._~+/=-]{16,}/i },
  { id: 'openai_key', pattern: /\bsk-[A-Za-z0-9_-]{16,}/i },
];

const failures = [];
let filesChecked = 0;
let recordsChecked = 0;

function addFailure(file, line, reason) {
  failures.push({ file, line, reason });
}

function listMemoryFiles(dir) {
  if (!existsSync(dir)) {
    return [];
  }

  const files = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...listMemoryFiles(fullPath));
    } else if (entry.isFile() && entry.name === 'MEMORY.md') {
      files.push(fullPath);
    }
  }
  return files;
}

function frontmatter(raw) {
  const match = raw.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  const result = {};
  if (!match) {
    return result;
  }
  for (const line of match[1].split(/\r?\n/)) {
    const parts = line.split(':');
    if (parts.length < 2) {
      continue;
    }
    const key = parts.shift().trim();
    result[key] = parts.join(':').trim();
  }
  return result;
}

function scanRecord(file, lineNumber, line) {
  recordsChecked++;
  const text = line.replace(/^-\s*/, '').replace(/\s*<!--.*?-->\s*$/, '').trim();
  if (!text || text === '_None yet._') {
    return;
  }

  if (text.length > 500) {
    addFailure(file, lineNumber, 'memory record exceeds 500 characters');
  }

  if (TRANSIENT_PATTERN.test(text)) {
    addFailure(file, lineNumber, 'memory record looks transient/task-local');
  }

  for (const rule of SECRET_PATTERNS) {
    if (rule.pattern.test(text)) {
      addFailure(file, lineNumber, `privacy:${rule.id}`);
    }
  }

  if (!/<!--.*id:.*-->/.test(line)) {
    addFailure(file, lineNumber, 'memory record missing id metadata');
  }
}

for (const file of listMemoryFiles(root)) {
  filesChecked++;
  const raw = readFileSync(file, 'utf-8');
  const meta = frontmatter(raw);
  if (meta.version !== '1') addFailure(file, 1, 'frontmatter version must be 1');
  if (meta.scope !== 'session-person') addFailure(file, 1, 'frontmatter scope must be session-person');
  if (meta.loadPolicy !== 'on_demand') addFailure(file, 1, 'frontmatter loadPolicy must be on_demand');
  if (!meta.sessionKeyHash) addFailure(file, 1, 'frontmatter missing sessionKeyHash');
  if (!meta.updatedAt) addFailure(file, 1, 'frontmatter missing updatedAt');

  for (const section of REQUIRED_SECTIONS) {
    if (!new RegExp(`^##\\s+${section}\\s*$`, 'm').test(raw)) {
      addFailure(file, 1, `missing section: ${section}`);
    }
  }

  raw.split(/\r?\n/).forEach((line, index) => {
    if (line.trim().startsWith('- ')) {
      scanRecord(file, index + 1, line.trim());
    }
  });
}

if (failures.length > 0) {
  console.error(`memory-audit failed: ${failures.length} issue(s)`);
  for (const failure of failures.slice(0, 50)) {
    console.error(`- ${failure.file}:${failure.line} ${failure.reason}`);
  }
  if (failures.length > 50) {
    console.error(`... ${failures.length - 50} more`);
  }
  process.exit(1);
}

console.log(`memory-audit passed: files=${filesChecked}, records=${recordsChecked}, root=${root}`);
