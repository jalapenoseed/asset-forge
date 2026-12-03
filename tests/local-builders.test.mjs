import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import {spawn} from 'node:child_process';
import {detectBlender} from '../scripts/runtime.mjs';
import {validateLocalOptions} from '../scripts/local-options.mjs';
test('local options bound work and reject code/path parameters',()=>{
 for(const kind of ['material','foliage','building'])assert.equal(validateLocalOptions({kind}).kind,kind);
 for(const input of [{kind:'__proto__'},{kind:'foliage',count:100000},{kind:'building',size:Infinity},{kind:'material',color:'red'},{kind:'foliage',seed:1.5},{kind:'building',script:'evil.py'},{kind:'material',output:'../../file'},{kind:'foliage',size:'4'}])assert.throws(()=>validateLocalOptions(input));
});
test('all local presets export through isolated worker with no AI and retain review gate',{timeout:120000},async t=>{
 const blender=await detectBlender();if(!blender){t.skip('Blender unavailable');return;}
 const data=await fs.mkdtemp(path.join(os.tmpdir(),'forge-local-test-')),token='c'.repeat(64);
 const socket=net.createServer();await new Promise(r=>socket.listen(0,'127.0.0.1',r));const port=socket.address().port;await new Promise(r=>socket.close(r));
 const marker=path.join(data,'ai-called'),planner=path.join(data,'no-ai.mjs');
 await fs.writeFile(planner,'import fs from "node:fs";fs.writeFileSync('+JSON.stringify(marker)+',"unexpected");process.exit(1);');
 const env={...process.env,ASSET_FORGE_DATA_ROOT:data,ASSET_FORGE_JOBS:path.join(data,'jobs'),ASSET_FORGE_PUBLIC:path.join(data,'public/generated/jobs'),ASSET_FORGE_PORT:String(port),ASSET_FORGE_TOKEN:token,ASSET_FORGE_CODEX:planner,ASSET_FORGE_BLENDER:blender};
 let worker,output='';
 async function call(route,body){const r=await fetch('http://127.0.0.1:'+port+'/v1'+route,{method:body===undefined?'GET':'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});return {status:r.status,...await r.json()};}
 async function until(fn){for(let i=0;i<500;i++){try{const v=await fn();if(v)return v;}catch{}await new Promise(r=>setTimeout(r,100));}throw Error('Worker timeout '+output);}
 async function start(){worker=spawn(process.execPath,['scripts/worker.mjs'],{cwd:process.cwd(),env,stdio:['ignore','pipe','pipe']});worker.stdout.on('data',b=>output+=b);worker.stderr.on('data',b=>output+=b);await until(async()=>(await call('/health')).ok);}
 async function stop(){if(worker&&worker.exitCode===null){const done=new Promise(r=>worker.once('exit',r));worker.kill();await done;}}
 t.after(async()=>{await stop();await fs.rm(data,{recursive:true,force:true});});
 await start();assert.equal((await call('/health')).capabilities.localBuilders,1);
 assert.equal((await call('/jobs',{mode:'local',prompt:'bad',localOptions:{kind:'foliage',count:999}})).status,400);
 const ids=[];
 for(const kind of ['material','foliage','building']){
  const reply=await call('/jobs',{mode:'local',prompt:'Local '+kind,localOptions:{kind},autoBuild:kind!=='building'});
  assert.equal(reply.status,202,JSON.stringify(reply));const id=reply.job.id;ids.push(id);
  if(kind==='building'){
   await until(async()=>(await call('/jobs/'+id)).job?.state==='plan_ready');
   assert.equal((await call('/jobs/'+id+'/cancel',{})).job.state,'cancelled');
   await stop();await start();assert.equal((await call('/jobs/'+id)).job.state,'cancelled');
   assert.equal((await call('/jobs/'+id+'/retry',{})).status,202);
  }
  const result=await until(async()=>{const j=(await call('/jobs/'+id)).job;return ['review_required','error'].includes(j?.state)&&j;});
  assert.equal(result.state,'review_required',JSON.stringify(result));
  assert.equal(result.quality.passed,true,JSON.stringify(result.quality));
  assert.notEqual(result.visualReview?.approved,true);
  const dir=path.join(data,'public/generated/jobs',id);
  const glb=await fs.readFile(path.join(dir,result.exportFiles.glb));assert.equal(glb.toString('ascii',0,4),'glTF');
  if(kind==='building'){
   // Closed roof must have outward winding for normal lighting and backface culling.
   const jsonSize=glb.readUInt32LE(12),doc=JSON.parse(glb.toString('utf8',20,20+jsonSize));
   const bin=glb.subarray(20+jsonSize+8),node=doc.nodes.find(n=>n.name==='Gable roof');
   assert.ok(node,'Gable roof exported');let volume=0;
   const read=(id,index,component=0)=>{const a=doc.accessors[id],v=doc.bufferViews[a.bufferView],size={5126:4,5125:4,5123:2,5121:1}[a.componentType],n=a.type==='VEC3'?3:1,offset=(v.byteOffset||0)+(a.byteOffset||0)+index*(v.byteStride||size*n)+component*size;return a.componentType===5126?bin.readFloatLE(offset):bin.readUIntLE(offset,size);};
   for(const p of doc.meshes[node.mesh].primitives)for(let i=0;i<doc.accessors[p.indices].count;i+=3){
    const points=[0,1,2].map(k=>[0,1,2].map(c=>read(p.attributes.POSITION,read(p.indices,i+k),c))),[a,b,c]=points;
    volume+=(a[0]*(b[1]*c[2]-b[2]*c[1])+a[1]*(b[2]*c[0]-b[0]*c[2])+a[2]*(b[0]*c[1]-b[1]*c[0]))/6;
   }
   assert.ok(volume>0,'Roof winding points outward');
  }
  const recipe=JSON.parse(await fs.readFile(path.join(dir,'local-recipe.json'),'utf8'));
  assert.equal(recipe.aiUsed,false);assert.equal(recipe.options.kind,kind);
  const files=await fs.readdir(path.join(data,'jobs',id));assert.ok(!files.some(f=>f.startsWith('codex-')||f==='build.py'));
 }
 await assert.rejects(fs.access(marker));
 await stop();await start();
 for(const id of ids)assert.equal((await call('/jobs/'+id)).job.state,'review_required');
});
