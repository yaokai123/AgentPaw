import 'dotenv/config';
process.env.XIAOBA_WRITE_RECEIPT_ENABLED ||= 'true';
import { createHash } from 'crypto';
import { ExecutionRunStore } from '../src/core/execution-run-store';
import { WriteExecutionReceipt } from '../src/workflow/write-execution-receipt';

async function main(){
const payload={kind:'controlled-receipt',value:'mysql-recovery'}; const digest=createHash('sha256').update(JSON.stringify(payload,Object.keys(payload).sort())).digest('hex');
const runs=new ExecutionRunStore(); const run=await runs.create({source:'workflow',title:'write receipt MySQL recovery',workflowId:'write-receipt'});
await runs.start(run.runId); await runs.requestApproval(run.runId,{nodeId:'approval',targetNodeId:'write-receipt',argsDigest:digest,message:'approve receipt',completedStepIds:[]}); await runs.decideApproval(run.runId,{decision:'approved',decidedBy:'replay'}); await runs.start(run.runId);
try{await new WriteExecutionReceipt(runs).execute({runId:run.runId,nodeId:'write-receipt',attempt:1,payload,crashAt:'before_write'});}catch(error:any){if(!String(error.message).includes('simulated crash'))throw error;}
const beforeRecovered=await new WriteExecutionReceipt(runs).execute({runId:run.runId,nodeId:'write-receipt',attempt:1,payload});
try{await new WriteExecutionReceipt(runs).execute({runId:run.runId,nodeId:'write-receipt',attempt:2,payload,crashAt:'after_write'});}catch(error:any){if(!String(error.message).includes('simulated crash'))throw error;}
const afterRecovered=await new WriteExecutionReceipt(runs).execute({runId:run.runId,nodeId:'write-receipt',attempt:2,payload}); await runs.completeStep(run.runId,'write-receipt'); await runs.succeed(run.runId); const final=await runs.get(run.runId); const events=await runs.events(run.runId);
if(!beforeRecovered.recovered||!afterRecovered.recovered||final?.status!=='succeeded'||!events.some(event=>event.eventType==='VERIFIER_RESULT'))throw new Error('write receipt recovery or event projection failed'); console.log(`PASS mysql_write_receipt_recovery - runId=${run.runId} before=${beforeRecovered.artifactPath} after=${afterRecovered.artifactPath}`);
}
void main();
