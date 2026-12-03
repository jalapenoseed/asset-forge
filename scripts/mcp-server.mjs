#!/usr/bin/env node
// Stdio JSON-RPC adapter, MCP 2025-11-25. All work goes through the existing worker.
import readline from 'node:readline';
import {workspaceTools} from './workspace/mcp-tools.mjs';
import {loadRuntime} from './runtime.mjs';
const runtime=await loadRuntime();
const base=process.env.ASSET_FORGE_URL||'http://127.0.0.1:'+runtime.port;
const url=new URL(base);if(url.protocol!=='https:'&&!['127.0.0.1','localhost','[::1]'].includes(url.hostname))throw Error('Remote agent connections require HTTPS');
const id={type:'string',pattern:'^[a-f0-9-]{36}$'};
const defs=[
 ...workspaceTools,
 ['forge_harness_audit','Inspect engineering controls and gaps; never grants visual approval',{},[],'GET','/harness/audit'],
 ['forge_harness_catalog','List small on-demand workflow and review capabilities',{},[],'GET','/harness/catalog'],
 ['forge_harness_context','Load exactly one role or workflow; instructions only',{capability:{type:'string'}},['capability'],'POST','/harness/context'],
 ['forge_harness_learning','Inspect repeated successful recipe candidates; does not promote or approve',{},[],'GET','/harness/learning'],
 ['forge_health','Check the worker and queues',{},[], 'GET','/health'],
 ['forge_setup','Inspect dependency checks and current setup',{},[], 'GET','/setup'],
 ['forge_list_jobs','List recent jobs and their persisted state',{},[], 'GET','/jobs'],
 ['forge_create_job','Create a job. Local presets use no AI; other generative planning uses the host Codex CLI. Auto build defaults off.',{prompt:{type:'string',minLength:1},mode:{enum:['new','edit','photos','map','environment','local']},environmentOptions:{type:'object'},localOptions:{type:'object',properties:{kind:{enum:['material','foliage','building']},size:{type:'number'},count:{type:'integer'},seed:{type:'integer'},color:{type:'string'}},additionalProperties:false},asset:{type:'string'},autoBuild:{type:'boolean'},previousJob:id,mapOptions:{type:'object'},librarySelections:{type:'array',items:{type:'object'}},qualityTarget:{type:'object'}},['prompt'],'POST','/jobs'],
 ['forge_get_job','Inspect the plan, progress, quality and output URLs',{jobId:id},['jobId'],'GET','/jobs/:id'],
 ['forge_build_job','Approve a ready plan and queue its build',{jobId:id},['jobId'],'POST','/jobs/:id/build'],
 ['forge_cancel_job','Cancel this job and preserve saved files',{jobId:id},['jobId'],'POST','/jobs/:id/cancel'],
 ['forge_retry_job','Resume a failed or cancelled job from available saved stages',{jobId:id},['jobId'],'POST','/jobs/:id/retry'],
 ['forge_validate_job','Recheck an existing export without rebuilding its geometry',{jobId:id},['jobId'],'POST','/jobs/:id/validate'],
 ['forge_job_logs','Read bounded tails of process logs',{jobId:id},['jobId'],'GET','/jobs/:id/logs'],
 ['forge_job_events','Read persisted job stage history',{jobId:id},['jobId'],'GET','/jobs/:id/events'],
 ['forge_job_exports','Get export paths and quality state. Download through authenticated /files URLs.',{jobId:id},['jobId'],'GET','/jobs/:id/exports'],
 ['forge_library','List versioned materials, provenance and approval status',{},[],'GET','/library']
];
const tools=defs.map(([name,description,properties,required,method])=>({name,description,inputSchema:{type:'object',properties,required,additionalProperties:false},annotations:{readOnlyHint:method==='GET'||name.startsWith('forge_harness_'),destructiveHint:false,openWorldHint:method!=='GET'&&!name.startsWith('forge_harness_')}}));
let initialized=false,ready=false;
const send=x=>process.stdout.write(JSON.stringify(x)+'\n');
async function dispatch(msg){
 if(!msg||msg.jsonrpc!=='2.0'||typeof msg.method!=='string')throw Object.assign(Error('Invalid JSON-RPC request'),{code:-32600});
 if(msg.method==='initialize'){initialized=true;ready=false;return {protocolVersion:'2025-11-25',capabilities:{tools:{}},serverInfo:{name:'asset-forge',version:'0.4.0'},instructions:'Jobs are persistent. Inspect the plan before building. Technical checks do not establish visual quality. Visual approval is in the widget.'};}
 if(msg.method==='notifications/initialized'){if(initialized)ready=true;return;}
 if(msg.method==='ping')return {};
 if(msg.method.startsWith('notifications/'))return;
 if(!ready)throw Object.assign(Error('Initialize this MCP connection first'),{code:-32000});
 if(msg.method==='tools/list')return {tools};
 if(msg.method!=='tools/call')throw Object.assign(Error('Method not found'),{code:-32601});
 const def=defs.find(x=>x[0]===msg.params?.name);if(!def)throw Object.assign(Error('Unknown tool'),{code:-32602});
 const [, ,properties,required,method,route]=def,args=msg.params.arguments||{};
 if(!args||typeof args!=='object'||Array.isArray(args)||Object.keys(args).some(k=>!Object.hasOwn(properties,k))||required.some(k=>args[k]===undefined)||args.jobId&&!/^[a-f0-9-]{36}$/.test(args.jobId))throw Object.assign(Error('Invalid tool arguments'),{code:-32602});
 try{
  const {jobId,sceneId,...body}=args;const workspace=route.startsWith('/workspace/');const widgetBase=process.env.ASSET_FORGE_WORKSPACE_URL||'http://127.0.0.1:'+runtime.widgetPort;const target=workspace?widgetBase+'/api'+route.replace(':scene',encodeURIComponent(sceneId||'')):base+'/v1'+route.replace(':id',encodeURIComponent(jobId||''));const targetURL=new URL(target);if(targetURL.protocol!=='https:'&&!['127.0.0.1','localhost','[::1]'].includes(targetURL.hostname))throw Error('Remote workspace connections require HTTPS');const r=await fetch(target,{method,headers:{Authorization:'Bearer '+runtime.token,'Content-Type':'application/json'},body:method==='POST'?JSON.stringify(body):undefined,signal:AbortSignal.timeout(120000)});
  const data=await r.json();if(!r.ok||!data.ok)throw Error(data.error||'Worker request failed');
  if(route.endsWith('/exports'))data.downloads=Object.fromEntries(Object.entries({glb:data.modelUrl,blend:data.blendUrl,...data.artifacts}).filter(([,value])=>typeof value==='string'&&value.startsWith('/generated/')).map(([key,value])=>[key,base+'/files'+value]));
  return {content:[{type:'text',text:JSON.stringify(data)}],structuredContent:data};
 }catch(e){return {isError:true,content:[{type:'text',text:e.message}]};}
}
const input=readline.createInterface({input:process.stdin,crlfDelay:Infinity});
for await(const line of input){let msg;try{if(Buffer.byteLength(line)>5e6)throw Error('Message too large');msg=JSON.parse(line);const result=await dispatch(msg);if(msg.id!==undefined)send({jsonrpc:'2.0',id:msg.id,result});}catch(e){if(msg?.id!==undefined||!msg)send({jsonrpc:'2.0',id:msg?.id??null,error:{code:e.code||-32700,message:e.message}});}}
