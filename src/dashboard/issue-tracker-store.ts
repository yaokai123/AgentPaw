import * as fs from 'fs';
import * as path from 'path';
import { randomUUID } from 'crypto';

export type IssueStageGateMode = 'auto' | 'manual';
export type IssueActorKind = 'human' | 'agent' | 'system';
export type IssueStatus = 'open' | 'closed';
export type TaskHandoffObservationKind = 'handoff_missing_context' | 'retrieval_miss' | 'duplicate_diagnosis' | 'issue_reopened';
export type RoleHandoffStatus = 'delivered' | 'reviewed' | 'returned' | 'failed';
export type RoleHandoffDecision = 'pending' | 'approved' | 'returned' | 'reopened';
export type TaskDecisionCardVerdict = 'improved' | 'not_improved' | 'invalid';

export interface IssueStageDefinition {
  id: string;
  name: string;
  description?: string;
  ownerKind: IssueActorKind;
  ownerId: string;
  rejectable: boolean;
  optional: boolean;
  autoAdvance: boolean;
  gateMode: IssueStageGateMode;
}

export interface IssueTypeTemplate {
  id: string;
  name: string;
  description?: string;
  stageIds: string[];
}

export interface IssueStageState {
  stageId: string;
  status: 'pending' | 'active' | 'completed' | 'rejected' | 'skipped';
  enteredAt?: string;
  completedAt?: string;
  rejectedAt?: string;
  skippedAt?: string;
  ownerKind?: IssueActorKind;
  ownerId?: string;
}

export interface IssueRecord {
  id: string;
  title: string;
  description: string;
  typeId: string;
  status: IssueStatus;
  currentStageId?: string;
  stageStates: IssueStageState[];
  assigneeKind?: IssueActorKind;
  assigneeId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface IssueActivityEvent {
  id: string;
  issueId: string;
  timestamp: string;
  type: string;
  actorKind: IssueActorKind;
  actorId: string;
  message: string;
  stageId?: string;
  metadata?: Record<string, unknown>;
}

export interface RoleHandoffRecord {
  id: string;
  issueId: string;
  timestamp: string;
  fromRole: string;
  toRole: string;
  messageId: string;
  runId?: string;
  evidenceRef: string;
  status: RoleHandoffStatus;
  summary: string;
  openRisk?: string;
  reviewerDecision: RoleHandoffDecision;
}

export interface TaskDecisionCard {
  id: string;
  issueId: string;
  timestamp: string;
  sourceObservationId: string;
  evidenceRef: string;
  query: string;
  decisionSummary: string;
  baselineOutcome: string;
  cardAssistedOutcome: string;
  reviewerVerdict: TaskDecisionCardVerdict;
  reviewerId: string;
}

export interface AgentWorkstationCard {
  agentId: string;
  displayName: string;
  roleName: string;
  status: 'idle' | 'waiting' | 'working';
  activeIssueIds: string[];
  pendingDmCount: number;
  usage: {
    openIssues: number;
    activeStages: number;
    completedStages: number;
  };
  settings: {
    acceptsIssueDm: boolean;
    defaultStageOwner: boolean;
  };
}

interface IssueTrackerDocument {
  stages: IssueStageDefinition[];
  types: IssueTypeTemplate[];
  issues: IssueRecord[];
}

const STORE_PATH = path.join('data', 'issues', 'tracker.json');
const ACTIVITY_PATH = path.join('data', 'issues', 'activity.jsonl');

export class IssueTrackerStore {
  constructor(private readonly root = process.cwd()) {}

  snapshot(): IssueTrackerDocument & { activity: IssueActivityEvent[]; workstations: AgentWorkstationCard[] } {
    const doc = this.load();
    return {
      ...doc,
      activity: this.listActivity(),
      workstations: this.listWorkstations(doc),
    };
  }

  saveStages(stages: IssueStageDefinition[]): IssueTrackerDocument {
    const doc = this.load();
    const nextStages = validateStages(stages);
    validateTypes(doc.types, new Set(nextStages.map(stage => stage.id)));
    doc.stages = nextStages;
    this.save(doc);
    return doc;
  }

  saveTypes(types: IssueTypeTemplate[]): IssueTrackerDocument {
    const doc = this.load();
    doc.types = validateTypes(types, new Set(doc.stages.map(stage => stage.id)));
    this.save(doc);
    return doc;
  }

  createIssue(input: {
    title: string;
    description?: string;
    typeId: string;
    assigneeKind?: IssueActorKind;
    assigneeId?: string;
  }): IssueRecord {
    const doc = this.load();
    const type = doc.types.find(item => item.id === input.typeId);
    if (!type) throw new Error(`Unknown issue type: ${input.typeId}`);
    const stages = type.stageIds.map(stageId => {
      const stage = doc.stages.find(item => item.id === stageId);
      if (!stage) throw new Error(`Issue type ${type.id} references missing stage ${stageId}`);
      return stage;
    });
    const now = new Date().toISOString();
    const issue: IssueRecord = {
      id: `issue-${now.replace(/[-:.TZ]/g, '').slice(0, 14)}-${randomUUID().slice(0, 8)}`,
      title: normalizeText(input.title, 'title', 160),
      description: String(input.description || '').trim().slice(0, 5000),
      typeId: type.id,
      status: 'open',
      stageStates: stages.map(stage => ({
        stageId: stage.id,
        status: 'pending',
        ownerKind: stage.ownerKind,
        ownerId: stage.ownerId,
      })),
      assigneeKind: input.assigneeKind || stages[0]?.ownerKind,
      assigneeId: input.assigneeId || stages[0]?.ownerId,
      createdAt: now,
      updatedAt: now,
    };
    doc.issues.unshift(issue);
    this.appendActivity({
      issueId: issue.id,
      type: 'issue_created',
      actorKind: 'human',
      actorId: 'dashboard',
      message: `Created issue "${issue.title}"`,
    });
    this.enterNextStage(doc, issue, 'system', 'issue created');
    this.save(doc);
    return issue;
  }

  transition(issueId: string, action: 'advance' | 'reject' | 'skip' | 'close', actorId = 'dashboard', comment = ''): IssueRecord {
    if (!['advance', 'reject', 'skip', 'close'].includes(action)) throw new Error(`Invalid transition action: ${action}`);
    const doc = this.load();
    const issue = doc.issues.find(item => item.id === issueId);
    if (!issue) throw new Error(`Unknown issue: ${issueId}`);
    const now = new Date().toISOString();
    const active = issue.stageStates.find(stage => stage.status === 'active');
    if (action === 'close') {
      issue.status = 'closed';
      issue.updatedAt = now;
      this.appendActivity({ issueId, type: 'issue_closed', actorKind: 'human', actorId, message: comment || 'Issue closed' });
      this.save(doc);
      return issue;
    }
    if (!active) throw new Error(`Issue ${issueId} has no active stage.`);
    const definition = doc.stages.find(stage => stage.id === active.stageId);
    if (!definition) throw new Error(`Missing stage definition: ${active.stageId}`);
    if (action === 'reject') {
      if (!definition.rejectable) throw new Error(`Stage ${definition.name} is not rejectable.`);
      active.status = 'rejected';
      active.rejectedAt = now;
      issue.updatedAt = now;
      this.appendActivity({ issueId, type: 'stage_rejected', actorKind: 'human', actorId, stageId: active.stageId, message: comment || `${definition.name} rejected` });
      this.save(doc);
      return issue;
    }
    if (action === 'skip') {
      if (!definition.optional) throw new Error(`Stage ${definition.name} is not optional.`);
      active.status = 'skipped';
      active.skippedAt = now;
      this.appendActivity({ issueId, type: 'stage_skipped', actorKind: 'human', actorId, stageId: active.stageId, message: comment || `${definition.name} skipped` });
    } else {
      active.status = 'completed';
      active.completedAt = now;
      this.appendActivity({ issueId, type: 'stage_completed', actorKind: 'human', actorId, stageId: active.stageId, message: comment || `${definition.name} completed` });
    }
    issue.updatedAt = now;
    this.enterNextStage(doc, issue, actorId, 'stage transition');
    this.save(doc);
    return issue;
  }

  comment(issueId: string, message: string, actorId = 'dashboard'): IssueActivityEvent {
    const doc = this.load();
    if (!doc.issues.some(issue => issue.id === issueId)) throw new Error(`Unknown issue: ${issueId}`);
    return this.appendActivity({
      issueId,
      type: 'comment',
      actorKind: 'human',
      actorId,
      message: normalizeText(message, 'message', 2000),
    });
  }

  assign(issueId: string, assigneeId: string, message = 'Issue assigned'): IssueRecord {
    const doc = this.load();
    const issue = doc.issues.find(item => item.id === issueId);
    if (!issue) throw new Error(`Unknown issue: ${issueId}`);
    issue.assigneeKind = 'agent';
    issue.assigneeId = normalizeText(assigneeId, 'assigneeId', 120);
    issue.updatedAt = new Date().toISOString();
    this.appendActivity({ issueId, type: 'issue_routed', actorKind: 'system', actorId: 'tool-quality-router', message, metadata: { assigneeId: issue.assigneeId } });
    this.save(doc);
    return issue;
  }

  reopen(issueId: string, actorId = 'reviewer-cat', comment = 'Reviewer reopened issue'): IssueRecord {
    const doc = this.load();
    const issue = doc.issues.find(item => item.id === issueId);
    if (!issue) throw new Error(`Unknown issue: ${issueId}`);
    issue.status = 'open';
    issue.updatedAt = new Date().toISOString();
    this.appendActivity({ issueId, type: 'issue_reopened', actorKind: 'agent', actorId, message: comment });
    this.save(doc);
    return issue;
  }

  recordTaskHandoffObservation(input: {
    issueId: string;
    kind: TaskHandoffObservationKind;
    message: string;
    evidenceRef: string;
    actorId?: string;
  }): IssueActivityEvent {
    const doc = this.load();
    if (!doc.issues.some(issue => issue.id === input.issueId)) throw new Error(`Unknown issue: ${input.issueId}`);
    if (!['handoff_missing_context', 'retrieval_miss', 'duplicate_diagnosis', 'issue_reopened'].includes(input.kind)) {
      throw new Error(`Invalid task handoff observation kind: ${input.kind}`);
    }
    const evidenceRef = normalizeText(input.evidenceRef, 'evidenceRef', 1000);
    return this.appendActivity({
      issueId: input.issueId,
      type: 'task_handoff_observation',
      actorKind: 'human',
      actorId: normalizeText(input.actorId || 'dashboard', 'actorId', 120),
      message: normalizeText(input.message, 'message', 2000),
      metadata: {
        observationKind: input.kind,
        evidenceRef,
        confirmed: true,
      },
    });
  }

  recordTaskDecisionCard(input: {
    issueId: string;
    sourceObservationId: string;
    evidenceRef: string;
    query: string;
    decisionSummary: string;
    baselineOutcome: string;
    cardAssistedOutcome: string;
    reviewerVerdict: TaskDecisionCardVerdict;
    reviewerId?: string;
  }): TaskDecisionCard {
    const doc = this.load();
    if (!doc.issues.some(issue => issue.id === input.issueId)) throw new Error(`Unknown issue: ${input.issueId}`);
    const source = this.listActivity().find(event => event.id === input.sourceObservationId && event.issueId === input.issueId);
    if (!source || source.type !== 'task_handoff_observation' || source.metadata?.confirmed !== true) {
      throw new Error('Decision card must cite a confirmed handoff observation on the same issue.');
    }
    if (!['improved', 'not_improved', 'invalid'].includes(input.reviewerVerdict)) throw new Error('Invalid decision card reviewer verdict.');
    const event = this.appendActivity({
      issueId: input.issueId,
      type: 'task_decision_card',
      actorKind: 'human',
      actorId: normalizeText(input.reviewerId || 'reviewer-cat', 'reviewerId', 120),
      message: normalizeText(input.decisionSummary, 'decisionSummary', 1000),
      metadata: {
        sourceObservationId: source.id,
        evidenceRef: normalizeText(input.evidenceRef, 'evidenceRef', 1000),
        query: normalizeText(input.query, 'query', 500),
        baselineOutcome: normalizeText(input.baselineOutcome, 'baselineOutcome', 1000),
        cardAssistedOutcome: normalizeText(input.cardAssistedOutcome, 'cardAssistedOutcome', 1000),
        reviewerVerdict: input.reviewerVerdict,
        evaluatedOnRealSample: true,
      },
    });
    return this.toTaskDecisionCard(event);
  }

  listTaskDecisionCards(): TaskDecisionCard[] {
    return this.listActivity(5000)
      .filter(event => event.type === 'task_decision_card' && event.metadata?.evaluatedOnRealSample === true)
      .map(event => this.toTaskDecisionCard(event));
  }

  listP3Evidence(): IssueActivityEvent[] {
    return this.listActivity(5000);
  }

  recordRoleHandoff(input: {
    issueId: string;
    fromRole: string;
    toRole: string;
    messageId: string;
    runId?: string;
    evidenceRef: string;
    status: RoleHandoffStatus;
    summary: string;
    openRisk?: string;
    reviewerDecision?: RoleHandoffDecision;
    actorId?: string;
  }): RoleHandoffRecord {
    const doc = this.load();
    if (!doc.issues.some(issue => issue.id === input.issueId)) throw new Error(`Unknown issue: ${input.issueId}`);
    if (!['delivered', 'reviewed', 'returned', 'failed'].includes(input.status)) throw new Error(`Invalid role handoff status: ${input.status}`);
    const reviewerDecision = input.reviewerDecision || 'pending';
    if (!['pending', 'approved', 'returned', 'reopened'].includes(reviewerDecision)) throw new Error(`Invalid reviewer decision: ${reviewerDecision}`);
    const fromRole = normalizeText(input.fromRole, 'fromRole', 120);
    const toRole = normalizeText(input.toRole, 'toRole', 120);
    const messageId = normalizeText(input.messageId, 'messageId', 200);
    const evidenceRef = normalizeText(input.evidenceRef, 'evidenceRef', 1000);
    const summary = normalizeText(input.summary, 'summary', 2000);
    const runId = String(input.runId || '').trim().slice(0, 200) || undefined;
    const openRisk = String(input.openRisk || '').trim().slice(0, 1000) || undefined;
    const event = this.appendActivity({
      issueId: input.issueId,
      type: 'role_handoff',
      actorKind: 'agent',
      actorId: normalizeText(input.actorId || fromRole, 'actorId', 120),
      message: summary,
      metadata: { fromRole, toRole, messageId, runId, evidenceRef, status: input.status, openRisk, reviewerDecision },
    });
    return { id: event.id, issueId: event.issueId, timestamp: event.timestamp, fromRole, toRole, messageId, runId, evidenceRef, status: input.status, summary, openRisk, reviewerDecision };
  }

  listRoleHandoffs(issueId: string): RoleHandoffRecord[] {
    const doc = this.load();
    if (!doc.issues.some(issue => issue.id === issueId)) throw new Error(`Unknown issue: ${issueId}`);
    return this.listActivity()
      .filter(event => event.issueId === issueId && event.type === 'role_handoff')
      .map(event => ({
        id: event.id,
        issueId: event.issueId,
        timestamp: event.timestamp,
        fromRole: String(event.metadata?.fromRole || ''),
        toRole: String(event.metadata?.toRole || ''),
        messageId: String(event.metadata?.messageId || ''),
        runId: event.metadata?.runId ? String(event.metadata.runId) : undefined,
        evidenceRef: String(event.metadata?.evidenceRef || ''),
        status: event.metadata?.status as RoleHandoffStatus,
        summary: event.message,
        openRisk: event.metadata?.openRisk ? String(event.metadata.openRisk) : undefined,
        reviewerDecision: (event.metadata?.reviewerDecision || 'pending') as RoleHandoffDecision,
      }));
  }

  activeStage(issueId: string): { issue: IssueRecord; stage: IssueStageDefinition } {
    const doc = this.load();
    const issue = doc.issues.find(item => item.id === issueId);
    if (!issue) throw new Error(`Unknown issue: ${issueId}`);
    const state = issue.stageStates.find(item => item.status === 'active');
    if (!state) throw new Error(`Issue ${issueId} has no active stage.`);
    const stage = doc.stages.find(item => item.id === state.stageId);
    if (!stage) throw new Error(`Missing stage definition: ${state.stageId}`);
    return { issue, stage };
  }

  recordExecutionRun(input: {
    issueId: string;
    stageId: string;
    runId: string;
    status: string;
    message: string;
    actorId?: string;
  }): IssueActivityEvent {
    const { stage } = this.activeStage(input.issueId);
    if (stage.id !== input.stageId) throw new Error(`Issue ${input.issueId} is not active at stage ${input.stageId}.`);
    return this.appendActivity({
      issueId: input.issueId,
      type: 'execution_run',
      actorKind: 'system',
      actorId: input.actorId || 'execution-runtime',
      stageId: input.stageId,
      message: normalizeText(input.message, 'message', 2000),
      metadata: { runId: input.runId, status: input.status },
    });
  }

  private enterNextStage(doc: IssueTrackerDocument, issue: IssueRecord, actorId: string, reason: string): void {
    const next = issue.stageStates.find(stage => stage.status === 'pending');
    if (!next) {
      issue.currentStageId = undefined;
      issue.status = 'closed';
      issue.updatedAt = new Date().toISOString();
      this.appendActivity({
        issueId: issue.id,
        type: 'issue_auto_closed',
        actorKind: 'system',
        actorId: 'workflow',
        message: 'All stages completed.',
      });
      return;
    }
    const definition = doc.stages.find(stage => stage.id === next.stageId);
    if (!definition) throw new Error(`Missing stage definition: ${next.stageId}`);
    const now = new Date().toISOString();
    next.status = 'active';
    next.enteredAt = now;
    next.ownerKind = definition.ownerKind;
    next.ownerId = definition.ownerId;
    issue.currentStageId = next.stageId;
    issue.assigneeKind = definition.ownerKind;
    issue.assigneeId = definition.ownerId;
    issue.updatedAt = now;
    this.appendActivity({
      issueId: issue.id,
      type: 'stage_entered',
      actorKind: 'system',
      actorId: 'workflow',
      stageId: next.stageId,
      message: `Entered ${definition.name} (${reason}).`,
      metadata: {
        ownerKind: definition.ownerKind,
        ownerId: definition.ownerId,
        gateMode: definition.gateMode,
        autoAdvance: definition.autoAdvance,
      },
    });
    if (definition.ownerKind === 'agent') {
      this.appendActivity({
        issueId: issue.id,
        type: 'agent_dm_prompt',
        actorKind: 'system',
        actorId: 'workflow',
        stageId: next.stageId,
        message: `DM to ${definition.ownerId}: ${issue.title} needs ${definition.name}.`,
        metadata: { agentId: definition.ownerId },
      });
    }
    if (definition.autoAdvance && definition.gateMode === 'auto') {
      next.status = 'completed';
      next.completedAt = new Date().toISOString();
      this.appendActivity({
        issueId: issue.id,
        type: 'stage_auto_completed',
        actorKind: 'system',
        actorId: definition.ownerId || 'workflow',
        stageId: next.stageId,
        message: `${definition.name} completed automatically.`,
      });
      this.enterNextStage(doc, issue, definition.ownerId || actorId, 'auto advance');
    }
  }

  private load(): IssueTrackerDocument {
    const filePath = this.storePath();
    if (!fs.existsSync(filePath)) {
      const defaults = defaultDocument();
      this.save(defaults);
      return defaults;
    }
    const raw = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
    return {
      stages: validateStages(raw.stages || defaultDocument().stages),
      types: validateTypes(raw.types || defaultDocument().types, new Set((raw.stages || defaultDocument().stages).map((stage: any) => stage.id))),
      issues: Array.isArray(raw.issues) ? raw.issues : [],
    };
  }

  private save(doc: IssueTrackerDocument): void {
    const filePath = this.storePath();
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, `${JSON.stringify(doc, null, 2)}\n`, 'utf-8');
  }

  private listActivity(limit = 300): IssueActivityEvent[] {
    const filePath = this.activityPath();
    if (!fs.existsSync(filePath)) return [];
    return fs.readFileSync(filePath, 'utf-8')
      .split(/\r?\n/)
      .filter(Boolean)
      .map(line => {
        try { return JSON.parse(line) as IssueActivityEvent; } catch { return null; }
      })
      .filter(Boolean)
      .slice(-Math.max(1, Math.min(limit, 5000)))
      .reverse() as IssueActivityEvent[];
  }

  private appendActivity(input: Omit<IssueActivityEvent, 'id' | 'timestamp'>): IssueActivityEvent {
    const event: IssueActivityEvent = {
      id: `evt-${randomUUID()}`,
      timestamp: new Date().toISOString(),
      ...input,
    };
    const filePath = this.activityPath();
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.appendFileSync(filePath, `${JSON.stringify(event)}\n`, 'utf-8');
    return event;
  }

  private toTaskDecisionCard(event: IssueActivityEvent): TaskDecisionCard {
    return {
      id: event.id,
      issueId: event.issueId,
      timestamp: event.timestamp,
      sourceObservationId: String(event.metadata?.sourceObservationId || ''),
      evidenceRef: String(event.metadata?.evidenceRef || ''),
      query: String(event.metadata?.query || ''),
      decisionSummary: event.message,
      baselineOutcome: String(event.metadata?.baselineOutcome || ''),
      cardAssistedOutcome: String(event.metadata?.cardAssistedOutcome || ''),
      reviewerVerdict: event.metadata?.reviewerVerdict as TaskDecisionCardVerdict,
      reviewerId: event.actorId,
    };
  }

  private listWorkstations(doc: IssueTrackerDocument): AgentWorkstationCard[] {
    const agentIds = new Set<string>();
    for (const stage of doc.stages) if (stage.ownerKind === 'agent') agentIds.add(stage.ownerId);
    for (const issue of doc.issues) if (issue.assigneeKind === 'agent' && issue.assigneeId) agentIds.add(issue.assigneeId);
    const activity = this.listActivity();
    return [...agentIds].sort().map(agentId => {
      const activeIssues = doc.issues.filter(issue => issue.status === 'open' && issue.assigneeKind === 'agent' && issue.assigneeId === agentId);
      const completedStages = doc.issues.flatMap(issue => issue.stageStates).filter(stage => stage.ownerKind === 'agent' && stage.ownerId === agentId && stage.status === 'completed').length;
      const pendingDmCount = activity.filter(event => event.type === 'agent_dm_prompt' && event.metadata?.agentId === agentId).length;
      return {
        agentId,
        displayName: agentId.replace(/-/g, ' '),
        roleName: agentId,
        status: activeIssues.length ? 'working' : pendingDmCount ? 'waiting' : 'idle',
        activeIssueIds: activeIssues.map(issue => issue.id),
        pendingDmCount,
        usage: {
          openIssues: activeIssues.length,
          activeStages: activeIssues.length,
          completedStages,
        },
        settings: {
          acceptsIssueDm: true,
          defaultStageOwner: doc.stages.some(stage => stage.ownerKind === 'agent' && stage.ownerId === agentId),
        },
      };
    });
  }

  private storePath(): string {
    return path.resolve(this.root, process.env.XIAOBA_ISSUE_TRACKER_PATH || STORE_PATH);
  }

  private activityPath(): string {
    return path.resolve(this.root, process.env.XIAOBA_ISSUE_ACTIVITY_PATH || ACTIVITY_PATH);
  }
}

function defaultDocument(): IssueTrackerDocument {
  const stages: IssueStageDefinition[] = [
    { id: 'draft', name: 'Draft', ownerKind: 'human', ownerId: 'operator', rejectable: false, optional: false, autoAdvance: false, gateMode: 'manual' },
    { id: 'evaluate', name: 'Evaluate', ownerKind: 'agent', ownerId: 'inspector-cat', rejectable: true, optional: false, autoAdvance: false, gateMode: 'manual' },
    { id: 'tf-upload', name: 'TF Upload', ownerKind: 'system', ownerId: 'system', rejectable: false, optional: true, autoAdvance: true, gateMode: 'auto' },
    { id: 'implement', name: 'Implement', ownerKind: 'agent', ownerId: 'engineer-cat', rejectable: true, optional: false, autoAdvance: false, gateMode: 'manual' },
    { id: 'review', name: 'Review', ownerKind: 'agent', ownerId: 'reviewer-cat', rejectable: true, optional: false, autoAdvance: false, gateMode: 'manual' },
    { id: 'acceptance', name: 'Acceptance', ownerKind: 'human', ownerId: 'operator', rejectable: true, optional: false, autoAdvance: false, gateMode: 'manual' },
    { id: 'closed', name: 'Closed', ownerKind: 'system', ownerId: 'system', rejectable: false, optional: false, autoAdvance: true, gateMode: 'auto' },
  ];
  return {
    stages,
    types: [
      { id: 'development', name: 'Development', description: 'Full dev workflow.', stageIds: ['draft', 'evaluate', 'tf-upload', 'implement', 'review', 'acceptance', 'closed'] },
      { id: 'light-dev', name: 'Light Development', description: 'Small change workflow.', stageIds: ['draft', 'implement', 'review', 'closed'] },
      { id: 'research', name: 'Research', description: 'Research and tracking workflow.', stageIds: ['draft', 'evaluate', 'acceptance', 'closed'] },
      { id: 'tracking', name: 'Tracking', description: 'Follow-up workflow.', stageIds: ['draft', 'acceptance', 'closed'] },
    ],
    issues: [],
  };
}

function validateStages(input: unknown): IssueStageDefinition[] {
  if (!Array.isArray(input)) throw new Error('stages must be an array');
  return input.map((stage: any) => ({
    id: normalizeId(stage.id, 'stage id'),
    name: normalizeText(stage.name, 'stage name', 80),
    description: typeof stage.description === 'string' ? stage.description.slice(0, 300) : undefined,
    ownerKind: normalizeActorKind(stage.ownerKind),
    ownerId: normalizeText(stage.ownerId || 'operator', 'ownerId', 120),
    rejectable: Boolean(stage.rejectable),
    optional: Boolean(stage.optional),
    autoAdvance: Boolean(stage.autoAdvance),
    gateMode: stage.gateMode === 'auto' ? 'auto' : 'manual',
  }));
}

function validateTypes(input: unknown, stageIds: Set<string>): IssueTypeTemplate[] {
  if (!Array.isArray(input)) throw new Error('types must be an array');
  return input.map((type: any) => {
    const ids = Array.isArray(type.stageIds) ? type.stageIds.map((id: unknown) => normalizeId(id, 'stageId')) : [];
    if (!ids.length) throw new Error(`issue type ${type.id} requires at least one stage`);
    for (const id of ids) if (!stageIds.has(id)) throw new Error(`issue type ${type.id} references unknown stage ${id}`);
    return {
      id: normalizeId(type.id, 'type id'),
      name: normalizeText(type.name, 'type name', 80),
      description: typeof type.description === 'string' ? type.description.slice(0, 300) : undefined,
      stageIds: ids,
    };
  });
}

function normalizeId(value: unknown, label: string): string {
  const text = String(value || '').trim();
  if (!/^[A-Za-z0-9_.:@-]{1,120}$/.test(text)) throw new Error(`Invalid ${label}: ${text}`);
  return text;
}

function normalizeText(value: unknown, label: string, max: number): string {
  const text = String(value || '').trim();
  if (!text) throw new Error(`${label} is required`);
  return text.slice(0, max);
}

function normalizeActorKind(value: unknown): IssueActorKind {
  return value === 'agent' || value === 'system' ? value : 'human';
}
