import test from 'node:test';
import assert from 'node:assert/strict';
import {limits,account,beforeProcess,beforeCloud,observe,recordFailure,beforeRetry,safeRecovery,usageSummary} from '../scripts/local-first.mjs';
test('local routing is fail-closed; cumulative budgets and unpriced cost caps cannot be bypassed',()=>{
 const j={mode:'local'};account(j);
 assert.throws(()=>beforeCloud(j,{cloudEnabled:true,maxConcurrentCloudJobs:1},0),/deterministic/);
 j.mode='new';assert.throws(()=>beforeCloud(j,{cloudEnabled:false},0),/Kill Switch/);
 assert.throws(()=>beforeCloud(j,{cloudEnabled:true,maxConcurrentCloudJobs:1},1),/concurrency/);
 j.limits.maxCloudCalls=0;assert.throws(()=>beforeCloud(j,{cloudEnabled:true,maxConcurrentCloudJobs:1},0),/limit/);
 j.limits.maxCloudCalls=3;j.limits.maxEstimatedCostUsd=1;assert.throws(()=>beforeCloud(j,{cloudEnabled:true,maxConcurrentCloudJobs:1},0),/pricing/);
 j.usage.executionMs=j.limits.maxExecutionMs;assert.throws(()=>beforeProcess(j),/time/);
 assert.throws(()=>limits({maxRetries:-1}),/Invalid/);assert.throws(()=>limits({surprise:1}),/Unknown/);
});
test('provider event counts, backoff, repeated failure and restart policy are explicit',()=>{
 const j={mode:'new'};account(j);
 observe(j,{type:'turn.started'});observe(j,{type:'item.started',item:{type:'command_execution'}});
 observe(j,{type:'turn.completed',usage:{input_tokens:10,output_tokens:2,cached_input_tokens:3}});
 assert.equal(j.usage.aiTurns,1);assert.equal(j.usage.toolCalls,1);assert.equal(j.usage.inputTokens,10);
 assert.equal(recordFailure(j,'same error'),false);assert.throws(()=>beforeRetry(j),/backoff/);
 j.retryAfter=0;beforeRetry(j);assert.equal(j.usage.retries,1);assert.equal(recordFailure(j,'same error'),true);
 assert.throws(()=>beforeRetry(j),/Repeated/);
 assert.equal(safeRecovery({mode:'new',state:'queued'}),false);assert.equal(safeRecovery({mode:'local',state:'queued'}),true);
 assert.equal(safeRecovery({mode:'local',state:'cancelled'}),false);
 const report=usageSummary([j,{id:'historical'}]);assert.equal(report.unmeteredHistoricalJobs,1);assert.equal(report.estimatedCostUsd,null);assert.equal(report.accountUsageAvailable,false);
});
