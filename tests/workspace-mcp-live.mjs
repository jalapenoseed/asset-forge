// Optional end-to-end verification against a running widget. Creates a named starter scene.
import {spawn} from 'node:child_process';
import readline from 'node:readline';
import assert from 'node:assert/strict';
const child=spawn(process.execPath,['scripts/mcp-server.mjs'],{stdio:['pipe','pipe','inherit']}),pending=new Map();let next=0;
const lines=readline.createInterface({input:child.stdout});lines.on('line',line=>{const response=JSON.parse(line),p=pending.get(response.id);if(p){pending.delete(response.id);response.error?p.reject(Error(response.error.message)):p.resolve(response.result);}});
function rpc(method,params){return new Promise((resolve,reject)=>{const id=++next;pending.set(id,{resolve,reject});child.stdin.write(JSON.stringify({jsonrpc:'2.0',id,method,params})+'\n');});}
async function call(name,args={}){const result=await rpc('tools/call',{name,arguments:args});if(result.isError)throw Error(result.content?.[0]?.text);return result.structuredContent;}
const timer=setTimeout(()=>{child.kill();throw Error('MCP verification timed out');},120000);
try{
 const init=await rpc('initialize',{protocolVersion:'2025-11-25',capabilities:{},clientInfo:{name:'workspace-verification',version:'1'}});assert.equal(init.serverInfo.name,'asset-forge');child.stdin.write(JSON.stringify({jsonrpc:'2.0',method:'notifications/initialized'})+'\n');const {tools}=await rpc('tools/list');assert.ok(tools.some(t=>t.name==='forge_workspace_edit'));
 const {results}=await call('forge_asset_search',{query:'wooden crate',providers:'polyhaven',type:'model'});assert.ok(results.some(a=>a.id==='polyhaven:wooden_crate_01'));
 const {asset}=await call('forge_asset_import',{assetId:'polyhaven:wooden_crate_01',licenseReviewed:true});assert.equal(asset.license.name,'CC0');
 let {document:doc}=await call('forge_workspace_create',{name:'Workspace starter'});
 const edit=async command=>{({document:doc}=await call('forge_workspace_edit',{sceneId:doc.id,revision:doc.revision,command}));};
 await edit({op:'environment',changes:{lighting:'sunset',groundSize:40,groundColor:'#626d49'}});
 await edit({op:'add',object:{kind:'model',assetId:asset.id,name:'Wooden crate · Poly Haven',position:[0,0,0],scale:[2,2,2]}});
 for(const [i,p] of [[0,[-5,0,-4]],[1,[-2,0,-7]],[2,[4,0,-6]]])await edit({op:'add',object:{kind:'tree',name:'Starter pine '+(i+1),position:p,color:'#53754a',scale:[1,1+i*.2,1]}});
 const read=await call('forge_workspace_get',{sceneId:doc.id});assert.equal(read.document.scene.objects.length,4);console.log(JSON.stringify({ok:true,toolCount:tools.length,sceneId:doc.id,revision:doc.revision,source:asset.source,assetBytes:asset.bytes}));
}finally{clearTimeout(timer);child.stdin.end();child.kill();}
