import { Tool, ToolDefinition, ToolExecutionContext, ToolStructuredOutput } from '../../../types/tool';
import { AutoDevClient, AutoDevLogCardRecord, AutoDevLogDetail, AutoDevSessionLogSummary } from '../../../utils/autodev-client';
import { isAutoDevConfigured } from '../../../utils/autodev-config';
import { AutoDevInspectorWorker } from '../utils/autodev-inspector-worker';
import { getActiveAutoDevInspectorWorker } from '../utils/autodev-inspector-runtime';

export class RunPendingLogBatchTool implements Tool {
  definition: ToolDefinition = {
    name: 'run_pending_log_batch',
    description: 'Internal sub-agent tool: synchronously run one AutoDev pending-log batch and return a compact summary.',
    parameters: {
      type: 'object',
      properties: {
        limit: {
          type: 'number',
          description: 'Maximum pending logs to process, default 3 and max 10.',
        },
      },
      required: [],
    },
  };

  async execute(args: any, context: ToolExecutionContext): Promise<ToolStructuredOutput> {
    if (!isAutoDevConfigured()) {
      return pendingBatchOutput(
        'run_pending_log_batch: status=blocked\nreason=AUTODEV_SERVER_URL is not configured',
        'blocked',
        'AUTODEV_NOT_CONFIGURED',
        false,
      );
    }
    if (!String(context.sessionId || '').startsWith('subagent:')) {
      return pendingBatchOutput(
        'run_pending_log_batch: status=blocked\nreason=tool is only allowed inside sub-agent sessions',
        'blocked',
        'SUBAGENT_SESSION_REQUIRED',
        false,
      );
    }

    const client = new AutoDevClient();
    const limit = this.normalizeLimit(args?.limit);
    const pending = await client.listPendingLogs('inspector', limit);
    if (pending.length === 0) {
      return pendingBatchOutput(
        'run_pending_log_batch: status=success\npending=0',
        'success',
      );
    }

    const worker = getActiveAutoDevInspectorWorker() || new AutoDevInspectorWorker({
      workingDirectory: context.workingDirectory,
      batchSize: limit,
    });
    const result = await worker.runOnce();

    if (result.skipped) {
      return pendingBatchOutput(
        this.formatPendingOnly(pending),
        'blocked',
        'INSPECTOR_BATCH_ALREADY_RUNNING',
        true,
      );
    }

    const processedLogs = pending.slice(0, result.processed);
    if (processedLogs.length === 0) {
      return pendingBatchOutput(
        'run_pending_log_batch: status=success\nprocessed=0',
        'success',
      );
    }

    const details = await Promise.all(
      processedLogs.map(log => client.getLogDetail(log.log_id).catch(() => ({ log } as AutoDevLogDetail))),
    );

    return pendingBatchOutput(this.formatProcessed(processedLogs, details), 'success');
  }

  private normalizeLimit(value: unknown): number {
    const parsed = Number(value);
    if (!Number.isFinite(parsed)) {
      return 3;
    }
    return Math.max(1, Math.min(10, Math.floor(parsed)));
  }

  private formatPendingOnly(pending: AutoDevSessionLogSummary[]): string {
    return [
      'run_pending_log_batch: status=blocked',
      'reason=inspector batch is already running',
      ...pending.map(log => this.formatLogRef(log)),
    ].join('\n');
  }

  private formatProcessed(logs: AutoDevSessionLogSummary[], details: AutoDevLogDetail[]): string {
    const lines = [
      'run_pending_log_batch: status=success',
      `processed=${logs.length}`,
    ];
    for (let index = 0; index < logs.length; index += 1) {
      const log = logs[index];
      const detail = details[index];
      const inspectorCard = this.pickInspectorCard(detail?.cards || []);
      const status = inspectorCard?.card_type === 'failure' ? 'failed' : 'completed';
      const summary = inspectorCard?.summary
        || detail?.events?.find(event => event.agent === 'inspector')?.kind
        || 'result written back to AutoDev';
      lines.push(`- ${this.formatLogRef(log)} | ${status} | ${summary}`);
    }
    return lines.join('\n');
  }

  private formatLogRef(log: AutoDevSessionLogSummary): string {
    return `${log.log_id} | ${log.filename} | ${log.session_id} | ${log.uploaded_at || 'unknown'}`;
  }

  private pickInspectorCard(cards: AutoDevLogCardRecord[]): AutoDevLogCardRecord | undefined {
    const inspectorCards = cards.filter(card => card.agent === 'inspector');
    return inspectorCards.sort((a, b) => {
      const aTime = new Date(a.updated_at || a.created_at || 0).getTime();
      const bTime = new Date(b.updated_at || b.created_at || 0).getTime();
      return bTime - aTime;
    })[0];
  }
}

function pendingBatchOutput(
  content: string,
  status: ToolStructuredOutput['status'],
  errorCode?: string,
  retryable = false,
): ToolStructuredOutput {
  return {
    content,
    status,
    ok: status === 'success',
    errorCode,
    retryable,
  };
}
