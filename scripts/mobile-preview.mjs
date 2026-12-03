import fs from 'node:fs/promises';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {atomicJSON,readJSON} from './library.mjs';
import {terminateTree} from './runtime.mjs';
export function mobilePreviews(runtime,scheduler){
 const tasks=new Map(),children=new Set();
 async function request(job,{retry=false}={}){
  if(!job.modelUrl||!['complete','review_required','error'].includes(job.state))throw Error('Finish this export before preparing a phone preview');
  const folder=path.join(runtime.publicJobs,job.id),source=path.join(folder,path.basename(job.modelUrl));
  const stat=await fs.stat(source),fingerprint='v2:'+stat.size+':'+stat.mtimeMs;
  const meta=path.join(folder,'mobile-preview.json'),target=path.join(folder,'mobile-preview.glb');
  const cached=tasks.get(job.id)||await readJSON(meta,null);
  if(cached?.fingerprint===fingerprint){
   if(['queued','preparing'].includes(cached.state)&&scheduler.has('mobile:'+job.id))return cached;
   if(cached.state==='ready'&&await fs.stat(target).then(s=>s.size===cached.bytes,()=>false))return cached;
   if(cached.state==='error'&&!retry)return cached;
  }
  const task={state:'queued',fingerprint,sourceBytes:stat.size,message:'Preparing a smaller phone preview. Original downloads retain full detail.'};tasks.set(job.id,task);
  scheduler.enqueue('build','mobile:'+job.id,async()=>{
   const temp=path.join(folder,'mobile-preview.tmp.glb');
   try{
    task.state='preparing';await atomicJSON(meta,task);
    let output='';await new Promise((resolve,reject)=>{
     const child=spawn(process.execPath,['--max-old-space-size=4096',path.join(runtime.root,'scripts/mobile-optimize.mjs'),source,temp],{windowsHide:true});children.add(child);
     const timer=setTimeout(()=>{terminateTree(child);reject(Error('Phone preview took too long. Retry or download the original.'));},300000);
     child.stdout.on('data',b=>{output=(output+b).slice(-16000);});child.stderr.on('data',b=>{output=(output+b).slice(-16000);});
     child.on('error',e=>{clearTimeout(timer);children.delete(child);reject(e);});child.on('exit',code=>{clearTimeout(timer);children.delete(child);code===0?resolve():reject(Error('Could not prepare phone preview: '+output.slice(-500)));});
    });
    const latest=await fs.stat(source);if('v2:'+latest.size+':'+latest.mtimeMs!==fingerprint)throw Error('Export changed while preparing preview. Retry.');
    const report=output.trim().split('\n').reverse().map(s=>{try{return JSON.parse(s)}catch{return null}}).find(x=>x?.bytes);
    if(!report||report.bytes>30*1024*1024||report.triangles>600000)throw Error('This model exceeds the phone preview budget. Download the original for desktop viewing.');
    await fs.rename(temp,target);Object.assign(task,report,{state:'ready',url:'/generated/jobs/'+job.id+'/mobile-preview.glb',message:'Phone preview · reduced detail; original downloads unchanged'});
   }catch(e){task.state='error';task.message=e.message;await fs.rm(temp,{force:true}).catch(()=>{});}
   await atomicJSON(meta,task);
  });return task;
 }
 return {request,stop(){for(const child of children)terminateTree(child);}};
}
