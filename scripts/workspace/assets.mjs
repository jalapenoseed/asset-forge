import fs from 'node:fs/promises';
import path from 'node:path';
import dns from 'node:dns/promises';
import https from 'node:https';
import {uuid,validId} from './scene-store.mjs';
const MAX=64*1024*1024;
function publicIP(ip){return !(/^(127\.|10\.|192\.168\.|169\.254\.|0\.|224\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|198\.(18|19)\.)/.test(ip)||ip.includes(':'));}
// Resolve once and pin the request to that public address, including every redirect.
export async function downloadPublic(url,limit=MAX,redirects=0){
 const u=new URL(url);if(u.protocol!=='https:'||u.username||u.password||u.port&&u.port!=='443')throw Error('Assets must use public HTTPS URLs');
 const answers=await dns.lookup(u.hostname,{all:true,family:4});if(!answers.length||answers.some(a=>!publicIP(a.address)))throw Error('Asset host is not a public IPv4 host');const a=answers[0];
 return new Promise((resolve,reject)=>{const req=https.get(u,{lookup:(_host,opts,cb)=>opts.all?cb(null,[a]):cb(null,a.address,a.family),headers:{'User-Agent':'AssetForge/0.4','Accept-Encoding':'identity'}},res=>{
  if([301,302,303,307,308].includes(res.statusCode)){res.resume();if(redirects>=4)return reject(Error('Too many redirects'));downloadPublic(new URL(res.headers.location,u).href,limit,redirects+1).then(resolve,reject);return;}
  if(res.statusCode!==200){res.resume();return reject(Error('Asset download returned HTTP '+res.statusCode));}
  if(Number(res.headers['content-length'])>limit){res.destroy();return reject(Error('Asset exceeds the 64 MB workspace import budget'));}
  const parts=[];let bytes=0;res.on('data',chunk=>{bytes+=chunk.length;if(bytes>limit){res.destroy();reject(Error('Asset exceeds import budget'));}else parts.push(chunk);});res.on('error',reject);res.on('end',()=>resolve(Buffer.concat(parts)));
 });req.setTimeout(30000,()=>req.destroy(Error('Asset download timed out')));req.on('error',reject);});
}
export function safeRelative(value){if(typeof value!=='string'||!value||value.length>240||/[\\\x00-\x1f:#?%]/.test(value)||value.startsWith('/')||value.split('/').some(x=>!x||x==='.'||x==='..'))throw Error('Unsafe asset filename');return value;}
export function validateModel(bytes,filename,available=new Set()){
 const glb=filename.toLowerCase().endsWith('.glb');let doc;
 if(glb){if(bytes.length<20||bytes.readUInt32LE(0)!==0x46546c67||bytes.readUInt32LE(4)!==2||bytes.readUInt32LE(8)!==bytes.length||bytes.readUInt32LE(16)!==0x4e4f534a)throw Error('Invalid GLB file');const len=bytes.readUInt32LE(12);if(len>bytes.length-20)throw Error('Invalid GLB JSON');doc=JSON.parse(bytes.subarray(20,20+len).toString());}
 else doc=JSON.parse(bytes.toString());
 if(doc.asset?.version!=='2.0')throw Error('Only glTF 2.0 models are supported');
 for(const item of [...(doc.buffers||[]),...(doc.images||[])])if(item.uri&&!item.uri.startsWith('data:')){const name=safeRelative(item.uri);if(!available.has(name))throw Error('Model has a missing companion file: '+name);}
 const unsupported=(doc.extensionsRequired||[]).filter(x=>['KHR_draco_mesh_compression','EXT_meshopt_compression','KHR_texture_basisu'].includes(x));if(unsupported.length)throw Error('This model needs decompression before workspace import: '+unsupported.join(', '));
 const triangleCounts=(doc.meshes||[]).map(mesh=>(mesh.primitives||[]).reduce((sum,p)=>{const count=doc.accessors?.[p.indices??p.attributes?.POSITION]?.count||0;return sum+([5,6].includes(p.mode)?Math.max(0,count-2):(p.mode??4)===4?count/3:0);},0));
 const triangles=(doc.nodes||[]).reduce((sum,n)=>sum+(triangleCounts[n.mesh]||0),0);
 if(triangles>500000)throw Error('Model exceeds the 500,000 triangle workspace budget. Create a reduced preview first.');
 return doc;
}
export class AssetStore{
 constructor(root,{base=process.env.ASSET_FORGE_ASSET_SERVER_URL||'https://3d.shep.bot',fetcher=fetch,downloader=downloadPublic}={}){this.root=path.join(root,'workspace','assets');this.base=base.replace(/\/$/,'');this.fetcher=fetcher;this.downloader=downloader;}
 async upstream(route){const r=await this.fetcher(this.base+route,{headers:{Accept:'application/json',...(process.env.ASSET_FORGE_ASSET_SERVER_KEY?{Authorization:'Bearer '+process.env.ASSET_FORGE_ASSET_SERVER_KEY}:{})},signal:AbortSignal.timeout(25000)});if(!r.ok)throw Error('Asset search service returned HTTP '+r.status);return r.json();}
 async search({query='',type='model',providers='',downloadable=false}={}){if(!['model','material','texture','hdri','pack'].includes(type))throw Error('Unknown asset type');return this.upstream('/v1/search?'+new URLSearchParams({q:String(query).slice(0,200),type,providers:String(providers).slice(0,300),free:'true',downloadable:String(!!downloadable),limit:'24'}));}
 async get(id){return JSON.parse(await fs.readFile(path.join(this.root,validId(id),'asset.json'),'utf8'));}
 async list(){await fs.mkdir(this.root,{recursive:true});const result=[];for(const entry of await fs.readdir(this.root)){if(!/^[a-f0-9-]{36}$/.test(entry))continue;try{result.push(await this.get(entry));}catch(e){if(e.code!=='ENOENT')throw e;}}return result;}
 async save(files,meta){const id=uuid(),dir=path.join(this.root,id);await fs.mkdir(dir,{recursive:true});try{for(const [name,bytes]of files){await fs.mkdir(path.dirname(path.join(dir,name)),{recursive:true});await fs.writeFile(path.join(dir,name),bytes);}const asset={...meta,id,created:new Date().toISOString(),url:'/api/workspace/assets/'+id+'/file/'+encodeURIComponent(meta.filename),bytes:files.reduce((s,[,b])=>s+b.length,0)};await fs.writeFile(path.join(dir,'asset.json'),JSON.stringify(asset,null,2));return asset;}catch(e){await fs.rm(dir,{recursive:true,force:true});throw e;}}
 async upload(bytes,name){if(bytes.length>MAX)throw Error('Use a GLB smaller than 64 MB');validateModel(bytes,'model.glb');return this.save([['model.glb',bytes]],{name:String(name||'Imported model').slice(0,120),filename:'model.glb',source:'Local import',license:{name:'User supplied — verify source license'},status:'imported'});}
 async acquire({assetId,licenseReviewed}){
  if(typeof assetId!=='string'||assetId.length>300||!assetId.includes(':'))throw Error('Invalid upstream asset ID');
  const existing=(await this.list()).find(a=>a.upstreamId===assetId);if(existing)return existing;
  const detail=await this.upstream('/v1/assets/'+encodeURIComponent(assetId));
  if(detail.price?.free!==true||!detail.downloadable)throw Error('This result requires the source website; automatic import is unavailable');
  if(!licenseReviewed)throw Error('Review the displayed source license before importing');
  const files=detail.files||[],candidates=files.filter(f=>['glb','gltf'].includes(f.format)&&!f.requiresAuth&&(!f.sizeBytes||f.sizeBytes<=MAX));
  candidates.sort((a,b)=>(a.format==='glb'?0:10)-(b.format==='glb'?0:10)+(a.resolution==='1k'?-2:0)-(b.resolution==='1k'?-2:0));
  const main=candidates[0];if(!main)throw Error('No direct GLB/glTF is available. Download from the source, convert to GLB, then import.');
  const filename=safeRelative(path.posix.basename(main.filename||'model.'+main.format));
  const entries=[[filename,await this.downloader(main.url,MAX)]];let total=entries[0][1].length;const companions=new Set();
  if((main.includes||[]).length>100)throw Error('Too many companion files');
  for(const file of main.includes||[]){const name=safeRelative(file.path);if(name===filename||companions.has(name)||name==='asset.json')throw Error('Duplicate asset filename');companions.add(name);const bytes=await this.downloader(file.url,MAX-total);total+=bytes.length;if(total>MAX)throw Error('Model exceeds workspace import budget');entries.push([name,bytes]);}
  validateModel(entries[0][1],filename,companions);
  return this.save(entries,{name:detail.title||assetId,filename,source:detail.url,author:detail.author||'',license:detail.license||{name:'Unspecified'},upstreamId:assetId,licenseReviewed:true,status:'imported'});
 }
 async file(id,filename){validId(id);safeRelative(filename);if(filename==='asset.json')throw Error('Not an asset file');const dir=path.join(this.root,id);await this.get(id);const target=path.join(dir,filename),real=await fs.realpath(target);if(!real.startsWith((await fs.realpath(dir))+path.sep))throw Error('Invalid asset path');return fs.readFile(real);}
}
