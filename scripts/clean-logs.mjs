#!/usr/bin/env node

import fs from 'node:fs';
import path from 'node:path';
import { cleanMysqlTaskEvidence } from './lib/mysql-task-evidence-retention.mjs';
import { cleanMysqlToolAudit } from './lib/mysql-tool-audit-retention.mjs';
import { cleanMysqlCostEvents } from './lib/mysql-cost-events-retention.mjs';

const projectRoot = process.cwd();
const now = Date.now();
const dryRun = process.argv.includes('--dry-run');
const sessionLogRetentionDays = readNumber('XIAOBA_SESSION_LOG_RETENTION_DAYS', 30);
const dataRetentionDays = readNumber('XIAOBA_DATA_RETENTION_DAYS', 14);
const legacyLogRetentionDays = readNumber('XIAOBA_LEGACY_LOG_RETENTION_DAYS', 7);
const evidenceRetentionDays = readNumber('XIAOBA_EVIDENCE_RETENTION_DAYS', dataRetentionDays);
const toolAuditRetentionDays = readNumber('XIAOBA_TOOL_AUDIT_RETENTION_DAYS', 180);
const costEventRetentionDays = readNumber('XIAOBA_COST_RETENTION_DAYS', 180);

const targets = [
  {
    label: 'session JSONL logs',
    root: path.join(projectRoot, 'logs', 'sessions'),
    retentionDays: sessionLogRetentionDays,
    filePredicate: file => file.endsWith('.jsonl') || file.endsWith('.log'),
    removeEmptyDirs: true,
  },
  {
    label: 'legacy runtime logs',
    root: path.join(projectRoot, 'logs'),
    retentionDays: legacyLogRetentionDays,
    filePredicate: file => file.endsWith('.log'),
    dirPredicate: relative => /^\d{4}-\d{2}-\d{2}(?:[\\/]|$)/.test(relative),
    removeEmptyDirs: true,
  },
  {
    label: 'release gate reports',
    root: path.join(projectRoot, 'data', 'release-gates'),
    retentionDays: dataRetentionDays,
    filePredicate: file => file.endsWith('.json'),
    removeEmptyDirs: true,
  },
  {
    label: 'replay run artifacts',
    root: path.join(projectRoot, 'data'),
    retentionDays: dataRetentionDays,
    filePredicate: () => true,
    dirPredicate: relative => /^(replay-smoke|replay-agent-session|replay-product)(?:[\\/]|$)/.test(relative),
    removeEmptyDirs: true,
  },
  {
    label: 'task evidence artifacts',
    root: path.join(projectRoot, 'data', 'evidence'),
    retentionDays: evidenceRetentionDays,
    filePredicate: file => file.endsWith('.json') || file.endsWith('.jsonl') || file.endsWith('.mmd'),
    removeEmptyDirs: true,
  },
  {
    label: 'cost event logs',
    root: path.join(projectRoot, 'data', 'cost', 'events'),
    retentionDays: costEventRetentionDays,
    filePredicate: file => file.endsWith('.jsonl'),
    removeEmptyDirs: true,
  },
];

let deletedCount = 0;
let totalSize = 0;

await main();

async function main() {
  console.log(`clean-logs: dry_run=${dryRun ? 'yes' : 'no'}`);

  for (const target of targets) {
    const result = cleanTarget(target);
    console.log(`${target.label}: deleted=${result.deletedCount}, bytes=${result.totalSize}, retention_days=${target.retentionDays}`);
    deletedCount += result.deletedCount;
    totalSize += result.totalSize;
  }

  try {
    const mysqlEvidence = await cleanMysqlTaskEvidence({
      retentionDays: evidenceRetentionDays,
      dryRun,
    });
    if (!mysqlEvidence.skipped) {
      console.log(`mysql task evidence objects: deleted=${mysqlEvidence.deletedCount}, bytes=${mysqlEvidence.bytes}, retention_days=${mysqlEvidence.retentionDays}`);
      deletedCount += mysqlEvidence.deletedCount;
      totalSize += mysqlEvidence.bytes;
    }
  } catch (error) {
    console.error(`mysql task evidence objects: status=fail error=${error.message}`);
    process.exitCode = 1;
    return;
  }

  try {
    const mysqlAudit = await cleanMysqlToolAudit({
      retentionDays: toolAuditRetentionDays,
      dryRun,
    });
    if (!mysqlAudit.skipped) {
      console.log(`mysql tool authorization audit: deleted=${mysqlAudit.deletedCount}, bytes=${mysqlAudit.bytes}, retention_days=${mysqlAudit.retentionDays}`);
      deletedCount += mysqlAudit.deletedCount;
      totalSize += mysqlAudit.bytes;
    }
  } catch (error) {
    console.error(`mysql tool authorization audit: status=fail error=${error.message}`);
    process.exitCode = 1;
    return;
  }

  try {
    const mysqlCost = await cleanMysqlCostEvents({
      retentionDays: costEventRetentionDays,
      dryRun,
    });
    if (!mysqlCost.skipped) {
      console.log(`mysql cost events: deleted=${mysqlCost.deletedCount}, bytes=${mysqlCost.bytes}, retention_days=${mysqlCost.retentionDays}`);
      deletedCount += mysqlCost.deletedCount;
      totalSize += mysqlCost.bytes;
    }
  } catch (error) {
    console.error(`mysql cost events: status=fail error=${error.message}`);
    process.exitCode = 1;
    return;
  }

  console.log(`clean-logs: status=pass deleted=${deletedCount} bytes=${totalSize} freed=${formatSize(totalSize)}`);
}

function readNumber(name, fallback) {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value >= 0 ? value : fallback;
}

function cleanTarget(target) {
  const root = target.root;
  const cutoff = now - target.retentionDays * 24 * 60 * 60 * 1000;
  const result = { deletedCount: 0, totalSize: 0 };

  if (!fs.existsSync(root)) {
    return result;
  }

  walk(root, filePath => {
    const relative = path.relative(root, filePath);
    if (target.dirPredicate && !target.dirPredicate(relative)) {
      return;
    }
    if (!target.filePredicate(path.basename(filePath), filePath)) {
      return;
    }

    const stat = fs.statSync(filePath);
    if (!stat.isFile() || stat.mtimeMs > cutoff) {
      return;
    }

    result.deletedCount += 1;
    result.totalSize += stat.size;
    if (!dryRun) {
      fs.rmSync(filePath, { force: true });
    }
  });

  if (target.removeEmptyDirs && !dryRun) {
    removeEmptyDirs(root);
  }

  return result;
}

function walk(dir, onFile) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(fullPath, onFile);
    } else if (entry.isFile()) {
      onFile(fullPath);
    }
  }
}

function removeEmptyDirs(dir) {
  if (!fs.existsSync(dir)) {
    return;
  }

  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      removeEmptyDirs(path.join(dir, entry.name));
    }
  }

  if (dir === projectRoot) {
    return;
  }

  if (fs.existsSync(dir) && fs.readdirSync(dir).length === 0) {
    fs.rmdirSync(dir);
  }
}

function formatSize(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(2)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}
