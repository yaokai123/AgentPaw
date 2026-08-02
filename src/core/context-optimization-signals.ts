import type { ContentBlock, Message } from '../types';
import { estimateTokens } from './token-estimator';
import { resolveOpenItemStates } from './task-state-resolver';

export interface ContextOptimizationSignals {
  recommended: boolean;
  redundancyRatio: number;
  repeatedTokens: number;
  phaseBoundary: boolean;
  terminalItemCount: number;
  reasons: Array<'repeated_transcript' | 'explicit_phase_boundary' | 'lifecycle_consolidation'>;
}

const MIN_DUPLICATE_CONTENT_CHARS = 120;
const REDUNDANCY_GATE = 0.15;
const PHASE_BOUNDARY_PATTERN = /\b(?:checkpoint\s*(?:=|:)\s*[^\s,;]+|checkpoint\s+(?:saved|created|recorded|reached)|milestone\s+(?:complete|completed|done)|phase\s+[\w.-]+\s+(?:complete|completed|done)|ready\s+for\s+(?:review|release|handoff))\b|(?:检查点|里程碑|阶段).{0,24}(?:完成|结束)|(?:准备|可以).{0,12}(?:评审|发布|交接)/i;

function contentToText(content: string | ContentBlock[] | null): string {
  if (!content) return '';
  if (typeof content === 'string') return content;
  return content.map(block => block.type === 'text' ? block.text : '[image]').join('\n');
}

function normalizedSignature(message: Message): string {
  return contentToText(message.content)
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export function evaluateContextOptimizationSignals(
  messages: Message[],
): ContextOptimizationSignals {
  const seen = new Set<string>();
  let eligibleTokens = 0;
  let repeatedTokens = 0;

  for (const message of messages) {
    if (message.role === 'system') continue;
    const signature = normalizedSignature(message);
    if (signature.length < MIN_DUPLICATE_CONTENT_CHARS) continue;
    const tokens = estimateTokens(signature);
    eligibleTokens += tokens;
    if (seen.has(`${message.role}:${signature}`)) repeatedTokens += tokens;
    else seen.add(`${message.role}:${signature}`);
  }

  const redundancyRatio = eligibleTokens > 0 ? repeatedTokens / eligibleTokens : 0;
  const phaseBoundary = messages
    .filter(message => message.role === 'assistant')
    .slice(-6)
    .some(message => PHASE_BOUNDARY_PATTERN.test(contentToText(message.content)));
  const terminalItemCount = resolveOpenItemStates(messages)
    .filter(item => item.status === 'completed' || item.status === 'replaced')
    .length;

  const reasons: ContextOptimizationSignals['reasons'] = [];
  if (redundancyRatio >= REDUNDANCY_GATE) reasons.push('repeated_transcript');
  if (phaseBoundary) reasons.push('explicit_phase_boundary');
  if (terminalItemCount >= 2) reasons.push('lifecycle_consolidation');

  return {
    recommended: reasons.length > 0,
    redundancyRatio,
    repeatedTokens,
    phaseBoundary,
    terminalItemCount,
    reasons,
  };
}
