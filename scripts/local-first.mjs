// Policy and accounting for the existing worker; no second scheduler or model client.
import {createHash} from 'node:crypto';
export const LOCAL_MODES=new Set(['local','environment','map','surfaces','buildings']);
export const DEFAULT_LIMITS=Object.freeze({maxCloudCalls:3,maxAiTurns:6,maxToolCalls:40,maxProcesses:24,maxRetries:2,maxRepeatedErrors:2,maxExecutionMs:1200000,maxEstimatedCostUsd:null});
export function limits(input={}){
 if(!input||typeof input!=='object'||Array.isArray(input))throw Error('Invalid job limits');
 const result={...DEFAULT_LIMITS,...input};
 for(const [key,value] of Object.entries(result)){
  if(!Object.hasOwn(DEFAULT_LIMITS,key))throw Error('Unknown limit: '+key);
  if(key==='maxEstimatedCostUsd'){if(value!==null&&(!Number.isFinite(value)||value<0))throw Error('Invalid cost cap');}
  else if(!Number.isSafeInteger(value)||value<0||value>86400000)throw Error('Invalid limit: '+key);
 }
 return result;
}
export function account(j){
 j.limits=limits(j.limits);
 j.usage??={cloudCalls:0,aiTurns:0,toolCalls:0,processes:0,retries:0,executionMs:0,inputTokens:0,outputTokens:0,cachedInputTokens:0,tokenReports:0,estimatedCostUsd:null};
 j.execution??={executor:LOCAL_MODES.has(j.mode)?'local-deterministic':'cloud-ai',reason:LOCAL_MODES.has(j.mode)?'Existing trusted builder':'No matching deterministic builder selected'};
 return j.usage;
}
export function beforeProcess(j){
 const u=account(j);
 if(u.processes>=j.limits.maxProcesses)throw Error('Budget: process limit reached');
 const remaining=j.limits.maxExecutionMs-u.executionMs;
 if(remaining<=0)throw Error('Budget: execution time exhausted');
 return remaining;
}
export function beforeCloud(j,policy,active){
 const u=account(j);
 if(LOCAL_MODES.has(j.mode))throw Error('Budget: deterministic jobs cannot invoke cloud AI');
 if(!policy.cloudEnabled)throw Error('Budget: Cloud AI Kill Switch is ON');
 if(active>=policy.maxConcurrentCloudJobs)throw Error('Budget: cloud concurrency limit reached');
 if(u.cloudCalls>=j.limits.maxCloudCalls||u.aiTurns>=j.limits.maxAiTurns||u.toolCalls>=j.limits.maxToolCalls)throw Error('Budget: AI request, turn or tool limit reached');
 if(j.limits.maxEstimatedCostUsd!==null)throw Error('Budget: cost cap cannot be enforced without provider pricing; cloud request blocked');
 beforeProcess(j);
}
export function observe(j,event){
 const u=account(j);
 if(event.type==='turn.started')u.aiTurns++;
 if(event.type==='item.started'&&['command_execution','mcp_tool_call','web_search'].includes(event.item?.type))u.toolCalls++;
 if(event.type==='turn.completed'&&event.usage){
  const n=key=>Number.isFinite(event.usage[key])&&event.usage[key]>=0?event.usage[key]:0;
  u.inputTokens+=n('input_tokens');u.outputTokens+=n('output_tokens');u.cachedInputTokens+=n('cached_input_tokens');u.tokenReports++;
 }
 return u.aiTurns>j.limits.maxAiTurns||u.toolCalls>j.limits.maxToolCalls;
}
export function recordFailure(j,message){
 account(j);
 // Fingerprint within this job; paths and changing timing should not hide a repeat.
 const normalized=String(message).replace(/[a-f0-9]{8}-[a-f0-9-]{27}/gi,'<id>').replace(/\b\d+(?:\.\d+)?(?:ms|s)\b/g,'<time>');
 const fingerprint=createHash('sha256').update(normalized).digest('hex');
 j.failures??={};j.failures[fingerprint]=(j.failures[fingerprint]||0)+1;
 j.lastFailure={fingerprint,count:j.failures[fingerprint],message:String(message).slice(0,2000)};
 j.retryAfter=Date.now()+Math.min(60000,1000*2**j.usage.retries);
 return j.lastFailure.count>=j.limits.maxRepeatedErrors;
}
export function beforeRetry(j){
 account(j);
 if(j.usage.retries>=j.limits.maxRetries)throw Error('Retry limit reached. Inspect the saved failure before changing limits.');
 if(j.lastFailure?.count>=j.limits.maxRepeatedErrors)throw Error('Repeated failure limit reached. Fix the cause before changing limits.');
 if(Date.now()<(j.retryAfter||0))throw Error('Retry backoff active until '+new Date(j.retryAfter).toISOString());
 beforeProcess(j);j.usage.retries++;
}
export function safeRecovery(j){return LOCAL_MODES.has(j.mode)&&!['cancelled','cancel_requested','paused'].includes(j.state);}
export function usageSummary(jobs){
 const rows=jobs.map(j=>({id:j.id,prompt:j.prompt,mode:j.mode,state:j.state,batchId:j.batchId||null,execution:j.execution||null,usage:j.usage||null,limits:j.limits||null,quality:j.quality||null,lastFailure:j.lastFailure||null}));
 return {jobs:rows,measured:rows.filter(j=>j.usage).reduce((a,j)=>{for(const key of ['cloudCalls','aiTurns','toolCalls','processes','retries','executionMs','inputTokens','outputTokens','tokenReports'])a[key]+=j.usage[key]||0;return a;},{cloudCalls:0,aiTurns:0,toolCalls:0,processes:0,retries:0,executionMs:0,inputTokens:0,outputTokens:0,tokenReports:0}),unmeteredHistoricalJobs:rows.filter(j=>!j.usage).length,estimatedCostUsd:null,accountUsageAvailable:false,scope:'Worker subprocess launches and provider-reported events only. Not ChatGPT account usage. CLI internal requests and token usage before interrupted reports may be unavailable.'};
}
