import assert from 'node:assert/strict';
import test from 'node:test';
import { queryTaskDecisionCandidates } from '../src/utils/task-decision-retrieval';

test('confirmed decision confidence band removes weaker overlapping issue candidates', () => {
  const result = queryTaskDecisionCandidates({
    issues: [{
      id: 'issue-deploy',
      title: 'Deployment verification',
      description: 'Confirm the deployment decision and reviewer handoff.',
      typeId: 'tracking',
      status: 'open',
      stageStates: [],
      createdAt: '2026-07-26T00:00:00.000Z',
      updatedAt: '2026-07-26T00:00:00.000Z',
    }],
    activity: [{
      id: 'activity-confirmed',
      issueId: 'issue-deploy',
      timestamp: '2026-07-26T00:05:00.000Z',
      type: 'task_handoff_observation',
      actorKind: 'human',
      actorId: 'operator',
      message: 'Verified deployment decision was unavailable during handoff.',
      metadata: { confirmed: true, evidenceRef: 'ledger:deploy' },
    }],
  }, 'verified deployment decision handoff');

  assert.deepEqual(result.candidates.map(candidate => candidate.reference), [
    'issue:issue-deploy#activity:activity-confirmed',
  ]);
});

test('weak one-token overlap does not create a memory candidate', () => {
  const result = queryTaskDecisionCandidates({
    issues: [{
      id: 'issue-layout',
      title: 'Deployment layout',
      description: 'Review visual spacing only.',
      typeId: 'tracking',
      status: 'open',
      stageStates: [],
      createdAt: '2026-07-26T00:00:00.000Z',
      updatedAt: '2026-07-26T00:00:00.000Z',
    }],
    activity: [],
  }, 'deployment rollback database migration');

  assert.equal(result.candidates.length, 0);
});
