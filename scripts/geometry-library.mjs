import fs from 'node:fs/promises';
import path from 'node:path';
import {initLibrary,libraryRoot,indexLibrary,transaction,atomicJSON,sha256,now,getResource} from './library.mjs';
export async function validateGeometry(m){
 const errors=[];
 if(m.license!=='LicenseRef-User-Owned'||!m.provenance?.rights_confirmed)errors.push('Reusable geometry requires confirmed rights');
 for(const kind of ['glb','blend']){const file=m.files?.[kind];try{if(!file)throw Error('Missing '+kind);const b=await fs.readFile(file.path);if(sha256(b)!==file.sha256)throw Error('SHA-256 mismatch');if(kind==='glb'&&b.toString('ascii',0,4)!=='glTF')throw Error('Invalid GLB');if(kind==='blend'&&b.toString('ascii',0,7)!=='BLENDER')throw Error('Invalid uncompressed Blender file');}catch(e){errors.push(kind+': '+e.message);}}
 return {passed:!errors.length,errors,checked_at:now()};
}
export async function ingestGeometry(project,job,{PUBLIC,rightsConfirmed=false}){
 if(!rightsConfirmed)throw Error('Confirm that you have rights to reuse the exported geometry and included materials');
 if(job.state!=='complete'||!job.visualReview?.approved||!job.quality?.passed)throw Error('Approve the exported asset after technical and visual checks first');
 const root=await initLibrary(project),bytes={};
 for(const [kind,url] of Object.entries({glb:job.modelUrl,blend:job.blendUrl}))bytes[kind]=await fs.readFile(path.join(PUBLIC,job.id,path.basename(url)));
 const fingerprint=sha256(bytes.glb),id='geometry_'+job.id;
 return transaction(root,async()=>{
  const index=await indexLibrary(project);let entry=index.resources.find(x=>x.id===id);const existing=entry?.versions.find(x=>x.fingerprint===fingerprint);if(existing)return getResource(project,id,existing.version);
  const version=(entry?.latest||0)+1,relative=path.join('Geometry',id,'v'+version),folder=path.join(root,relative);await fs.mkdir(folder,{recursive:true});const files={};
  for(const [kind,b] of Object.entries(bytes)){const name='asset.'+kind;await fs.writeFile(path.join(folder,name),b,{flag:'wx'});files[kind]={relative_path:path.join(relative,name),sha256:sha256(b),bytes:b.length};}
  const manifest=path.join(relative,'resource.json');await atomicJSON(path.join(root,manifest),{schema:'asset-forge-resource-v2',id,version,kind:'Geometry',category:'Geometry',name:job.taskName||'Approved asset',tags:job.plan?.components||[],maps:{},files,fingerprint,created:now(),origin_job:job.id,provider:'Asset Forge',license:'LicenseRef-User-Owned',source_url:'',license_url:'',provenance:{rights_confirmed:true,confirmed_at:now(),source_job:job.id,source_references:job.plan?.references||[],materials:job.libraryIngestion?.resources||[]},quality:job.quality,visualReview:job.visualReview});
  if(!entry){entry={id,kind:'Geometry',latest:0,versions:[],used_jobs:[job.id],regions:job.region?[job.region]:[]};index.resources.push(entry);}
  entry.latest=version;entry.versions.push({version,fingerprint,manifest,created:now(),review:{status:'pending',review_scope:'Asset review passed; inspect this saved resource before approving library reuse'}});await atomicJSON(path.join(root,'index.json'),index);return getResource(project,id,version);
 });
}
