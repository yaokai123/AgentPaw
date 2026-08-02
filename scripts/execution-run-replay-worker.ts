import { ExecutionRunStore } from '../src/core/execution-run-store';

const command = process.argv[2];
const root = process.env.XIAOBA_EXECUTION_RUN_REPLAY_ROOT || process.cwd();
const runId = process.env.XIAOBA_EXECUTION_RUN_REPLAY_ID || '';
const store = new ExecutionRunStore(root);

async function main() {
if (command === 'pause-for-approval') {
  const run = await store.create({ source: 'workflow', title: 'MySQL approval replay', workflowId: 'mysql-approval-replay', identity: { tenantId: 'local', workspaceId: 'replay', userId: 'verifier' } });
  await store.start(run.runId);
  await store.completeStep(run.runId, 'read-proof');
  const paused = await store.requestApproval(run.runId, { nodeId: 'approval', message: 'Approve the recovered write-contract simulation.', completedStepIds: ['read-proof'] });
  console.log(JSON.stringify({ event: 'paused', runId: paused.runId, status: paused.status, approval: paused.approval, completedStepIds: paused.completedStepIds }));
} else if (command === 'approve-resume-verify') {
  if (!runId) throw new Error('XIAOBA_EXECUTION_RUN_REPLAY_ID is required.');
  const paused = await store.get(runId);
  if (!paused || paused.status !== 'paused' || paused.approval?.status !== 'pending' || !paused.completedStepIds.includes('read-proof')) throw new Error('worker B could not restore the pending approval from MySQL.');
  await store.decideApproval(runId, { decision: 'approved', decidedBy: 'cross-process-verifier', comment: 'replay approval' });
  await store.start(runId);
  await store.completeStep(runId, 'approval');
  await store.completeStep(runId, 'write-contract-simulation');
  await store.attachEvidence(runId, { evidenceRefs: ['verifier:mysql-approval-replay:passed'] });
  const completed = await store.succeed(runId);
  const verifierPassed = completed.evidenceRefs.includes('verifier:mysql-approval-replay:passed') && completed.completedStepIds.join(',') === 'read-proof,approval,write-contract-simulation';
  console.log(JSON.stringify({ event: 'resumed', runId: completed.runId, status: completed.status, verifierPassed, completedStepIds: completed.completedStepIds }));
} else throw new Error(`Unknown replay worker command: ${command}`);
}

void main();
