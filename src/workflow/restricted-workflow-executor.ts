import { randomUUID } from 'crypto';
import { ExecutionRunRecord, ExecutionRunStore } from '../core/execution-run-store';
import { ToolExecutionContext, ToolExecutor, ToolResult } from '../types/tool';

export interface RestrictedWorkflowStep {
  id: string;
  toolName: string;
  args: Record<string, unknown>;
  checkpointAfter?: boolean;
}

export interface RestrictedWorkflowDefinition {
  id: string;
  title: string;
  steps: RestrictedWorkflowStep[];
}

/**
 * Deliberately small executor: only ordered tool steps, no model-authored code,
 * branching, implicit retries, or permission bypass. Its purpose is to prove
 * the run/checkpoint contract before a DAG editor is introduced.
 */
export class RestrictedWorkflowExecutor {
  constructor(
    private readonly tools: ToolExecutor,
    private readonly runs: ExecutionRunStore,
  ) {}

  validate(definition: RestrictedWorkflowDefinition): void {
    if (!definition.id.trim()) throw new Error('workflow id is required.');
    if (!definition.title.trim()) throw new Error('workflow title is required.');
    if (!Array.isArray(definition.steps) || definition.steps.length === 0 || definition.steps.length > 24) {
      throw new Error('restricted workflow must contain 1 to 24 ordered steps.');
    }
    const definitions = new Map(this.tools.getToolDefinitions().map(tool => [tool.name, tool]));
    const ids = new Set<string>();
    for (const step of definition.steps) {
      if (!step?.id || ids.has(step.id)) throw new Error('workflow step ids must be unique.');
      ids.add(step.id);
      const tool = definitions.get(step.toolName);
      if (!tool?.workflow?.eligible) throw new Error(`Tool ${step.toolName} is not workflow-eligible.`);
      if (tool.workflow.sideEffect === 'external' || tool.workflow.sideEffect === 'workspace_write') {
        const contract = tool.workflow.writeContract;
        if (!tool.workflow.requiresApproval || tool.workflow.idempotency !== 'idempotent' || !contract?.verifierId || contract.idempotencyKeyStrategy !== 'run_node_attempt' || contract.recovery !== 'resume_safe' || !contract.verifierRequiredBeforeSuccess) {
          throw new Error(`Write tool ${step.toolName} lacks the approval, idempotency recovery, and verifier contract.`);
        }
        throw new Error(`Write tool ${step.toolName} remains disabled until durable approval-replay verification is enabled.`);
      }
      if (tool.workflow.requiresApproval) throw new Error(`Tool ${step.toolName} is not allowed by the restricted executor.`);
    }
  }

  async execute(runId: string, definition: RestrictedWorkflowDefinition, context: Partial<ToolExecutionContext> = {}): Promise<ExecutionRunRecord> {
    this.validate(definition);
    let run = await this.runs.start(runId);
    for (let index = 0; index < definition.steps.length; index += 1) {
      const step = definition.steps[index];
      if (run.completedStepIds.includes(step.id)) continue;
      const result = await this.tools.executeTool({
        id: `workflow-${step.id}-${randomUUID().slice(0, 8)}`,
        type: 'function',
        function: { name: step.toolName, arguments: JSON.stringify(step.args || {}) },
      }, [], { ...context, runId });
      run = await this.recordResult(runId, step.id, result);
      if (!result.ok) {
        return this.runs.fail(runId, result.errorCode || 'WORKFLOW_STEP_FAILED', `Step ${step.id} (${step.toolName}) failed.`);
      }
      run = await this.runs.completeStep(runId, step.id);
      const nextStepId = definition.steps[index + 1]?.id;
      if (step.checkpointAfter && nextStepId) {
        return this.runs.checkpoint(runId, {
          reason: `Completed workflow step ${step.id}.`,
          nextStepId,
          completedStepIds: run.completedStepIds,
        });
      }
    }
    return this.runs.succeed(runId);
  }

  private async recordResult(runId: string, stepId: string, result: ToolResult): Promise<ExecutionRunRecord> {
    const evidenceRefs = [
      result.evidenceReference?.rawPath,
      result.evidenceReference?.ledgerPath,
      result.evidenceReference?.canvasPath,
    ].filter((value): value is string => Boolean(value));
    const artifactPaths = (result.artifactManifest || []).map(item => item.path);
    const run = await this.runs.attachEvidence(runId, { evidenceRefs, artifactPaths });
    return result.ok ? run : this.runs.attachEvidence(runId, { evidenceRefs: [`workflow-step:${stepId}:${result.errorCode || 'failure'}`] });
  }
}
