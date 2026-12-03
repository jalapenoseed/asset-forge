import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {detectBlender} from '../scripts/runtime.mjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),pause=ms=>new Promise(r=>setTimeout(r,ms));
test('local batch uses real Blender/QA, zero model launches, persistent cancellation and explicit cloud resume',{timeout:120000},async t=>{
 const blender=await detectBlender();if(!blender){t.skip('Blender unavailable');return;}
 const data=await fs.mkdtemp(path.join(os.tmpdir(),'forge-local-first-'));
 const socket=net.createServer();await new Promise(r=>socket.listen(0,'127.0.0.1',r));const port=socket.address().port;await new Promise(r=>socket.close(r));
 const token='c'.repeat(64),marker=path.join(data,'cloud-called'),fake=path.join(data,'fake-cloud.mjs');
 await fs.writeFile(fake,"import fs from 'node:fs';import {spawn} from 'node:child_process';const child=spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{stdio:'ignore'});fs.writeFileSync("+JSON.stringify(marker)+",String(child.pid));setInterval(()=>{},1000);");
 const env={...process.env,ASSET_FORGE_DATA_ROOT:data,ASSET_FORGE_JOBS:path.join(data,'jobs'),ASSET_FORGE_PUBLIC:path.join(data,'public/generated/jobs'),ASSET_FORGE_PORT:String(port),ASSET_FORGE_TOKEN:token,ASSET_FORGE_CODEX:fake,ASSET_FORGE_BLENDER:blender};
 let worker,output='';
 async function call(route,body){const r=await fetch('http://127.0.0.1:'+port+'/v1'+route,{method:body===undefined?'GET':'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});return {status:r.status,...await r.json()};}
 async function until(fn){for(let i=0;i<800;i++){const v=await fn().catch(()=>false);if(v)return v;await pause(75);}throw Error('Timed out '+output.slice(-2000));}
 async function start(){worker=spawn(process.execPath,['scripts/worker.mjs'],{cwd:root,env,stdio:['ignore','pipe','pipe']});worker.stdout.on('data',b=>output+=b);worker.stderr.on('data',b=>output+=b);await until(async()=>(await call('/health')).ok);}
 async function stop(){if(worker&&worker.exitCode===null){const done=new Promise(r=>worker.once('exit',r));worker.kill('SIGTERM');await done;}}
 t.after(async()=>{await stop();await fs.rm(data,{recursive:true,force:true});});
 await start();
 const blocked=(await call('/jobs',{mode:'new',prompt:'must not invoke cloud'})).job;
 await until(async()=>(await call('/jobs/'+blocked.id)).job.state==='paused');
 assert.equal(await fs.access(marker).then(()=>true,()=>false),false);
 assert.equal((await call('/jobs/'+blocked.id+'/resume',{})).status,400);
 const batch=await call('/local-batches',{count:2,localOptions:{kind:'foliage',count:3,seed:1900}});
 assert.equal(batch.status,202);
 for(const child of batch.jobs){
  const j=await until(async()=>{const j=(await call('/jobs/'+child.id)).job;return ['review_required','error','paused'].includes(j.state)&&j;});
  assert.equal(j.state,'review_required',j.message);assert.equal(j.quality.passed,true,JSON.stringify(j.quality));assert.equal(j.usage.cloudCalls,0);assert.ok(j.usage.processes>=2);
  assert.equal((await call('/jobs/'+j.id+'/save-resource',{rightsConfirmed:true})).status,400);
  const glb=await fetch('http://127.0.0.1:'+port+'/files'+j.modelUrl,{headers:{Authorization:'Bearer '+token}});assert.equal(glb.status,200);assert.equal(Buffer.from(await glb.arrayBuffer()).toString('ascii',0,4),'glTF');
 }
 const ops=await call('/operations');assert.equal(ops.measured.cloudCalls,0);assert.equal(ops.accountUsageAvailable,false);
 // Exercise approval/export gate using disposable fixture assets only.
 const good=batch.jobs[0].id;assert.equal((await call('/jobs/'+good+'/review',{approved:true,note:'Test fixture approval only'})).status,200);
 assert.equal((await call('/jobs/'+good+'/save-resource',{rightsConfirmed:true})).status,200);
 const cancelBatch=await call('/local-batches',{count:4,localOptions:{kind:'foliage',seed:3000}});
 assert.equal((await call('/local-batches/'+cancelBatch.batchId+'/cancel',{})).status,202);
 await until(async()=>{const js=await Promise.all(cancelBatch.jobs.map(j=>call('/jobs/'+j.id)));return js.every(x=>x.job.state==='cancelled');});
 await stop();await start();
 for(const j of cancelBatch.jobs)assert.equal((await call('/jobs/'+j.id)).job.state,'cancelled');
 assert.equal((await call('/operations')).policy.cloudEnabled,false);
 const ready=(await call('/jobs',{mode:'local',prompt:'Pause fixture',localOptions:{kind:'material'},autoBuild:false})).job.id;
 await until(async()=>(await call('/jobs/'+ready)).job.state==='plan_ready');
 assert.equal((await call('/jobs/'+ready+'/pause',{})).job.state,'paused');
 await stop();await start();assert.equal((await call('/jobs/'+ready)).job.state,'paused');
 assert.equal((await call('/jobs/'+ready+'/resume',{})).status,202);
 await until(async()=>(await call('/jobs/'+ready)).job.state==='review_required');
 assert.equal((await call('/jobs/'+ready)).job.usage.cloudCalls,0);

 // Fake model remains a local test process: verify active tree cancellation and no restart.
 await call('/operations/policy',{cloudEnabled:true});
 const active=(await call('/jobs',{mode:'new',prompt:'cancellation fixture'})).job.id;
 await until(async()=>await fs.access(marker).then(()=>true,()=>false));
 const running=(await call('/jobs/'+active)).job;
 assert.ok(running.workerProcess.pid);
 await call('/jobs/'+active+'/cancel',{});
 await until(async()=>(await call('/jobs/'+active)).job.state==='cancelled');
 assert.throws(()=>process.kill(running.workerProcess.pid,0));
 const descendant=Number(await fs.readFile(marker,'utf8'));assert.throws(()=>process.kill(descendant,0));
 await stop();await start();assert.equal((await call('/jobs/'+active)).job.state,'cancelled');
 assert.equal((await call('/operations')).measured.cloudCalls,1);
});
