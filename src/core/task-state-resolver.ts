import type { Message } from '../types';

export type OpenItemStatus = 'active' | 'completed' | 'replaced';

export interface ResolvedOpenItem {
  id: string;
  value: string;
  status: OpenItemStatus;
  sourceMessageIndex: number;
  sourceRole: 'user' | 'assistant';
  taskAnchorIndex: number | null;
  taskAnchor: string;
  terminalEvidence?: string;
  terminalMessageIndex?: number;
  replacedById?: string;
}

export const OPEN_ITEM_PATTERN = /\b(?:next|todo|pending|remaining|unfinished|follow[- ]?up)\b|open[_ -]?item|下一步|待办|未完成|后续/i;

const COMPLETION_PATTERN = /\b(?:done|completed|complete|resolved|fixed|finished|implemented|closed|passed|verified)\b|已完成|完成了|已解决|已修复|已实现|已关闭|验证通过|测试通过/i;
const REPLACEMENT_PATTERN = /\b(?:replace(?:d)?|instead|supersed(?:e|ed)|switch(?:ed)? to|changed? to|new plan)\b|改为|替代|取代|调整为|新方案/i;
const STATE_WORDS = new Set([
  'next', 'todo', 'pending', 'remaining', 'unfinished', 'follow', 'up', 'open', 'item',
  'done', 'completed', 'complete', 'resolved', 'fixed', 'finished', 'implemented',
  'closed', 'passed', 'verified', 'replace', 'replaced', 'instead', 'supersede',
  'superseded', 'switch', 'switched', 'changed', 'new', 'plan', 'the', 'and', 'for',
  'with', 'from', 'this', 'that', 'then', 'before', 'after',
]);

interface TextEvent {
  value: string;
  messageIndex: number;
  segmentIndex: number;
  taskAnchorIndex: number | null;
  taskAnchor: string;
  role: 'user' | 'assistant';
}

export function resolveOpenItemStates(messages: Message[]): ResolvedOpenItem[] {
  const events = buildTextEvents(messages);
  const candidates: ResolvedOpenItem[] = events
    .filter(event => OPEN_ITEM_PATTERN.test(event.value))
    .map((event, index) => ({
      id: `open-${index + 1}`,
      value: event.value,
      status: 'active' as const,
      sourceMessageIndex: event.messageIndex,
      sourceRole: event.role,
      taskAnchorIndex: event.taskAnchorIndex,
      taskAnchor: event.taskAnchor,
    }));

  for (let candidateIndex = 0; candidateIndex < candidates.length; candidateIndex += 1) {
    const candidate = candidates[candidateIndex];
    const laterEvents = events.filter(event => isAfter(event, candidate));

    for (const event of laterEvents) {
      if (REPLACEMENT_PATTERN.test(event.value)) {
        const replacement = candidates.find(item =>
          item.sourceMessageIndex >= event.messageIndex
          && item.sourceMessageIndex <= event.messageIndex + 2
          && item.id !== candidate.id,
        );
        const linked = lexicalCoverage(candidate, event.value) >= 0.18
          || (replacement ? lexicalCoverage(candidate, replacement.value) >= 0.18 : false)
          || isNearbySameTask(candidate, event);
        if (linked) {
          candidate.status = 'replaced';
          candidate.terminalEvidence = event.value;
          candidate.terminalMessageIndex = event.messageIndex;
          if (replacement) candidate.replacedById = replacement.id;
          break;
        }
      }

      if (
        COMPLETION_PATTERN.test(event.value)
        && !OPEN_ITEM_PATTERN.test(event.value)
        && lexicalCoverage(candidate, event.value) >= 0.22
      ) {
        candidate.status = 'completed';
        candidate.terminalEvidence = event.value;
        candidate.terminalMessageIndex = event.messageIndex;
        break;
      }
    }
  }

  return candidates;
}

export function selectCurrentOpenItem(items: ResolvedOpenItem[]): ResolvedOpenItem | null {
  const active = items.filter(item => item.status === 'active');
  return active.length > 0 ? active[active.length - 1] : null;
}

function buildTextEvents(messages: Message[]): TextEvent[] {
  const events: TextEvent[] = [];
  let taskAnchorIndex: number | null = null;
  let taskAnchor = '';
  messages.forEach((message, messageIndex) => {
    if (message.role === 'user') {
      taskAnchorIndex = messageIndex;
      taskAnchor = normalizeText(messageText(message)).slice(0, 220);
    }
    if (message.role !== 'user' && message.role !== 'assistant') return;
    const segments = splitSegments(messageText(message));
    segments.forEach((value, segmentIndex) => {
      if (!value) return;
      events.push({
        value,
        messageIndex,
        segmentIndex,
        taskAnchorIndex,
        taskAnchor,
        role: message.role as 'user' | 'assistant',
      });
    });
  });
  return events;
}

function splitSegments(text: string): string[] {
  return text
    .replace(/\r\n/g, '\n')
    .split(/\n|(?<=[。！？.!?；;])\s*/)
    .map(normalizeText)
    .filter(value => value.length >= 4)
    .map(value => value.slice(0, 720));
}

function messageText(message: Message): string {
  if (typeof message.content === 'string') return message.content;
  if (!Array.isArray(message.content)) return '';
  return message.content.map(block => block.type === 'text' ? block.text : '').join('');
}

function normalizeText(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

function isAfter(event: TextEvent, candidate: ResolvedOpenItem): boolean {
  return event.messageIndex > candidate.sourceMessageIndex;
}

function isNearbySameTask(candidate: ResolvedOpenItem, event: TextEvent): boolean {
  return candidate.taskAnchorIndex !== null
    && event.taskAnchorIndex === candidate.taskAnchorIndex
    && event.messageIndex - candidate.sourceMessageIndex <= 3;
}

function lexicalCoverage(candidate: ResolvedOpenItem, laterText: string): number {
  const candidateTerms = extractTerms(`${candidate.taskAnchor} ${candidate.value}`);
  const laterTerms = extractTerms(laterText);
  if (candidateTerms.size === 0 || laterTerms.size === 0) return 0;
  let overlap = 0;
  for (const term of candidateTerms) {
    if (laterTerms.has(term)) overlap += 1;
  }
  return overlap / Math.min(candidateTerms.size, Math.max(2, laterTerms.size));
}

function extractTerms(value: string): Set<string> {
  const terms = new Set<string>();
  const normalized = value.toLowerCase();
  for (const match of normalized.matchAll(/[a-z0-9_./\\-]{3,}/g)) {
    const term = match[0].replace(/^[./\\-]+|[./\\-]+$/g, '');
    if (term && !STATE_WORDS.has(term)) terms.add(term);
  }
  for (const match of normalized.matchAll(/[\u3400-\u9fff]{2,}/g)) {
    const text = match[0];
    for (let index = 0; index < text.length - 1; index += 1) {
      terms.add(text.slice(index, index + 2));
    }
  }
  return terms;
}
