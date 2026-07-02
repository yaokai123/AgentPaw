import { Tool, ToolDefinition, ToolExecutionContext, ToolStructuredOutput } from '../../../types/tool';
import { isAutoDevConfigured } from '../../../utils/autodev-config';
import { AutoDevInspectorWorker } from '../utils/autodev-inspector-worker';
import { getActiveAutoDevInspectorWorker } from '../utils/autodev-inspector-runtime';

export class RunInspectorBatchTool implements Tool {
  definition: ToolDefinition = {
    name: 'run_inspector_batch',
    description: 'Immediately run one Inspector AutoDev pending-log batch when the user explicitly asks for it.',
    parameters: {
      type: 'object',
      properties: {},
      required: [],
    },
  };

  async execute(_args: any, context: ToolExecutionContext): Promise<ToolStructuredOutput> {
    if (!isAutoDevConfigured()) {
      return inspectorBatchOutput(
        'run_inspector_batch: status=blocked\nreason=AUTODEV_SERVER_URL is not configured',
        'blocked',
        'AUTODEV_NOT_CONFIGURED',
        false,
      );
    }

    const worker = getActiveAutoDevInspectorWorker() || new AutoDevInspectorWorker({
      workingDirectory: context.workingDirectory,
    });
    const result = await worker.runOnce();

    if (result.skipped) {
      return inspectorBatchOutput(
        'run_inspector_batch: status=blocked\nreason=inspector batch is already running',
        'blocked',
        'INSPECTOR_BATCH_ALREADY_RUNNING',
        true,
      );
    }

    return inspectorBatchOutput(
      [
        'run_inspector_batch: status=completed',
        `processed=${result.processed}`,
      ].join('\n'),
      'success',
    );
  }
}

function inspectorBatchOutput(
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
