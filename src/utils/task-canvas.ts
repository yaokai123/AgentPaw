export type TaskCanvasNodeKind = 'start' | 'tool' | 'failure' | 'artifact' | 'delivery' | 'authorization' | 'subagent' | 'checkpoint' | 'approval' | 'cost' | 'rollback';

export interface TaskCanvasNode { id: string; kind: TaskCanvasNodeKind; label: string; status?: string; ref?: string; metadata?: Record<string, unknown>; }
export interface TaskCanvasEdge { from: string; to: string; relation: 'sequence' | 'failure_causes_repair' | 'retry' | 'spawns' | 'produces' | 'delivers' | 'authorized_by' | 'checkpoint' | 'approval' | 'cost' | 'rollback'; label?: string; }
export interface TaskCanvasDocument { schemaVersion: 2; sessionId: string; runId?: string; generatedAt: string; nodes: TaskCanvasNode[]; edges: TaskCanvasEdge[]; }

/** Build a deterministic graph from ledger facts. It deliberately labels inferred edges as such. */
export function buildTaskCanvas(entries: any[], input: { sessionId: string; runId?: string; generatedAt?: string; execution?: any; cost?: { totalTokens?: number; estimatedCostUsd?: number } } ): TaskCanvasDocument {
  const nodes: TaskCanvasNode[] = [{ id: 'Start', kind: 'start', label: 'task start' }];
  const edges: TaskCanvasEdge[] = [];
  let previous = 'Start';
  let lastFailure: any;
  for (const entry of entries) {
    const id = mermaidId(entry.node_id || `tool-${nodes.length}`);
    const status = String(entry.status || 'unknown');
    nodes.push({ id, kind: status === 'failure' ? 'failure' : 'tool', status, ref: entry.result_ref, label: `${entry.tool_name || 'tool'} (${status})`, metadata: { nodeId: entry.node_id, turn: entry.turn, summary: entry.summary } });
    const relation = lastFailure
      ? (entry.tool_name === lastFailure.tool_name ? 'retry' : isRepairTool(entry.tool_name) ? 'failure_causes_repair' : 'sequence')
      : 'sequence';
    edges.push({ from: lastFailure ? mermaidId(lastFailure.node_id) : previous, to: id, relation, label: relation === 'failure_causes_repair' ? 'failure → repair (inferred)' : relation === 'retry' ? 'retry' : undefined });
    if (status === 'failure') lastFailure = entry;
    else if (lastFailure && relation !== 'sequence') lastFailure = undefined;
    previous = id;

    for (const artifact of asArray(entry.artifact_manifest)) {
      const artifactId = `${id}_artifact_${nodes.length}`;
      nodes.push({ id: artifactId, kind: artifact.action === 'rollback' ? 'rollback' : 'artifact', label: `artifact: ${String(artifact.path || artifact.type || 'unknown')}`, metadata: artifact });
      edges.push({ from: id, to: artifactId, relation: artifact.action === 'rollback' ? 'rollback' : 'produces' });
    }
    for (const delivery of asArray(entry.delivery_evidence)) {
      const deliveryId = `${id}_delivery_${nodes.length}`;
      nodes.push({ id: deliveryId, kind: 'delivery', status: delivery.status, label: `delivery: ${String(delivery.type || 'message')} (${String(delivery.status || 'unknown')})`, metadata: delivery });
      edges.push({ from: id, to: deliveryId, relation: 'delivers' });
    }
    if (entry.audit_decision) {
      const authId = `${id}_authorization`;
      nodes.push({ id: authId, kind: 'authorization', status: entry.audit_decision, label: `authorization: ${entry.audit_decision}`, metadata: { policyId: entry.audit_policy_id } });
      edges.push({ from: authId, to: id, relation: 'authorized_by' });
    }
    if (entry.tool_name === 'spawn_subagent') {
      const subagentId = `${id}_subagent`;
      nodes.push({ id: subagentId, kind: 'subagent', label: `subagent: ${String(entry.subagent?.id || entry.subagent?.skillName || 'spawned')}`, metadata: entry.subagent });
      edges.push({ from: id, to: subagentId, relation: 'spawns' });
    }
  }
  const execution = input.execution;
  if (execution?.checkpoint) {
    const id = 'Checkpoint'; nodes.push({ id, kind: 'checkpoint', label: `checkpoint: ${execution.checkpoint.reason}`, metadata: execution.checkpoint }); edges.push({ from: previous, to: id, relation: 'checkpoint' }); previous = id;
  }
  if (execution?.approval) {
    const id = 'Approval'; nodes.push({ id, kind: 'approval', status: execution.approval.status, label: `approval: ${execution.approval.status}`, metadata: execution.approval }); edges.push({ from: previous, to: id, relation: 'approval' }); previous = id;
  }
  if (input.cost && ((input.cost.totalTokens || 0) > 0 || (input.cost.estimatedCostUsd || 0) > 0)) {
    const id = 'Cost'; nodes.push({ id, kind: 'cost', label: `cost: ${input.cost.totalTokens || 0} tokens / $${Number(input.cost.estimatedCostUsd || 0).toFixed(6)}`, metadata: input.cost }); edges.push({ from: previous, to: id, relation: 'cost' });
  }
  return { schemaVersion: 2, sessionId: input.sessionId, runId: input.runId, generatedAt: input.generatedAt || new Date().toISOString(), nodes, edges };
}

export function renderTaskCanvasMermaid(canvas: TaskCanvasDocument): string {
  const lines = ['flowchart LR'];
  for (const node of canvas.nodes) lines.push(`    ${node.id}["${escapeLabel(node.label + (node.ref ? `\\n${node.ref}` : ''))}"]`);
  for (const edge of canvas.edges) lines.push(`    ${edge.from} -->${edge.label ? `|${escapeLabel(edge.label)}|` : ''} ${edge.to}`);
  return `${lines.join('\n')}\n`;
}

function asArray(value: any): any[] { return Array.isArray(value) ? value : []; }
function isRepairTool(name: unknown): boolean { return ['edit_file', 'write_file', 'apply_patch', 'rollback'].includes(String(name)); }
function mermaidId(value: string): string { return `N_${String(value).replace(/[^A-Za-z0-9_]/g, '_')}`; }
function escapeLabel(value: string): string { return value.replace(/\\/g, '/').replace(/"/g, '\\"').replace(/[\[\]]/g, ''); }
