import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {randomUUID} from 'node:crypto';
import {startRun,getRun,recordEvidence,sourceFingerprint} from '../scripts/harness/engineering.mjs';
import {learningCandidates,promoteLearning,reusableLearning} from '../scripts/harness/learning.mjs';
import {catalog,loadCapability} from '../scripts/harness/catalog.mjs';
import {fileURLToPath} from 'node:url';
const exec=promisify(execFile);
async function fixture(t){const root=await fs.mkdtemp(path.join(os.tmpdir(),'forge-engineering-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));return root;}
test('engineering receipts enforce stage order, current verification, independent review and optimistic concurrency',async t=>{
 const root=await fixture(t);await fs.writeFile(path.join(root,'.gitignore'),'.forge/\n');await fs.writeFile(path.join(root,'source.txt'),'v1');
 for(const args of [['init'],['add','.'],['-c','user.name=Test','-c','user.email=test@example.invalid','commit','-m','fixture']])await exec('git',args,{cwd:root});
 let run=await startRun(root,{request:'Add a reviewed harness change',author:'builder'});
 const record=async(stage,extra={})=>{run=await recordEvidence(root,run.id,{stage,actor:'builder',summary:'Concrete evidence for this engineering stage.',revision:run.revision,...extra});return run;};
 await assert.rejects(record('implementation'),/preceding stages/);
 for(const stage of ['research','architecture','plan'])await record(stage);
 await record('implementation',{actor:'other-builder'});
 await fs.writeFile(path.join(root,'.forge/evidence.txt'),'Independent review of current diff and regression evidence.');
 await assert.rejects(record('tests',{artifacts:['.forge/evidence.txt']}),/verification receipt/);
 const receipt={schema:'asset-forge-verification-v1',passed:true,sourceUnchanged:true,fingerprint:await sourceFingerprint(root),checks:[{passed:true,exitCode:0},{passed:true,exitCode:0}]};
 await fs.writeFile(path.join(root,'.forge/verification.json'),JSON.stringify(receipt));
 await record('tests',{artifacts:['.forge/verification.json']});
 await assert.rejects(record('code-review',{artifacts:['.forge/evidence.txt']}),/Independent/);
 await assert.rejects(record('code-review',{actor:'other-builder',artifacts:['.forge/evidence.txt']}),/Independent/);
 await record('code-review',{actor:'reviewer',artifacts:['.forge/evidence.txt']});
 await assert.rejects(record('security-review',{revision:0,artifacts:['.forge/evidence.txt']}),/revision conflict/);
 await fs.writeFile(path.join(root,'source.txt'),'v2');assert.equal((await getRun(root,run.id)).nextStage,'tests');
 await assert.rejects(record('security-review',{artifacts:['.forge/evidence.txt']}),/current source/);
});
test('learning cannot promote technical-only jobs; promotion is immutable and revocation stops reuse',async t=>{
 const root=await fixture(t),old=process.env.ASSET_FORGE_DATA_ROOT;process.env.ASSET_FORGE_DATA_ROOT=root;
 t.after(()=>{if(old===undefined)delete process.env.ASSET_FORGE_DATA_ROOT;else process.env.ASSET_FORGE_DATA_ROOT=old;});
 const jobs=path.join(root,'jobs'),recipes=path.join(root,'public/generated/Asset Forge Library/Build Recipes');await fs.mkdir(recipes,{recursive:true});
 const ids=[randomUUID(),randomUUID(),randomUUID()],steps=['Create a foliage trunk','Export bounded foliage mesh'];
 for(const id of ids){await fs.mkdir(path.join(jobs,id),{recursive:true});await fs.writeFile(path.join(jobs,id,'job.json'),JSON.stringify({id,plan:{build_steps:steps},state:'review_required',quality:{passed:true}}));await fs.writeFile(path.join(recipes,id+'.json'),JSON.stringify({schema:'asset-forge-build-recipe-v1',job_id:id,plan:{build_steps:steps},qa:{passed:true},resources:[]}));}
 let c=(await learningCandidates(root,jobs)).candidates[0];assert.equal(c.technicalSuccesses,3);assert.equal(c.promotable,false);
 await assert.rejects(promoteLearning(root,jobs,c.id,{reviewer:'user',note:'Reviewed procedure and all source evidence.'}),/three distinct/);
 for(const id of ids){const file=path.join(jobs,id,'job.json'),j=JSON.parse(await fs.readFile(file));j.state='complete';j.visualReview={approved:true};await fs.writeFile(file,JSON.stringify(j));}
 c=(await learningCandidates(root,jobs)).candidates[0];assert.equal(c.promotable,true);
 const promoted=await promoteLearning(root,jobs,c.id,{reviewer:'user',note:'Reviewed procedure and all source evidence.'});assert.equal(promoted.automaticExecution,false);
 await assert.rejects(promoteLearning(root,jobs,c.id,{reviewer:'user',note:'Reviewed procedure and all source evidence.'}),/EEXIST/);
 assert.equal((await reusableLearning(root,jobs,'foliage')).length,1);
 const file=path.join(jobs,ids[0],'job.json'),j=JSON.parse(await fs.readFile(file));j.visualReview.approved=false;await fs.writeFile(file,JSON.stringify(j));
 assert.equal((await reusableLearning(root,jobs,'foliage')).length,0);
 assert.equal((await fs.readdir(recipes)).filter(x=>x.endsWith('.json')).length,3);
 // Distinct procedures must not merge merely because their first 30 steps match.
 for(const [i,id] of ids.entries()){
  const steps=[...Array(30).fill('Shared step'),'Different final step '+i];
  await fs.writeFile(path.join(jobs,id,'job.json'),JSON.stringify({id,plan:{build_steps:steps},state:'complete',quality:{passed:true},visualReview:{approved:true}}));
  await fs.writeFile(path.join(recipes,id+'.json'),JSON.stringify({schema:'asset-forge-build-recipe-v1',job_id:id,plan:{build_steps:steps},qa:{passed:true},resources:[]}));
 }
 const distinct=(await learningCandidates(root,jobs)).candidates;assert.equal(distinct.length,3);assert.ok(distinct.every(c=>!c.promotable));
});
test('catalog loads one bounded capability and rejects arbitrary paths',async()=>{
 const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),c=await catalog(root);
 assert.equal(c.roles.length,9);assert.equal(c.workflows.length,9);
 for(const item of [...c.roles,...c.workflows]){const loaded=await loadCapability(root,item.name);assert.ok(loaded.estimatedTokens<4000);assert.ok(loaded.content.length>100);}
 await assert.rejects(loadCapability(root,'../../.forge/token'),/Unknown/);
});
