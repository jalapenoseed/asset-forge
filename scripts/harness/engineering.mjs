import fs from 'node:fs/promises';
import path from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {createHash,randomUUID} from 'node:crypto';
import {atomicJSON} from '../library.mjs';
const exec=promisify(execFile);
export const stages=['research','architecture','plan','implementation','tests','code-review','security-review','technical-validation','performance-review','visual-review','learning'];
const dependent=new Set(stages.slice(4));
const idPattern=/^[a-f0-9-]{36}$/;
const digest=x=>createHash('sha256').update(x).digest('hex');
export async function sourceFingerprint(root){
 const {stdout}=await exec('git',['ls-files','-co','--exclude-standard','-z'],{cwd:root,maxBuffer:4e6});
 const names=[...new Set(stdout.split('\0').filter(Boolean))].sort(),hash=createHash('sha256');
 for(const name of names){hash.update(name+'\0');try{hash.update(await fs.readFile(path.join(root,name)));}catch(e){if(e.code!=='ENOENT')throw e;hash.update('MISSING');}}
 return hash.digest('hex');
}
const folder=root=>path.join(root,'.forge','engineering');
async function readRun(root,id){if(!idPattern.test(id))throw Error('Invalid engineering run ID');return JSON.parse(await fs.readFile(path.join(folder(root),id+'.json'),'utf8'));}
export async function startRun(root,{request,author}){
 if(typeof request!=='string'||!request.trim()||typeof author!=='string'||!author.trim())throw Error('Request and author are required');
 const {stdout:head}=await exec('git',['rev-parse','HEAD'],{cwd:root});
 const run={schema:'asset-forge-engineering-v1',id:randomUUID(),request:request.slice(0,8000),author:author.trim(),baseCommit:head.trim(),created:new Date().toISOString(),revision:0,evidence:{},history:[]};
 await atomicJSON(path.join(folder(root),run.id+'.json'),run);return run;
}
export async function getRun(root,id){const run=await readRun(root,id),fingerprint=await sourceFingerprint(root);
 return {...run,fingerprint,nextStage:stages.find(s=>!run.evidence[s]||(dependent.has(s)&&run.evidence[s].fingerprint!==fingerprint))||null};}
export async function recordEvidence(root,id,{stage,actor,summary,artifacts=[],revision,jobId,notApplicable=false},runtime){
 if(!stages.includes(stage)||typeof actor!=='string'||!actor.trim()||typeof summary!=='string'||summary.trim().length<12)throw Error('Stage, actor and substantive evidence summary required');
 if(!Array.isArray(artifacts)||artifacts.length>20||artifacts.some(x=>typeof x!=='string'))throw Error('Invalid evidence artifacts');
 const lock=path.join(folder(root),id+'.lock');if(!idPattern.test(id))throw Error('Invalid engineering run ID');
 await fs.mkdir(lock).catch(e=>{if(e.code==='EEXIST')throw Error('Engineering run busy or interrupted; inspect owner before recovery');throw e;});
 try{
  const run=await getRun(root,id);if(revision!==run.revision)throw Error('Engineering revision conflict; reload');
  const index=stages.indexOf(stage);
  if(stages.slice(0,index).some(s=>!run.evidence[s]||(dependent.has(s)&&run.evidence[s].fingerprint!==run.fingerprint)))throw Error('Complete preceding stages against current source first');
  if(stage==='code-review'&&[run.author,run.evidence.implementation?.actor].includes(actor.trim()))throw Error('Independent code reviewer must differ from implementation author');
  if(stage==='visual-review'){
   if(jobId){
    if(!runtime||!idPattern.test(jobId))throw Error('Valid production job required');
    const j=JSON.parse(await fs.readFile(path.join(runtime.jobs,jobId,'job.json'),'utf8'));
    if(j.quality?.passed!==true||j.visualReview?.approved!==true||j.state!=='complete')throw Error('Existing technical and human visual approval are required');
   }else if(!notApplicable)throw Error('Reference an approved job or explicitly explain why this code-only change has no visual deliverable');
  }
  const receipts=[];let verified=false;
  for(const item of artifacts){
   const file=await fs.realpath(path.resolve(root,item)),rel=path.relative(await fs.realpath(root),file);
   if(rel.startsWith('..')||path.isAbsolute(rel)||/token|\.env|credential/i.test(rel))throw Error('Evidence must stay in project and exclude secrets');
   const bytes=await fs.readFile(file);if(bytes.length>10e6)throw Error('Evidence artifact too large');
   receipts.push({path:rel,sha256:digest(bytes)});
   if(stage==='tests'){try{const v=JSON.parse(bytes);if(v.schema==='asset-forge-verification-v1'&&v.passed===true&&v.fingerprint===run.fingerprint&&v.sourceUnchanged===true&&v.checks?.length>=2&&v.checks.every(x=>x.passed&&x.exitCode===0))verified=true;}catch{}}
  }
  if(['tests','code-review','security-review','technical-validation','performance-review'].includes(stage)&&!receipts.length)throw Error('This stage requires a saved evidence artifact');
  if(stage==='tests'&&!verified)throw Error('Current successful harness verification receipt required');
  const evidence={actor:actor.trim(),summary:summary.slice(0,8000),artifacts:receipts,fingerprint:run.fingerprint,jobId:jobId||null,notApplicable,time:new Date().toISOString()};
  run.evidence[stage]=evidence;run.history.push({stage,...evidence});run.history=run.history.slice(-150);
  for(const later of stages.slice(index+1))delete run.evidence[later];
  run.revision++;delete run.nextStage;delete run.fingerprint;
  await atomicJSON(path.join(folder(root),id+'.json'),run);return getRun(root,id);
 }finally{await fs.rmdir(lock);}
}
