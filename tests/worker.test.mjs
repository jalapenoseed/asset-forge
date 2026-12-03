import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),pause=ms=>new Promise(r=>setTimeout(r,ms));
async function freePort(){const s=net.createServer();await new Promise(r=>s.listen(0,'127.0.0.1',r));const p=s.address().port;await new Promise(r=>s.close(r));return p;}
test('real HTTP worker persists plans, authenticates, cancels, retries, and survives restart',async t=>{
 const data=await fs.mkdtemp(path.join(os.tmpdir(),'forge-worker-')),port=await freePort(),token='a'.repeat(64),fake=path.join(data,'planner.mjs');let worker,output='';
 const plan={task_name:'Test Cube',title:'Test',summary:'Cube',style:'simple',assumptions:[],questions:[],references:[],region:'',material_requirements:[],palette:[],components:['cube'],build_steps:['cube'],deliverables:['GLB'],limitations:[],ready_for_build:true};
 await fs.writeFile(fake,`import fs from 'node:fs/promises';for await(const x of process.stdin){};await new Promise(r=>setTimeout(r,350));await fs.writeFile(process.argv[process.argv.indexOf('-o')+1],${JSON.stringify(JSON.stringify(plan))});`);
 const library=path.join(data,'public/generated/Asset Forge Library');await fs.mkdir(library,{recursive:true});await fs.writeFile(path.join(library,'settings.json'),JSON.stringify({allowAcquisition:false,quality:'standard'}));
 const env={...process.env,ASSET_FORGE_DATA_ROOT:data,ASSET_FORGE_PORT:String(port),ASSET_FORGE_TOKEN:token,ASSET_FORGE_CODEX:fake};
 async function call(route,body,auth=true){const response=await fetch('http://127.0.0.1:'+port+'/v1'+route,{headers:{...(auth?{Authorization:'Bearer '+token}:{}),'Content-Type':'application/json'},method:body===undefined?'GET':'POST',body:body===undefined?undefined:JSON.stringify(body)});return {status:response.status,...await response.json()};}
 async function until(fn){for(let i=0;i<100;i++){try{const x=await fn();if(x)return x;}catch{}await pause(50);}throw Error('Wait timed out: '+output);}
 async function start(){await fs.mkdir(path.join(data,'.forge'),{recursive:true});await fs.writeFile(path.join(data,'.forge/local-first-policy.json'),JSON.stringify({cloudEnabled:true,maxConcurrentCloudJobs:1}));worker=spawn(process.execPath,['scripts/worker.mjs'],{cwd:root,env,stdio:['ignore','pipe','pipe']});worker.stdout.on('data',b=>output+=b);worker.stderr.on('data',b=>output+=b);await until(async()=>{const h=await call('/health');return h.ok;});}
 async function stop(){if(worker&&worker.exitCode===null){const done=new Promise(r=>worker.once('exit',r));worker.kill('SIGTERM');await done;}}
 t.after(async()=>{await stop();await fs.rm(data,{recursive:true,force:true});});
 await start();assert.equal((await call('/jobs',undefined,false)).status,401);
 const created=await call('/jobs',{prompt:'plain cube',autoBuild:false});assert.equal(created.status,202);const id=created.job.id;
 assert.equal((await call('/jobs/'+id+'/cancel',{})).status,202);
 await until(async()=>((await call('/jobs/'+id)).job?.state==='cancelled'));
 assert.equal((await call('/jobs/'+id+'/retry',{})).status,202);
 const planned=await until(async()=>{const j=(await call('/jobs/'+id)).job;return j?.state==='plan_ready'&&j;});assert.equal(planned.plan.task_name,'Test Cube');
 const onDisk=JSON.parse(await fs.readFile(path.join(data,'jobs',id,'job.json')));assert.equal(onDisk.state,'plan_ready');
 const duplicate=spawn(process.execPath,['scripts/worker.mjs'],{cwd:root,env,stdio:'ignore'});const exit=await new Promise(r=>duplicate.once('exit',r));assert.notEqual(exit,0);
 await stop();await start();assert.equal((await call('/jobs/'+id)).job.state,'plan_ready');assert.equal((await call('/jobs/'+id+'/events')).events.some(e=>e.state==='plan_ready'),true);
 assert.equal((await call('/jobs/'+id+'/review',{approved:true})).status,400);
 const logs=await call('/jobs/'+id+'/logs');assert.equal(logs.ok,true);
 // Cloud-capable work requires explicit resume after restart.
 await stop();const second='11111111-1111-4111-8111-111111111111';await fs.mkdir(path.join(data,'jobs',second));await fs.writeFile(path.join(data,'jobs',second,'job.json'),JSON.stringify({id:second,created:new Date().toISOString(),state:'queued',prompt:'cube',mode:'new',autoBuild:false,materialOptions:{allowAcquisition:false}}));
 await start();assert.equal((await call('/jobs/'+second)).job.state,'paused');assert.equal((await call('/jobs/'+second+'/resume',{})).status,202);await until(async()=>((await call('/jobs/'+second)).job?.state==='plan_ready'));
 // Stdio MCP handshake and a real authenticated tool call.
 const mcp=spawn(process.execPath,['scripts/mcp-server.mjs'],{cwd:root,env,stdio:['pipe','pipe','pipe']});let rpc='';mcp.stdout.on('data',b=>rpc+=b);mcp.stdin.end([{jsonrpc:'2.0',id:1,method:'initialize',params:{protocolVersion:'2025-11-25',capabilities:{},clientInfo:{name:'test',version:'1'}}},{jsonrpc:'2.0',method:'notifications/initialized'},{jsonrpc:'2.0',id:2,method:'tools/list'},{jsonrpc:'2.0',id:3,method:'tools/call',params:{name:'forge_get_job',arguments:{jobId:id}}}].map(x=>JSON.stringify(x)).join('\n')+'\n');await new Promise(r=>mcp.once('exit',r));const replies=rpc.trim().split('\n').map(JSON.parse);assert.equal(replies.length,3);assert.equal(replies[1].result.tools.some(x=>x.name==='forge_cancel_job'),true);assert.equal(replies[2].result.structuredContent.job.id,id);
});
