import { randomUUID } from 'crypto';
import { ExecutionRunRecord, ExecutionRunStore } from '../core/execution-run-store';
import { ToolExecutionContext, ToolExecutor, ToolResult } from '../types/tool';
import { RestrictedWorkflowExecutor } from './restricted-workflow-executor';
import { WriteExecutionReceipt } from './write-execution-receipt';
import { createHash } from 'crypto';

export interface RestrictedDagToolNode {
  id: string;
  kind?: 'tool';
  toolName: string;
  args: Record<string, unknown>;
  dependsOn?: string[];
  checkpointAfter?: boolean;
}

export interface RestrictedDagApprovalNode {
  id: string;
  kind: 'approval';
  message: string;
  dependsOn?: string[];
}

export interface RestrictedDagWriteReceiptNode { id: string; kind: 'write_execution_receipt'; payload: Record<string, unknown>; attempt?: number; dependsOn: string[]; }

export type RestrictedDagNode = RestrictedDagToolNode | RestrictedDagApprovalNode | RestrictedDagWriteReceiptNode;

export interface RestrictedDagDefinition { id: string; title: string; nodes: RestrictedDagNode[]; }

export class RestrictedDagExecutor {
  private readonly workflow: RestrictedWorkflowExecutor;
  constructor(private readonly tools: ToolExecutor, private readonly runs: ExecutionRunStore) { this.workflow = new RestrictedWorkflowExecutor(tools, runs); }

  validate(definition: RestrictedDagDefinition): RestrictedDagNode[] {
    if (!definition?.id?.trim() || !definition?.title?.trim()) throw new Error('DAG id and title are required.');
    if (!Array.isArray(definition.nodes) || definition.nodes.length === 0 || definition.nodes.length > 24) throw new Error('restricted DAG must contain 1 to 24 nodes.');
    const byId = new Map<string, RestrictedDagNode>();
    for (const node of definition.nodes) { if (!node?.id?.trim() || byId.has(node.id)) throw new Error('DAG node ids must be unique.'); byId.set(node.id, node); }
    for (const node of definition.nodes) for (const dependency of node.dependsOn || []) { if (!byId.has(dependency)) throw new Error(`DAG node ${node.id} depends on unknown node ${dependency}.`); if (dependency === node.id) throw new Error(`DAG node ${node.id} cannot depend on itself.`); }
    const ordered = topologicalOrder(definition.nodes, byId);
    const toolNodes = ordered.filter(isToolNode);
    if (toolNodes.length) this.workflow.validate({ id: definition.id, title: definition.title, steps: toolNodes.map(node => ({ id: node.id, toolName: node.toolName, args: node.args, checkpointAfter: node.checkpointAfter })) });
    for (const node of ordered.filter(isApprovalNode)) if (!node.message?.trim()) throw new Error(`Approval node ${node.id} requires a message.`);
    for (const node of ordered.filter(isWriteReceiptNode)) { if (!node.dependsOn.some(id => isApprovalNode(byId.get(id)!))) throw new Error(`Write receipt node ${node.id} must directly depend on an approval gate.`); if (!node.payload || typeof node.payload !== 'object') throw new Error(`Write receipt node ${node.id} requires a payload.`); }
    return ordered;
  }

  async execute(runId: string, definition: RestrictedDagDefinition, context: Partial<ToolExecutionContext> = {}): Promise<ExecutionRunRecord> {
    const ordered = this.validate(definition);
    let run = await this.runs.start(runId);
    for (let index = 0; index < ordered.length; index += 1) {
      const node = ordered[index];
      if (run.completedStepIds.includes(node.id)) continue;
      if (isApprovalNode(node)) {
        if (run.approval?.nodeId === node.id && run.approval.status === 'approved') { run = await this.runs.completeStep(runId, node.id); continue; }
        const target = ordered.find(candidate => isWriteReceiptNode(candidate) && candidate.dependsOn.includes(node.id));
        return this.runs.requestApproval(runId, { nodeId: node.id, message: node.message, completedStepIds: run.completedStepIds, targetNodeId: target?.id, argsDigest: target && isWriteReceiptNode(target) ? digest(target.payload) : undefined });
      }
      if (isWriteReceiptNode(node)) { const receipt = await new WriteExecutionReceipt(this.runs).execute({ runId, nodeId: node.id, attempt: node.attempt || 1, payload: node.payload }); run = await this.runs.attachEvidence(runId, { artifactPaths: [receipt.artifactPath], evidenceRefs: [`verifier:receipt_json_v1:${receipt.idempotencyKey}`] }); run = await this.runs.completeStep(runId, node.id); continue; }
      const result = await this.tools.executeTool({ id: `dag-${node.id}-${randomUUID().slice(0, 8)}`, type: 'function', function: { name: node.toolName, arguments: JSON.stringify(node.args || {}) } }, [], { ...context, runId });
      await this.recordResult(runId, node.id, result);
      if (!result.ok) return this.runs.fail(runId, result.errorCode || 'DAG_NODE_FAILED', `Node ${node.id} (${node.toolName}) failed.`);
      run = await this.runs.completeStep(runId, node.id);
      if (node.checkpointAfter && ordered[index + 1]) return this.runs.checkpoint(runId, { reason: `Completed DAG node ${node.id}.`, nextStepId: ordered[index + 1].id, completedStepIds: run.completedStepIds });
    }
    return this.runs.succeed(runId);
  }

  private async recordResult(runId: string, nodeId: string, result: ToolResult): Promise<void> {
    const evidenceRefs = [result.evidenceReference?.rawPath, result.evidenceReference?.ledgerPath, result.evidenceReference?.canvasPath].filter((value): value is string => Boolean(value));
    await this.runs.attachEvidence(runId, { evidenceRefs, artifactPaths: (result.artifactManifest || []).map(item => item.path) });
    if (!result.ok) await this.runs.attachEvidence(runId, { evidenceRefs: [`dag-node:${nodeId}:${result.errorCode || 'failure'}`] });
  }
}

function isApprovalNode(node: RestrictedDagNode): node is RestrictedDagApprovalNode { return node.kind === 'approval'; }
function isWriteReceiptNode(node: RestrictedDagNode): node is RestrictedDagWriteReceiptNode { return node.kind === 'write_execution_receipt'; }
function isToolNode(node: RestrictedDagNode): node is RestrictedDagToolNode { return !isApprovalNode(node) && !isWriteReceiptNode(node); }
function digest(payload: Record<string, unknown>): string { return createHash('sha256').update(JSON.stringify(payload, Object.keys(payload).sort())).digest('hex'); }
function topologicalOrder(nodes: RestrictedDagNode[], byId: Map<string, RestrictedDagNode>): RestrictedDagNode[] {
  const visited = new Set<string>(); const visiting = new Set<string>(); const ordered: RestrictedDagNode[] = [];
  const visit = (id: string) => { if (visited.has(id)) return; if (visiting.has(id)) throw new Error(`DAG cycle detected at node ${id}.`); visiting.add(id); for (const dependency of byId.get(id)?.dependsOn || []) visit(dependency); visiting.delete(id); visited.add(id); ordered.push(byId.get(id)!); };
  for (const node of nodes) visit(node.id); return ordered;
}
