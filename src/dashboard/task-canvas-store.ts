import * as fs from 'fs';
import * as path from 'path';
import { buildTaskCanvas, TaskCanvasDocument } from '../utils/task-canvas';
import { ExecutionRunStore } from '../core/execution-run-store';
import { CostEventStore } from '../utils/cost-event-store';

export interface TaskCanvasQuery { sessionId?: string; runId?: string; status?: string; toolName?: string; date?: string; limit?: number; }

/** Read-only Dashboard projection over ledger facts. It never reads RawEvidence payloads. */
export async function queryTaskCanvases(root: string, query: TaskCanvasQuery = {}): Promise<TaskCanvasDocument[]> {
  if (String(process.env.XIAOBA_EVIDENCE_BACKEND || 'filesystem').toLowerCase() === 'mysql') {
    return []; // MySQL canvas browsing is intentionally deferred until a bounded indexed query is added.
  }
  const base = path.join(root, process.env.XIAOBA_EVIDENCE_ROOT || path.join('data', 'evidence'), 'tool-ledgers');
  if (!fs.existsSync(base)) return [];
  const files = walk(base).filter(file => file.endsWith('.jsonl'));
  const documents: TaskCanvasDocument[] = [];
  for (const file of files) {
    const date = path.basename(path.dirname(file));
    if (query.date && query.date !== date) continue;
    const entries = fs.readFileSync(file, 'utf8').split(/\r?\n/).filter(Boolean).map(line => JSON.parse(line));
    const filtered = entries.filter(entry => (!query.sessionId || entry.session_id === query.sessionId)
      && (!query.runId || entry.run_id === query.runId)
      && (!query.status || entry.status === query.status)
      && (!query.toolName || entry.tool_name === query.toolName));
    if (!filtered.length) continue;
    const runId = filtered.find(entry => entry.run_id)?.run_id;
    const [execution, cost] = await Promise.all([
      runId ? new ExecutionRunStore(root).get(runId).catch(() => undefined) : undefined,
      runId ? CostEventStore.query({ runId, limit: 500 }).catch(() => undefined) : undefined,
    ]);
    documents.push(buildTaskCanvas(filtered, {
      sessionId: filtered[0].session_id || path.basename(file, '.jsonl'), runId, execution,
      cost: cost ? { totalTokens: cost.aggregates.totals.totalTokens, estimatedCostUsd: cost.aggregates.totals.estimatedCostUsd } : undefined,
    }));
    if (documents.length >= Math.min(Math.max(query.limit || 50, 1), 200)) break;
  }
  return documents;
}

function walk(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(item => {
    const file = path.join(dir, item.name);
    return item.isDirectory() ? walk(file) : [file];
  });
}
