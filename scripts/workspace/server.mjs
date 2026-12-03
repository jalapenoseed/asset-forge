import fs from 'node:fs/promises';
import path from 'node:path';
import {SceneStore,publicDoc,validateScene} from './scene-store.mjs';
import {AssetStore,safeRelative} from './assets.mjs';
export function workspaceMiddleware(runtime,options={}){
 const scenes=new SceneStore(runtime.dataRoot),assets=new AssetStore(runtime.dataRoot,options);
 async function verifyModels(scene){for(const id of new Set(scene.objects.filter(o=>o.assetId).map(o=>o.assetId)))await assets.get(id);}
 return async(req,res)=>{
  const send=(code,data)=>{res.statusCode=code;res.setHeader('Content-Type','application/json');res.setHeader('Cache-Control','no-store');res.end(JSON.stringify(data));};
  try{
   const u=new URL(req.url,'http://localhost'),parts=u.pathname.split('/').filter(Boolean).map(decodeURIComponent),method=req.method;
   if(method==='GET'&&parts[0]==='assets'&&parts[2]==='file'){
    const filename=parts.slice(3).join('/'),bytes=await assets.file(parts[1],filename),ext=path.extname(filename).toLowerCase();
    const types={'.glb':'model/gltf-binary','.gltf':'model/gltf+json','.bin':'application/octet-stream','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp'};
    res.setHeader('Content-Type',types[ext]||'application/octet-stream');res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Cache-Control','private, max-age=3600');res.end(bytes);return;
   }
   let body={};if(method==='POST'){const chunks=[];let total=0;for await(const c of req){total+=c.length;if(total>(parts[0]==='upload'?64*1024*1024:5*1024*1024))throw Error('Request too large');chunks.push(c);}const bytes=Buffer.concat(chunks);if(parts[0]==='upload')return send(200,{ok:true,asset:await assets.upload(bytes,decodeURIComponent(req.headers['x-file-name']||'Imported model'))});body=JSON.parse(bytes.toString()||'{}');}
   if(method==='GET'&&u.pathname==='/status')return send(200,{ok:true,assetServer:assets.base,capabilities:{scatterLayers:1},limits:{objects:500,importMB:64,scatterLayers:8,scatterInstancesPerLayer:16000},tools:'npm run mcp'});
   if(method==='GET'&&u.pathname==='/scenes')return send(200,{ok:true,scenes:await scenes.list()});
   if(method==='POST'&&u.pathname==='/scenes'){if(body.scene)await verifyModels(validateScene(body.scene));return send(200,{ok:true,document:publicDoc(await scenes.create(body.name,body.scene))});}
   if(parts[0]==='scenes'&&parts[1]){
    if(method==='GET'&&parts.length===2)return send(200,{ok:true,document:publicDoc(await scenes.read(parts[1]))});
    if(method==='POST'&&parts[2]==='commands'){
     if(body.command?.op==='add'&&['model','scatter'].includes(body.command.object?.kind)&&body.command.object?.assetId)await assets.get(body.command.object.assetId);
     if(body.command?.op==='replace')await verifyModels(validateScene(body.command.scene));
     return send(200,{ok:true,document:publicDoc(await scenes.change(parts[1],body.revision,body.command))});
    }
   }
   if(method==='GET'&&u.pathname==='/assets')return send(200,{ok:true,assets:await assets.list()});
   if(method==='POST'&&u.pathname==='/search')return send(200,{ok:true,...await assets.search(body)});
   if(method==='POST'&&u.pathname==='/asset-details')return send(200,{ok:true,asset:await assets.upstream('/v1/assets/'+encodeURIComponent(String(body.assetId).slice(0,300)))});
   if(method==='POST'&&u.pathname==='/acquire')return send(200,{ok:true,asset:await assets.acquire(body)});
   if(method==='POST'&&u.pathname==='/import-generated'){
    const url=String(body.url||'');if(!url.startsWith('/generated/')||!url.endsWith('.glb'))throw Error('Select a generated GLB export');
    const relative=safeRelative(decodeURIComponent(url.slice('/generated/'.length))),real=await fs.realpath(path.join(runtime.generated,relative)),root=await fs.realpath(runtime.generated);
    if(!real.startsWith(root+path.sep))throw Error('Invalid export path');if((await fs.stat(real)).size>64*1024*1024)throw Error('Use the reduced phone preview for models larger than 64 MB');
    const asset=await assets.upload(await fs.readFile(real),body.name||path.basename(real));return send(200,{ok:true,asset});
   }
   send(404,{ok:false,error:'Workspace route not found'});
  }catch(e){send(e.status||(e.code==='ENOENT'?404:400),{ok:false,error:e.message});}
 };
}
