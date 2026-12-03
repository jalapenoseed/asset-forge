import {loadRuntime,authorized} from './runtime.mjs';
import http from 'node:http';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createPackManager,PRESETS} from './resource-packs.mjs';
import {listResources,getResource,reviewResource} from './library.mjs';
const runtime=await loadRuntime();process.env.ASSET_FORGE_DATA_ROOT=runtime.dataRoot;
const root=runtime.root;
const manager=createPackManager(root,{blender:runtime.blender});
const server=http.createServer(async(req,res)=>{
 res.setHeader('Content-Type','application/json');res.setHeader('Cache-Control','no-store');
 try{
 if(!authorized(req,runtime.token)){res.statusCode=401;return res.end(JSON.stringify({ok:false,error:'Authorization required'}));}
 if(req.headers.origin)throw Error('Use the same-origin Asset Forge proxy');
 const url=new URL(req.url,'http://localhost'),parts=url.pathname.split('/').filter(Boolean);let data={};
 if(req.method==='POST'){let body='';for await(const c of req){body+=c;if(body.length>16384)throw Error('Request too large');}data=JSON.parse(body||'{}');}
 let result;
 if(req.method==='GET'&&url.pathname==='/resource-packs')result={packs:manager.list(),presets:PRESETS};
 else if(req.method==='POST'&&url.pathname==='/resource-packs')result={pack:await manager.create(data)};
 else if(req.method==='POST'&&parts[0]==='resource-packs'&&parts.length===2)result={pack:await manager.control(parts[1],data.action)};
 else if(req.method==='GET'&&url.pathname==='/resource-packs/models')result={resources:(await listResources(root)).filter(m=>m.kind!=='Materials')};
 else if(parts[0]==='resource-packs'&&parts[1]==='models'&&parts.length===3)result={resource:req.method==='GET'?await getResource(root,parts[2]):await reviewResource(root,parts[2],Number(data.version),data.action)};
 else {res.statusCode=404;result={error:'Unknown resource pack route'};}
 res.end(JSON.stringify({ok:res.statusCode===200,...result}));
 }catch(e){res.statusCode=400;res.end(JSON.stringify({ok:false,error:e.message}));}
});
server.listen(Number(process.env.ASSET_FORGE_PACK_PORT||5293),'127.0.0.1',()=>{console.log('Asset Forge resource packs ready on 5293');manager.init().catch(e=>console.error('Pack recovery failed',e));});
