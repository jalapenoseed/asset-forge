import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {safeFetch} from './materials.mjs';
import {initLibrary,libraryRoot,readJSON,atomicJSON,indexLibrary,getResource,transaction,sha256,now,slug,licenseGate} from './library.mjs';

export function safeRelative(name){
 if(typeof name!=='string'||!name||name.includes('\\')||name.includes('%')||name.includes(':')||name.startsWith('/')||name.split('/').some(x=>!x||x==='.'||x==='..'))throw Error('Unsafe model dependency path');
 return name;
}
export function validateGLTF(doc,files){
 if(doc.asset?.version!=='2.0'||!doc.meshes?.length)throw Error('Expected a glTF 2 mesh asset');
 if(doc.extensionsRequired?.length)throw Error('Required glTF extensions are not supported by this importer');
 const declared=new Set(Object.keys(files));
 for(const f of [...(doc.buffers||[]),...(doc.images||[])])if(f.uri){safeRelative(f.uri);if(!declared.has(f.uri))throw Error('Undeclared model dependency: '+f.uri);}
 for(const b of doc.buffers||[])if(!b.uri||!Number.isSafeInteger(b.byteLength)||b.byteLength<=0)throw Error('Invalid model buffer');
 return true;
}
export async function validateModel(m){
 const errors=[];if(!licenseGate(m).use)errors.push('Unapproved license');
 if(!m.files?.[m.entrypoint])errors.push('Missing model entry point');
 try{for(const [name,f] of Object.entries(m.files||{})){safeRelative(name);const b=await fs.readFile(f.path);if(sha256(b)!==f.sha256)throw Error('Model hash mismatch: '+name);}
 const doc=await readJSON(m.files[m.entrypoint].path);validateGLTF(doc,m.files);
 for(const b of doc.buffers||[])if((await fs.stat(m.files[b.uri].path)).size!==b.byteLength)throw Error('Model buffer length mismatch');
 }catch(e){errors.push(e.message);}
 return {passed:!errors.length,errors,checked_at:now(),scope:'CC0 provenance, SHA-256, glTF dependency closure; Blender import validation required before reuse'};
}
export async function modelCatalog(project){
 const file=path.join(libraryRoot(project),'catalog-models.json'),cache=await readJSON(file,null);
 if(cache&&Date.now()-Date.parse(cache.created)<7*86400000)return cache.assets;
 const assets=await safeFetch('https://api.polyhaven.com/assets?t=models',{json:true,maxBytes:20*1024*1024});await atomicJSON(file,{created:now(),assets});return assets;
}
export async function acquireModel(project,id,resolution=1024,{maxBytes=256*1024*1024,progress=async()=>{}}={}){
 if(!/^[a-z0-9_-]{1,100}$/i.test(id)||![1024,2048].includes(resolution))throw Error('Invalid model request');
 const a=(await modelCatalog(project))[id];if(a?.type!==2)throw Error('Unknown catalog model');
 if(!Number.isFinite(a.polycount)||a.polycount>250000)throw Error('Model exceeds 250,000 source polygon ceiling');
 const meta=await safeFetch('https://api.polyhaven.com/files/'+id,{json:true,maxBytes:8*1024*1024}),spec=meta.gltf?.[resolution/1024+'k']?.gltf;
 if(!spec)throw Error('Source has no portable glTF at selected resolution');
 const entrypoint=id+'.gltf',specs={[entrypoint]:spec,...spec.include};
 const estimated=Object.values(specs).reduce((n,x)=>n+Number(x.size||Infinity),0);if(estimated>maxBytes)throw Error('Model exceeds remaining pack budget');
 const root=await initLibrary(project),staging=path.join(root,'.staging',randomUUID());await fs.mkdir(staging,{recursive:true});
 try{
 const files={};let downloadedBytes=0;
 for(const [name,f] of Object.entries(specs)){safeRelative(name);if(!/\.(gltf|bin|png|jpe?g)$/i.test(name))throw Error('Unsupported model dependency');if(!/^[a-f0-9]{32}$/i.test(f.md5||''))throw Error('Missing provider checksum');
 await progress('Downloading '+a.name+' / '+name);const bytes=await safeFetch(f.url,{maxBytes:Math.min(64*1024*1024,maxBytes-downloadedBytes)});downloadedBytes+=bytes.length;
 if(bytes.length!==f.size||createHash('md5').update(bytes).digest('hex')!==f.md5)throw Error('Provider model checksum/size mismatch');
 const dest=path.join(staging,name);await fs.mkdir(path.dirname(dest),{recursive:true});await fs.writeFile(dest,bytes,{flag:'wx'});files[name]={path:dest,sha256:sha256(bytes),md5:f.md5,bytes:bytes.length,source:f.url};}
 validateGLTF(await readJSON(files[entrypoint].path),files);
 const fingerprint=sha256(JSON.stringify(Object.entries(files).sort().map(([name,f])=>[name,f.sha256])));
 return await transaction(root,async()=>{
 const idx=await indexLibrary(project),resourceId=slug('poly_haven_'+id);let rec=idx.resources.find(x=>x.id===resourceId);
 const duplicate=rec?.versions.find(x=>x.fingerprint===fingerprint);if(duplicate)return {...await getResource(project,resourceId,duplicate.version),downloadedBytes};
 const version=(rec?.latest||0)+1,kind=a.categories?.includes('rocks')?'Environment':'Vegetation',category=kind==='Environment'?'Rocks':/branch|trunk|stump|root/.test(id)?'Wood debris':/grass/.test(id)?'Grass':/shrub|bush/.test(id)?'Shrubs':'Plants';
 const relative=path.join(kind,slug(category),resourceId,'v'+version),dest=path.join(root,relative);await fs.mkdir(path.dirname(dest),{recursive:true});await fs.mkdir(dest);
 for(const [name,f] of Object.entries(files)){const target=path.join(dest,name);await fs.mkdir(path.dirname(target),{recursive:true});await fs.writeFile(target,await fs.readFile(f.path),{flag:'wx'});}
 for(const [name,f] of Object.entries(files)){delete f.path;f.relative_path=path.join(relative,name);}
 const entry={schema:'asset-forge-resource-v2',id:resourceId,version,kind,category,type:'model',name:a.name,asset_id:id,provider:'Poly Haven',license:'CC0-1.0',source_url:'https://polyhaven.com/a/'+id,license_url:'https://polyhaven.com/license',authors:a.authors||{},tags:a.tags||[],created:now(),download_date:now(),modifications:[],redistribution_restrictions:[],dimensions_m:a.dimensions?.map(n=>n/1000)||null,scale_source:'provider glTF meters',source_polycount:a.polycount,resolution,files,entrypoint,fingerprint,provenance:{asset_metadata:a,file_metadata:spec},maps:{}};
 const manifest=path.join(relative,'resource.json');await atomicJSON(path.join(root,manifest),entry);
 if(!rec){rec={id:resourceId,kind,source_key:'Poly Haven:'+id,versions:[],used_jobs:[],regions:[],created:now()};idx.resources.push(rec);}
 rec.latest=version;rec.versions.push({version,manifest,fingerprint,created:now(),review:{status:'pending',review_scope:'Awaiting Blender import validation'}});await atomicJSON(path.join(root,'index.json'),idx);
 return {...await getResource(project,resourceId,version),downloadedBytes};
 });
 }finally{await fs.rm(staging,{recursive:true,force:true});}
}
