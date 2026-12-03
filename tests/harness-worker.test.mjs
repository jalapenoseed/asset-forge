import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {detectBlender} from '../scripts/runtime.mjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const pause=ms=>new Promise(r=>setTimeout(r,ms));
test('worker gates real generated builds and retries while retaining human visual approval',{timeout:120000},async t=>{
 const blender=await detectBlender();if(!blender){t.skip('Blender unavailable');return;}
 const data=await fs.mkdtemp(path.join(os.tmpdir(),'forge-harness-worker-'));
 const socket=net.createServer();await new Promise(r=>socket.listen(0,'127.0.0.1',r));const port=socket.address().port;await new Promise(r=>socket.close(r));
 const token='b'.repeat(64),planner=path.join(data,'planner.mjs');let worker,output='';
 const plan={task_name:'Gate Cube',title:'Gate Cube',summary:'Cube',style:'plain',assumptions:[],questions:[],references:[],region:'',material_requirements:[],palette:[],components:['cube'],build_steps:['Create cube','Export'],deliverables:['GLB'],limitations:[],ready_for_build:true};
 await fs.writeFile(planner,`import fs from 'node:fs/promises';let input='';for await(const b of process.stdin)input+=b;const out=process.argv[process.argv.indexOf('-o')+1];let result=${JSON.stringify(plan)};if(out.endsWith('build.json')){const c=JSON.parse(input.slice(input.lastIndexOf('\\n{')+1));const python=c.request.includes('blocked')?'import bpy\\nimport os\\nos.system("never execute")': 'import bpy\\nbpy.ops.wm.read_factory_settings(use_empty=True)\\nbpy.ops.mesh.primitive_cube_add(size=1)\\nbpy.ops.wm.save_as_mainfile(filepath='+JSON.stringify(c.OUTPUT_BLEND)+')\\nbpy.ops.export_scene.gltf(filepath='+JSON.stringify(c.OUTPUT_GLB)+',export_format="GLB")\\n';result={python,notes:[]};}await fs.writeFile(out,JSON.stringify(result));`);
 const library=path.join(data,'public/generated/Asset Forge Library');await fs.mkdir(library,{recursive:true});await fs.writeFile(path.join(library,'settings.json'),JSON.stringify({allowAcquisition:false,quality:'standard'}));
 const env={...process.env,ASSET_FORGE_DATA_ROOT:data,ASSET_FORGE_JOBS:path.join(data,'jobs'),ASSET_FORGE_PUBLIC:path.join(data,'public/generated/jobs'),ASSET_FORGE_PORT:String(port),ASSET_FORGE_TOKEN:token,ASSET_FORGE_CODEX:planner,ASSET_FORGE_BLENDER:blender};
 async function call(route,body){const r=await fetch('http://127.0.0.1:'+port+'/v1'+route,{method:body===undefined?'GET':'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});return {status:r.status,...await r.json()};}
 async function until(fn){for(let i=0;i<400;i++){try{const v=await fn();if(v)return v;}catch{}await pause(100);}throw Error('Worker timeout: '+output);}
 async function start(){await fs.mkdir(path.join(data,'.forge'),{recursive:true});await fs.writeFile(path.join(data,'.forge/local-first-policy.json'),JSON.stringify({cloudEnabled:true,maxConcurrentCloudJobs:1}));worker=spawn(process.execPath,['scripts/worker.mjs'],{cwd:root,env,stdio:['ignore','pipe','pipe']});worker.stdout.on('data',b=>output+=b);worker.stderr.on('data',b=>output+=b);await until(async()=>(await call('/health')).ok);}
 async function stop(){if(worker&&worker.exitCode===null){const done=new Promise(r=>worker.once('exit',r));worker.kill('SIGTERM');await done;}}
 t.after(async()=>{await stop();await fs.rm(data,{recursive:true,force:true});});await start();
 const good=(await call('/jobs',{prompt:'safe cube',autoBuild:true})).job.id;
 const result=await until(async()=>{const j=(await call('/jobs/'+good)).job;return ['error','review_required'].includes(j?.state)&&j;});
 assert.equal(result.state,'review_required',JSON.stringify(result));assert.equal(result.quality.passed,true);assert.equal(result.security.status,'passed');assert.notEqual(result.visualReview?.approved,true);
 const bad=(await call('/jobs',{prompt:'blocked cube',autoBuild:true})).job.id;
 const failed=await until(async()=>{const j=(await call('/jobs/'+bad)).job;return j?.state==='error'&&j;});
 assert.equal(failed.security.status,'blocked');assert.equal(failed.security.allowed,false);assert.ok(failed.security.findings.some(x=>x.rule==='execution'));
 assert.equal((await call('/jobs/'+bad+'/review',{approved:true})).status,400);
 const saved=await fs.readFile(path.join(data,'jobs',bad,'build.py'),'utf8');
 await stop();await start();assert.equal((await call('/jobs/'+good)).job.state,'review_required');
 await pause(1100);assert.equal((await call('/jobs/'+bad+'/retry',{})).status,202);
 const retried=await until(async()=>{const j=(await call('/jobs/'+bad)).job;return ['error','paused'].includes(j?.state)&&j.security?.attemptId!==failed.security.attemptId&&j;});
 assert.equal(retried.security.allowed,false);assert.equal(await fs.readFile(path.join(data,'jobs',bad,'build.py'),'utf8'),saved);
 assert.equal((await call('/harness/catalog')).catalog.workflows.length,9);
 assert.equal((await call('/harness/context',{capability:'../../.forge/token'})).status,400);
 const audit=(await call('/harness/audit')).report;assert.equal(audit.categories.length,10);assert.equal(audit.categories.find(x=>x.name==='security').status,'partial');
 assert.equal((await fetch('http://127.0.0.1:'+port+'/v1/harness/catalog')).status,401);
 const rpc=spawn(process.execPath,['scripts/mcp-server.mjs'],{cwd:root,env,stdio:['pipe','pipe','pipe']});let stdout='';rpc.stdout.on('data',b=>stdout+=b);
 const messages=[{jsonrpc:'2.0',id:1,method:'initialize',params:{}},{jsonrpc:'2.0',method:'notifications/initialized'},
  {jsonrpc:'2.0',id:2,method:'tools/list'},
  ...['forge_harness_catalog','forge_harness_context','forge_harness_learning','forge_harness_audit'].map((name,i)=>({jsonrpc:'2.0',id:i+3,method:'tools/call',params:{name,arguments:name==='forge_harness_context'?{capability:'forge-debug-blender'}:{}}}))];
 rpc.stdin.end(messages.map(x=>JSON.stringify(x)).join('\n')+'\n');await new Promise(r=>rpc.once('exit',r));
 const replies=stdout.trim().split('\n').map(JSON.parse);assert.equal(replies.length,6);const tools=replies[1].result.tools;
 for(const name of ['forge_create_job','forge_get_job','forge_build_job','forge_cancel_job','forge_retry_job','forge_validate_job','forge_job_logs','forge_job_events','forge_job_exports','forge_library','forge_workspace_edit'])assert.ok(tools.some(x=>x.name===name),name);
 assert.ok(tools.find(x=>x.name==='forge_create_job').inputSchema.properties.mode.enum.includes('environment'));
 assert.ok(tools.find(x=>x.name==='forge_create_job').inputSchema.properties.mode.enum.includes('local'));
 assert.deepEqual(tools.find(x=>x.name==='forge_create_job').inputSchema.properties.localOptions.properties.kind.enum,['material','foliage','building']);
 assert.equal(tools.find(x=>x.name==='forge_harness_context').annotations.readOnlyHint,true);
 for(const reply of replies.slice(2))assert.equal(reply.result.structuredContent.ok,true,JSON.stringify(reply));
});
