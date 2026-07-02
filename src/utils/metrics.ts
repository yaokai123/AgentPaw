import { TokenUsage } from '../types';
import type { PromptTokenBreakdown } from '../core/token-estimator';

/** 单次 AI 调用记录 */
interface AICallRecord {
  model: string;
  usage: TokenUsage;
  timestamp: number;
}

/** 单次工具调用记录 */
interface ToolCallRecord {
  name: string;
  durationMs: number;
  timestamp: number;
}

interface PromptEstimateRecord {
  breakdown: PromptTokenBreakdown;
  timestamp: number;
}

interface ToolSchemaEstimateRecord {
  fullTokens: number;
  selectedTokens: number;
  fullCount: number;
  selectedCount: number;
  timestamp: number;
}

interface EvidenceReferenceRecord {
  rawChars: number;
  referenceChars: number;
  timestamp: number;
}

export interface ToolSchemaSelectionSummary {
  requests: number;
  fullDefinitionTokens: number;
  selectedDefinitionTokens: number;
  savedDefinitionTokens: number;
}

export interface EvidenceReferenceSummary {
  records: number;
  rawChars: number;
  referenceChars: number;
  savedChars: number;
}

/** Session 级别的汇总 */
export interface MetricsSummary {
  aiCalls: number;
  totalPromptTokens: number;
  totalCompletionTokens: number;
  totalTokens: number;
  toolCalls: number;
  toolDurationMs: number;
  /** 按工具名分组的调用次数和总耗时 */
  toolBreakdown: Record<string, { count: number; totalMs: number }>;
  estimatedPromptTokens: PromptTokenBreakdown;
  toolSchemaSelection: ToolSchemaSelectionSummary;
  evidenceReferences: EvidenceReferenceSummary;
}

/**
 * Metrics - 轻量 metrics 收集器（静态单例）
 *
 * 三层数据：Provider 层（token）→ 工具层（耗时）→ 会话层（汇总）
 */
export class Metrics {
  private static aiCalls: AICallRecord[] = [];
  private static toolCalls: ToolCallRecord[] = [];
  private static promptEstimates: PromptEstimateRecord[] = [];
  private static toolSchemaEstimates: ToolSchemaEstimateRecord[] = [];
  private static evidenceReferences: EvidenceReferenceRecord[] = [];

  /** 记录一次 AI 调用 */
  static recordAICall(model: string, usage: TokenUsage): void {
    this.aiCalls.push({ model, usage, timestamp: Date.now() });
  }

  /** 记录一次工具执行 */
  static recordToolCall(name: string, durationMs: number): void {
    this.toolCalls.push({ name, durationMs, timestamp: Date.now() });
  }

  static recordPromptEstimate(breakdown: PromptTokenBreakdown): void {
    this.promptEstimates.push({ breakdown, timestamp: Date.now() });
  }

  static recordToolSchemaEstimate(
    fullTokens: number,
    selectedTokens: number,
    fullCount: number,
    selectedCount: number,
  ): void {
    this.toolSchemaEstimates.push({
      fullTokens,
      selectedTokens,
      fullCount,
      selectedCount,
      timestamp: Date.now(),
    });
  }

  static recordEvidenceReference(rawChars: number, referenceChars: number): void {
    this.evidenceReferences.push({
      rawChars: Math.max(0, rawChars),
      referenceChars: Math.max(0, referenceChars),
      timestamp: Date.now(),
    });
  }

  /** 获取当前 session 汇总 */
  static getSummary(): MetricsSummary {
    let totalPromptTokens = 0;
    let totalCompletionTokens = 0;
    let totalTokens = 0;

    for (const call of this.aiCalls) {
      totalPromptTokens += call.usage.promptTokens;
      totalCompletionTokens += call.usage.completionTokens;
      totalTokens += call.usage.totalTokens;
    }

    let toolDurationMs = 0;
    const toolBreakdown: Record<string, { count: number; totalMs: number }> = {};

    for (const call of this.toolCalls) {
      toolDurationMs += call.durationMs;
      if (!toolBreakdown[call.name]) {
        toolBreakdown[call.name] = { count: 0, totalMs: 0 };
      }
      toolBreakdown[call.name].count++;
      toolBreakdown[call.name].totalMs += call.durationMs;
    }

    const estimatedPromptTokens: PromptTokenBreakdown = {
      systemMessages: 0,
      userMessages: 0,
      assistantMessages: 0,
      toolMessages: 0,
      toolDefinitions: 0,
      totalEstimated: 0,
    };
    for (const estimate of this.promptEstimates) {
      for (const key of Object.keys(estimatedPromptTokens) as Array<keyof PromptTokenBreakdown>) {
        estimatedPromptTokens[key] += estimate.breakdown[key];
      }
    }

    const toolSchemaSelection = this.toolSchemaEstimates.reduce<ToolSchemaSelectionSummary>(
      (summary, estimate) => {
        summary.requests++;
        summary.fullDefinitionTokens += estimate.fullTokens;
        summary.selectedDefinitionTokens += estimate.selectedTokens;
        summary.savedDefinitionTokens += Math.max(0, estimate.fullTokens - estimate.selectedTokens);
        return summary;
      },
      {
        requests: 0,
        fullDefinitionTokens: 0,
        selectedDefinitionTokens: 0,
        savedDefinitionTokens: 0,
      },
    );

    const evidenceReferences = this.evidenceReferences.reduce<EvidenceReferenceSummary>(
      (summary, record) => {
        summary.records++;
        summary.rawChars += record.rawChars;
        summary.referenceChars += record.referenceChars;
        summary.savedChars += Math.max(0, record.rawChars - record.referenceChars);
        return summary;
      },
      {
        records: 0,
        rawChars: 0,
        referenceChars: 0,
        savedChars: 0,
      },
    );

    return {
      aiCalls: this.aiCalls.length,
      totalPromptTokens,
      totalCompletionTokens,
      totalTokens,
      toolCalls: this.toolCalls.length,
      toolDurationMs,
      toolBreakdown,
      estimatedPromptTokens,
      toolSchemaSelection,
      evidenceReferences,
    };
  }

  /** 重置（session 结束时） */
  static reset(): void {
    this.aiCalls = [];
    this.toolCalls = [];
    this.promptEstimates = [];
    this.toolSchemaEstimates = [];
    this.evidenceReferences = [];
  }
}
