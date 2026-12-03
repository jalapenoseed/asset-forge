import {workspaceMiddleware} from './scripts/workspace/server.mjs';
import { defineConfig } from 'vite'
import fs from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import {loadRuntime,isLoopback,validToken} from './scripts/runtime.mjs'
const runtime=await loadRuntime()
import {spawn} from 'node:child_process'

process.env.ASSET_FORGE_DATA_ROOT=runtime.dataRoot
const PACK_PORT=Number(process.env.ASSET_FORGE_PACK_PORT||5293)
const ROOT=runtime.dataRoot
const QUEUE=path.join(ROOT,'public/generated/commands.jsonl')
const STATUS=path.join(ROOT,'public/generated/status.json')
const IMPORTS=path.join(ROOT,'imports')
const GENERATED=path.join(ROOT,'public/generated')
const HOME=os.homedir()
const PAIR_CODE=String(parseInt(runtime.token.slice(0,12),16)%1000000).padStart(6,'0')

const safe=s=>{let value=String(s||'');try{value=decodeURIComponent(value)}catch{};return value.replace(/[^a-zA-Z0-9._-]/g,'_').slice(0,180)}
const MODEL_EXTS=new Set(['.glb','.gltf','.fbx','.obj','.blend'])

async function walk(dir,out,limit=250,depth=0){
  if(out.length>=limit||depth>4)return
  let ents=[];try{ents=await fs.readdir(dir,{withFileTypes:true})}catch{return}
  for(const e of ents){
    if(out.length>=limit)return
    if(e.name==='node_modules'||e.name.startsWith('.'))continue
    const full=path.join(dir,e.name)
    if(e.isDirectory()) await walk(full,out,limit,depth+1)
    else if(MODEL_EXTS.has(path.extname(e.name).toLowerCase())) out.push(full)
  }
}

function plugin(){ return {
  name:'asset-forge-widget',
  configureServer(server){
    server.middlewares.use(async(req,res,next)=>{
      try{
        if(req.headers.origin&&new URL(req.headers.origin).host!==req.headers.host){res.statusCode=403;return res.end('Use Asset Forge on this server.');}
        const local=isLoopback(req.socket.remoteAddress),cookie=String(req.headers.cookie||'').split(';').map(x=>x.trim()).find(x=>x.startsWith('forge_session='))?.slice(14);
        if(req.url==='/api/pairing'&&local){res.setHeader('Content-Type','application/json');res.setHeader('Cache-Control','no-store');return res.end(JSON.stringify({ok:true,code:PAIR_CODE}));}
        if(req.url==='/api/pair'&&req.method==='POST'){
          let body='';for await(const chunk of req){body+=chunk;if(body.length>1000)throw Error('Pairing request too large');}
          const submitted=new URLSearchParams(body).get('token')||'';
          if(submitted!==PAIR_CODE&&!validToken(submitted,runtime.token)){res.statusCode=401;return res.end('Incorrect pairing code');}
          res.setHeader('Set-Cookie','forge_session='+runtime.token+'; HttpOnly; SameSite=Strict; Path=/');res.statusCode=303;res.setHeader('Location','/');return res.end();
        }
        if(!local&&!validToken(cookie,runtime.token)&&!validToken(String(req.headers.authorization||'').replace(/^Bearer /,''),runtime.token)){
          res.statusCode=401;res.setHeader('Content-Type','text/html');res.setHeader('Cache-Control','no-store');return res.end('<!doctype html><meta name="viewport" content="width=device-width"><title>Pair Asset Forge</title><h1>Connect to Asset Forge</h1><p>Open Setup on the host PC to show its pairing code. Use a trusted private network.</p><form action="/api/pair" method="post"><label>Pairing code <input name="token" type="password" required></label><button>Connect</button></form>');
        }
        if(req.url.startsWith('/generated/')){
          const result=await fetch('http://127.0.0.1:'+runtime.port+'/files'+req.url,{headers:{Authorization:'Bearer '+runtime.token}});
          res.statusCode=result.status;res.setHeader('Content-Type',result.headers.get('Content-Type')||'application/octet-stream');res.setHeader('Cache-Control','no-store');if(result.headers.get('content-length'))res.setHeader('Content-Length',result.headers.get('content-length'));
          if(result.body)for await(const chunk of result.body)res.write(chunk);return res.end();
        }
        next();
      }catch(e){res.statusCode=400;res.end(e.message);}
    });
    server.middlewares.use('/api/workspace',workspaceMiddleware(runtime));
    fetch('http://127.0.0.1:'+PACK_PORT+'/resource-packs',{headers:{Authorization:'Bearer '+runtime.token},signal:AbortSignal.timeout(1000)}).catch(()=>{const child=spawn(process.execPath,[path.join(runtime.root,'scripts/resource-packs-server.mjs')],{cwd:runtime.root,detached:true,stdio:'ignore',windowsHide:true});child.on('error',e=>console.error('Resource pack service:',e.message));child.unref();});
    server.middlewares.use('/api/forge',async(req,res)=>{
      try{
        if(req.headers.origin && new URL(req.headers.origin).host!==req.headers.host){res.statusCode=403;return res.end(JSON.stringify({ok:false,error:'Use the widget on this server.'}))}
        let body='';for await(const c of req){body+=c;if(body.length>5000000)throw new Error('Request too large')}
        const r=await fetch('http://127.0.0.1:'+(req.url.split('?')[0].startsWith('/resource-packs')?PACK_PORT:runtime.port)+req.url,{method:req.method,headers:{'Content-Type':'application/json','Authorization':'Bearer '+runtime.token},body:['GET','HEAD'].includes(req.method)?undefined:body,signal:AbortSignal.timeout(10000)});
        res.statusCode=r.status;res.setHeader('Content-Type','application/json');res.setHeader('Cache-Control','no-store');res.end(await r.text())
      }catch(e){res.statusCode=503;res.end(JSON.stringify({ok:false,error:'Planning worker unavailable. Relaunch Asset Forge. '+e.message}))}
    })
    server.middlewares.use('/api/command',(req,res)=>{
      if(req.method!=='POST'){res.statusCode=405;return res.end()}
      let body='';req.on('data',c=>body+=c)
      req.on('end',async()=>{
        try{if(req.headers.origin && new URL(req.headers.origin).host!==req.headers.host)throw new Error('Use the widget on this server.');const data=JSON.parse(body||'{}');const r=await fetch('http://127.0.0.1:'+runtime.port+'/jobs',{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+runtime.token},body:JSON.stringify(data),signal:AbortSignal.timeout(10000)});res.statusCode=r.status;res.setHeader('Content-Type','application/json');res.end(await r.text())}
        catch(e){res.statusCode=500;res.end(JSON.stringify({ok:false,error:String(e)}))}
      })
    })
    server.middlewares.use('/api/upload-model',(req,res)=>{
      if(req.method!=='POST'){res.statusCode=405;return res.end()}
      const name=safe(req.headers['x-file-name']||'model.glb');const ext=path.extname(name).toLowerCase();if(!MODEL_EXTS.has(ext)){res.statusCode=400;return res.end(JSON.stringify({ok:false,error:'Unsupported model type'}))}
      const chunks=[];req.on('data',c=>chunks.push(c));req.on('end',async()=>{
        try{await fs.mkdir(IMPORTS,{recursive:true});const target=path.join(IMPORTS,'models',name);await fs.mkdir(path.dirname(target),{recursive:true});const buf=Buffer.concat(chunks);await fs.writeFile(target,buf);
        let preview=null;if(ext==='.glb'){preview=path.join(GENERATED,'model.glb');await fs.copyFile(target,preview)}
        res.setHeader('Content-Type','application/json');res.end(JSON.stringify({ok:true,name,path:target,preview:!!preview,bytes:buf.length}))}
        catch(e){res.statusCode=500;res.end(JSON.stringify({ok:false,error:String(e)}))}
      })
    })
    server.middlewares.use('/api/use-local-model',(req,res)=>{
      if(req.method!=='POST'){res.statusCode=405;return res.end()}
      let body='';req.on('data',c=>body+=c);req.on('end',async()=>{
        try{const data=JSON.parse(body||'{}');const src=String(data.path||'');const ext=path.extname(src).toLowerCase();if(!MODEL_EXTS.has(ext))throw new Error('Unsupported model');await fs.access(src);let preview=false;if(ext==='.glb'){await fs.copyFile(src,path.join(GENERATED,'model.glb'));preview=true}res.setHeader('Content-Type','application/json');res.end(JSON.stringify({ok:true,path:src,name:path.basename(src),preview}))}
        catch(e){res.statusCode=500;res.end(JSON.stringify({ok:false,error:String(e)}))}
      })
    })
    server.middlewares.use('/api/search-models',async (req,res)=>{
      try{const u=new URL(req.url,'http://x');const q=(u.searchParams.get('q')||'').toLowerCase();const roots=[path.join(HOME,'Desktop'),path.join(HOME,'Downloads'),path.join(HOME,'Documents')];const out=[];for(const root of roots)await walk(root,out);const filtered=q?out.filter(x=>x.toLowerCase().includes(q)):out;res.setHeader('Content-Type','application/json');res.end(JSON.stringify({ok:true,results:filtered.slice(0,100)}))}
      catch(e){res.statusCode=500;res.end(JSON.stringify({ok:false,error:String(e)}))}
    })
    server.middlewares.use('/api/import-photo',(req,res)=>{
      if(req.method!=='POST'){res.statusCode=405;return res.end()}const batch=safe(req.headers['x-batch-id']||'batch');const name=safe(req.headers['x-file-name']||'photo.jpg');const dir=path.join(IMPORTS,batch);const chunks=[];req.on('data',c=>chunks.push(c));req.on('end',async()=>{try{await fs.mkdir(dir,{recursive:true});const buf=Buffer.concat(chunks);await fs.writeFile(path.join(dir,name),buf);res.setHeader('Content-Type','application/json');res.end(JSON.stringify({ok:true,batch,name,bytes:buf.length}))}catch(e){res.statusCode=500;res.end(JSON.stringify({ok:false,error:String(e)}))}})
    })
    server.middlewares.use('/api/import-finalize',(req,res)=>{
      if(req.method!=='POST'){res.statusCode=405;return res.end()}let body='';req.on('data',c=>body+=c);req.on('end',async()=>{try{const data=JSON.parse(body||'{}');const batch=safe(data.batch);const dir=path.join(IMPORTS,batch);await fs.mkdir(dir,{recursive:true});const manifest={batch,created:new Date().toISOString(),label:data.label||'knickknack',files:data.files||[],state:'photos_saved'};await fs.writeFile(path.join(dir,'manifest.json'),JSON.stringify(manifest,null,2));res.setHeader('Content-Type','application/json');res.end(JSON.stringify({ok:true,manifest}))}catch(e){res.statusCode=500;res.end(JSON.stringify({ok:false,error:String(e)}))}})
    })
  }
} }
export default defineConfig({server:{host:process.env.ASSET_FORGE_HOST||'127.0.0.1',port:runtime.widgetPort,strictPort:true},plugins:[plugin()]})
