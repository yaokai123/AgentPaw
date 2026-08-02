import type { IssueActivityEvent, IssueRecord } from '../dashboard/issue-tracker-store';

export interface TaskDecisionCandidate {
  reference: string;
  issueId: string;
  kind: 'issue' | 'activity';
  timestamp: string;
  summary: string;
  score: number;
  confirmed: boolean;
  evidenceRef?: string;
}

export interface TaskDecisionRetrievalResult {
  mode: 'observation_only';
  query: string;
  candidates: TaskDecisionCandidate[];
  notice: string;
}

/**
 * Read-only, local-operator retrieval over Issue Tracker facts. This deliberately
 * does not inject context into an AgentSession: P3 task-decision memory remains
 * gated on measured handoff/retrieval evidence and a privacy review.
 */
export function queryTaskDecisionCandidates(
  input: { issues: IssueRecord[]; activity: IssueActivityEvent[] },
  query: string,
  limit = 5,
): TaskDecisionRetrievalResult {
  const normalizedQuery = String(query || '').trim();
  const tokens = tokenize(normalizedQuery);
  const candidates: TaskDecisionCandidate[] = [];

  for (const issue of input.issues) {
    const text = `${issue.title}\n${issue.description}`;
    const match = scoreText(text, normalizedQuery, tokens);
    if (match.eligible) {
      candidates.push({
        reference: `issue:${issue.id}`,
        issueId: issue.id,
        kind: 'issue',
        timestamp: issue.updatedAt,
        summary: summarize(issue.description || issue.title),
        score: match.score,
        confirmed: false,
      });
    }
  }

  for (const event of input.activity) {
    if (!isDecisionBearingActivity(event)) continue;
    const match = scoreText(event.message, normalizedQuery, tokens);
    if (!match.eligible) continue;
    const evidenceRef = typeof event.metadata?.evidenceRef === 'string' ? event.metadata.evidenceRef : undefined;
    candidates.push({
      reference: `issue:${event.issueId}#activity:${event.id}`,
      issueId: event.issueId,
      kind: 'activity',
      timestamp: event.timestamp,
      summary: summarize(event.message),
      score: match.score
        + (event.type === 'task_handoff_observation' ? 2 : 0)
        + (event.type === 'task_handoff_observation' && event.metadata?.confirmed === true ? 6 : 0),
      confirmed: event.type === 'task_handoff_observation' && event.metadata?.confirmed === true,
      evidenceRef,
    });
  }

  candidates.sort((a, b) => b.score - a.score || b.timestamp.localeCompare(a.timestamp));
  const topScore = candidates[0]?.score || 0;
  const confidenceFloor = topScore * 0.6;
  const confidentCandidates = candidates.filter(candidate => candidate.score >= confidenceFloor);
  return {
    mode: 'observation_only',
    query: normalizedQuery,
    candidates: confidentCandidates.slice(0, Math.max(1, Math.min(20, Number(limit) || 5))),
    notice: 'Candidates are operator-visible references only. They are not injected into model context and do not change runtime policy.',
  };
}

function isDecisionBearingActivity(event: IssueActivityEvent): boolean {
  return ['comment', 'stage_completed', 'stage_rejected', 'execution_run', 'task_handoff_observation', 'issue_reopened'].includes(event.type);
}

function tokenize(value: string): string[] {
  return [...new Set(value.toLowerCase().split(/[\s,.;:!?，。；：！？]+/).map(token => token.trim()).filter(token => token.length >= 2))];
}

function scoreText(value: string, query: string, tokens: string[]): { score: number; eligible: boolean } {
  if (!tokens.length) return { score: 0, eligible: false };
  const text = normalize(value);
  const normalizedQuery = normalize(query);
  const matched = tokens.filter(token => text.includes(token)).length;
  const coverage = matched / tokens.length;
  const exact = text === normalizedQuery;
  const eligible = exact
    || (tokens.length <= 2 ? coverage === 1 : matched >= 2 && coverage >= 0.5);
  return {
    score: exact ? 100 + tokens.length : matched * 4 + coverage * 4,
    eligible,
  };
}

function normalize(value: string): string {
  return String(value || '').toLowerCase().replace(/\s+/g, ' ').trim();
}

function summarize(value: string): string {
  const compact = String(value || '').replace(/\s+/g, ' ').trim();
  return compact.length <= 280 ? compact : `${compact.slice(0, 277)}...`;
}
