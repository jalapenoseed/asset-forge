import {storageRoot} from './runtime.mjs';
/** Versioned local production library. Only the index/review state is mutable. */
import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
export const CATEGORIES=['Materials','Geometry','Detail Parts','Decals','Scans','Vegetation','Environment','Trim Sheets','Atlases','HDRIs','Procedural Generators','Material Recipes','Build Recipes','Regions','Provenance Reports'];
export const sha256=b=>createHash('sha256').update(b).digest('hex');
export const now=()=>new Date().toISOString();
export const slug=s=>String(s||'uncategorized').normalize('NFKD').replace(/[^a-zA-Z0-9_-]+/g,'_').replace(/^_+|_+$/g,'').slice(0,100).toLowerCase()||'uncategorized';
export const libraryRoot=root=>path.join(storageRoot(root),'public','generated','Asset Forge Library');
export async function readJSON(p,fallback){try{return JSON.parse(await fs.readFile(p,'utf8'));}catch(e){if(e.code==='ENOENT'&&fallback!==undefined)return fallback;throw e;}}
export async function atomicJSON(p,data){await fs.mkdir(path.dirname(p),{recursive:true});const tmp=p+'.'+randomUUID()+'.tmp';try{await fs.writeFile(tmp,JSON.stringify(data,null,2));await fs.rename(tmp,p);}finally{await fs.rm(tmp,{force:true}).catch(()=>{});}}
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
export async function transaction(root,work){
 await fs.mkdir(root,{recursive:true});const lock=path.join(root,'.write-lock');let held=false;
 for(let i=0;i<100;i++){try{await fs.mkdir(lock);held=true;break;}catch(e){if(e.code!=='EEXIST')throw e;await sleep(100);}}
 if(!held)throw Error('Library busy or interrupted write. Retry; inspect .write-lock before recovering a crashed writer.');
 try{return await work();}finally{await fs.rmdir(lock);}
}
export function licenseGate(m){
 if(m.license==='CC0-1.0'&&m.source_url&&m.license_url)return {use:true,redistribute:true,status:'allowed'};
 if(m.provider==='Asset Forge'&&m.license==='LicenseRef-User-Owned'&&m.provenance?.original===true)return {use:true,redistribute:true,status:'owned'};
 if(m.license==='incompatible')return {use:false,redistribute:false,status:'rejected'};
 // Other licenses require a project-specific policy, never blanket inferred approval.
 return {use:false,redistribute:false,status:'reference_only'};
}
export function provenanceAudit(m){
 const gate=licenseGate(m),issues=[],warnings=[],p=m.provenance||{};
 const sourceType=p.source_type||(
  m.provider==='Asset Forge'&&p.original===true?'authored':
  m.origin_job?'generated':
  m.source_url?'downloaded':'unknown'
 );
 if(!m.license)issues.push('Missing license identifier');
 if(!gate.use)issues.push('License policy is '+gate.status);
 if(sourceType==='downloaded'||sourceType==='reference'){
  if(!m.source_url)issues.push('Missing source URL');
  if(!m.license_url)issues.push('Missing license URL');
 }
 if(sourceType==='generated'){
  if(!p.model&&!p.model_version)warnings.push('Generated asset has no model/version recorded');
  if(!p.generated_at&&!m.created)warnings.push('Generated asset has no generation date recorded');
  if(!p.provider&&!m.provider)warnings.push('Generated asset has no provider recorded');
 }
 if(sourceType==='unknown')warnings.push('Source type is not recorded');
 if(Array.isArray(p.reference_licenses)&&p.reference_licenses.some(x=>!x?.license))warnings.push('One or more reference licenses are incomplete');
 if(p.commercial_use==='no')issues.push('Marked non-commercial');
 else if(p.commercial_use==='unknown')warnings.push('Commercial-use status requires review');
 const status=issues.length?'red':warnings.length?'yellow':'green';
 return {status,label:status==='green'?'READY':status==='yellow'?'REVIEW':'BLOCK',source_type:sourceType,issues,warnings,checked_at:now(),policy:'Asset Forge internal shipping gate; not a legal opinion'};
}
export async function shippingAudit(project){
 const resources=await listResources(project),rows=resources.map(m=>({id:m.id,name:m.name,kind:m.kind,version:m.version,license:m.license,provider:m.provider,source_url:m.source_url||null,audit:m.provenance_audit}));
 const counts={green:0,yellow:0,red:0};for(const r of rows)counts[r.audit.status]=(counts[r.audit.status]||0)+1;
 const report={schema:'asset-forge-provenance-audit-v1',generated_at:now(),counts,total:rows.length,resources:rows};
 const rel=path.join('Provenance Reports','shipping-audit-latest.json');await atomicJSON(path.join(libraryRoot(project),rel),report);
 return {...report,url:relURL(rel)};
}
export function imageSize(b){
 if(b.length>=24&&b.subarray(0,8).toString('hex')==='89504e470d0a1a0a')return [b.readUInt32BE(16),b.readUInt32BE(20)];
 if(b[0]===255&&b[1]===216){let p=2;while(p+4<b.length){if(b[p++]!==255)continue;let marker=b[p++];while(marker===255)marker=b[p++];if(marker===0xda||marker===0xd9)break;if(marker===1||(marker>=0xd0&&marker<=0xd7))continue;const n=b.readUInt16BE(p);if(n<2||p+n>b.length)break;if([0xc0,0xc1,0xc2,0xc3,0xc5,0xc6,0xc7,0xc9,0xca,0xcb,0xcd,0xce,0xcf].includes(marker))return [b.readUInt16BE(p+5),b.readUInt16BE(p+3)];p+=n;}}
 throw Error('Unsupported or invalid image; expected PNG or JPEG');
}
export async function validateMaterial(m,{verifyHash=true}={}){
 if(m.kind==='Geometry')return (await import('./geometry-library.mjs')).validateGeometry(m);
 const errors=[],warnings=[];const gate=licenseGate(m);if(!gate.use)errors.push('License is '+gate.status);
 if(!Number.isFinite(m.physical_width_m)||m.physical_width_m<=0||!Number.isFinite(m.physical_height_m)||m.physical_height_m<=0)errors.push('Physical coverage must be known positive meters');
 for(const c of ['baseColor','roughness','normal'])if(!m.maps?.[c])errors.push('Missing '+c+' map');
 let dimensions;
 for(const [c,f] of Object.entries(m.maps||{})){try{const b=await fs.readFile(f.path);const size=imageSize(b);if(size.some(n=>!n||n>16384))throw Error('Invalid image dimensions');if(verifyHash&&f.sha256&&sha256(b)!==f.sha256)throw Error('SHA-256 mismatch');if(f.md5&&createHash('md5').update(b).digest('hex')!==f.md5)throw Error('Provider checksum mismatch');if(dimensions&&JSON.stringify(dimensions)!==JSON.stringify(size))errors.push(c+' dimensions differ');dimensions??=size;}catch(e){errors.push(c+': '+e.message);}}
 for(const c of ['height','ao'])if(!m.maps?.[c])warnings.push(c+' unavailable from source; not fabricated');
 if(m.scale_source!=='provider')warnings.push('Scale is '+(m.scale_source||'unspecified'));
 return {passed:errors.length===0,errors,warnings,dimensions,checked_at:now(),scope:'License, file signatures, hashes, map coverage and physical scale. Blender decoding and usage checked per completed job.'};
}
export async function initLibrary(project){
 const root=libraryRoot(project);await fs.mkdir(root,{recursive:true});for(const c of CATEGORIES)await fs.mkdir(path.join(root,c),{recursive:true});
 await transaction(root,async()=>{if(!await readJSON(path.join(root,'index.json'),null))await atomicJSON(path.join(root,'index.json'),{schema:'asset-forge-library-v2',created:now(),resources:[],migrations:{}});});return root;
}
export async function indexLibrary(project){return readJSON(path.join(libraryRoot(project),'index.json'),{schema:'asset-forge-library-v2',resources:[],migrations:{}});}
const relURL=rel=>'/generated/Asset%20Forge%20Library/'+rel.split(path.sep).map(encodeURIComponent).join('/');
export async function getResource(project,id,version){
 const idx=await indexLibrary(project),record=idx.resources.find(x=>x.id===id);if(!record)throw Error('Unknown library resource');
 const v=record.versions.find(x=>x.version===(version||record.latest));if(!v)throw Error('Unknown resource version');
 const base=await readJSON(path.join(libraryRoot(project),v.manifest));
 for(const f of [...Object.values(base.maps||{}),...Object.values(base.files||{})]){f.path=path.join(libraryRoot(project),f.relative_path);f.url=relURL(f.relative_path);}
 const merged={...base,...v.review,approved:v.review?.status==='approved',favorite:record.favorite||false,archived:record.archived||false,last_used:record.last_used||null,usage_count:(record.used_jobs||[]).length,regions:record.regions||[],manifest_url:relURL(v.manifest),location:path.join(libraryRoot(project),path.dirname(v.manifest)),versions:record.versions.map(x=>({version:x.version,status:x.review?.status,created:x.created}))};
 merged.provenance_audit=provenanceAudit(merged);return merged;
}
export async function listResources(project){const idx=await indexLibrary(project);return Promise.all(idx.resources.map(x=>getResource(project,x.id)));}
export async function ingestMaterial(project,input,{originJob=null}={}){
 const root=await initLibrary(project),m=structuredClone(input),files={};
 for(const [channel,f] of Object.entries(m.maps||{})){const b=await fs.readFile(f.path);files[channel]={bytes:b,sha256:sha256(b),ext:path.extname(f.path).toLowerCase(),size:imageSize(b)};}
 const validation=await validateMaterial(m);if(!validation.passed)throw Error('Material validation: '+validation.errors.join('; '));
 const fingerprint=sha256(JSON.stringify({maps:Object.entries(files).sort().map(([k,v])=>[k,v.sha256]),width:m.physical_width_m,height:m.physical_height_m,license:m.license,normal:'OpenGL'}));
 return transaction(root,async()=>{
  const idx=await indexLibrary(project);let record=idx.resources.find(r=>r.source_key===m.provider+':'+m.asset_id)||idx.resources.find(r=>r.versions.some(v=>v.fingerprint===fingerprint));
  const duplicate=record?.versions.find(v=>v.fingerprint===fingerprint);
  if(duplicate)return getResource(project,record.id,duplicate.version);
  const id=record?.id||slug(m.provider+'_'+m.asset_id),version=(record?.latest||0)+1;
  if(!record){record={id,kind:'Materials',source_key:m.provider+':'+m.asset_id,latest:0,versions:[],created:now(),used_jobs:[],regions:[]};idx.resources.push(record);}
  const relative=path.join('Materials',slug(m.category||m.type),id,'v'+version),folder=path.join(root,relative);
  // Existing incomplete versions are never overwritten. Interrupted commits require inspection.
  await fs.mkdir(folder,{recursive:false}).catch(async e=>{if(e.code==='ENOENT'){await fs.mkdir(path.dirname(folder),{recursive:true});await fs.mkdir(folder);}else throw e;});
  const maps={};for(const [channel,f] of Object.entries(files)){const name=channel+f.ext;await fs.writeFile(path.join(folder,name),f.bytes,{flag:'wx'});maps[channel]={relative_path:path.join(relative,name),sha256:f.sha256,bytes:f.bytes.length,width:f.size[0],height:f.size[1],source:m.maps[channel].source||null,md5:m.maps[channel].md5||null};}
  const entry={...m,schema:'asset-forge-resource-v2',id,version,kind:'Materials',maps,resolution:Math.max(...Object.values(files).map(x=>x.size[0])),fingerprint,created:now(),origin_job:originJob,validation,normal_convention:'OpenGL',modifications:m.modifications||[],redistribution_restrictions:m.redistribution_restrictions||[]};
  delete entry.approved;delete entry.status;
  const manifest=path.join(relative,'resource.json');await atomicJSON(path.join(root,manifest),entry);
  record.latest=version;record.versions.push({version,manifest,fingerprint,created:entry.created,review:{status:'pending',review_scope:'Awaiting Blender usage validation or explicit review'}});idx.updated=now();await atomicJSON(path.join(root,'index.json'),idx);
  return getResource(project,id,version);
 });
}
export async function reviewResource(project,id,version,action){
 const root=libraryRoot(project),m=await getResource(project,id,version);
 if(action==='approve'){if(!['Materials','Geometry'].includes(m.kind)&&!m.technical_qa?.passed)throw Error('Model must pass Blender import validation before approval');const qa=['Materials','Geometry'].includes(m.kind)?await validateMaterial(m):await (await import('./resource-models.mjs')).validateModel(m);if(!qa.passed)throw Error(qa.errors.join('; '));}
 if(!['approve','reject','favorite','unfavorite','archive','restore'].includes(action))throw Error('Unknown library action');
 await transaction(root,async()=>{const idx=await indexLibrary(project),r=idx.resources.find(x=>x.id===id),v=r.versions.find(x=>x.version===m.version);
 if(['approve','reject'].includes(action))v.review={...v.review,status:action==='approve'?'approved':'rejected',reviewed_at:now(),review_scope:'User review + technical material checks'};
 if(action==='favorite'||action==='unfavorite')r.favorite=action==='favorite';if(action==='archive'||action==='restore')r.archived=action==='archive';await atomicJSON(path.join(root,'index.json'),idx);});return getResource(project,id,m.version);
}
export async function recordSuccessfulUse(project,job,pack,report){
 if(!['complete','validating'].includes(job.state)||!report.passed)throw Error('Only completed, validated jobs can contribute');
 const used=new Set(report.used_resources||[]),root=libraryRoot(project),accepted=[],contributed=[];
 for(const m of [...(pack.materials||[]),...(pack.models||[])])if(m.library_id&&used.has(m.library_id+'@'+m.version)){const v=await getResource(project,m.library_id,m.version);const qa=v.kind==='Materials'?await validateMaterial(v):await (await import('./resource-models.mjs')).validateModel(v);if(qa.passed&&!accepted.some(x=>x.id===v.id&&x.version===v.version))accepted.push(v);}
 await transaction(root,async()=>{const idx=await indexLibrary(project);
 for(const m of accepted){const r=idx.resources.find(x=>x.id===m.id),v=r.versions.find(x=>x.version===m.version);if(v.review.status==='rejected'||r.archived)continue;contributed.push(m);
 v.technical_validation={passed:true,checked_at:now(),job_id:job.id};
 if(v.review.status!=='approved')v.review={status:'pending',review_scope:'Technical usage validated; explicit visual approval required',job_id:job.id};
 if(!r.used_jobs.includes(job.id))r.used_jobs.push(job.id);r.last_used=now();if(job.region&&!r.regions.includes(job.region))r.regions.push(job.region);}
 await atomicJSON(path.join(root,'index.json'),idx);
 });
 // A recipe records exact inputs and successful composition; no generated code is executed on ingestion.
 const recipe={schema:'asset-forge-build-recipe-v1',job_id:job.id,prompt:job.prompt,region:job.region||null,plan:job.plan,resources:contributed.map(m=>({id:m.id,version:m.version,fingerprint:m.fingerprint})),qa:report,created:now(),automatic_rebuild:false};
 await atomicJSON(path.join(root,'Build Recipes',job.id+'.json'),recipe);
 if(job.region)await atomicJSON(path.join(root,'Regions',slug(job.region),job.id+'.json'),{job_id:job.id,resources:recipe.resources,regional_appearance:'Inferred unless backed by an explicit source; reuse is not survey evidence'});
 return {validated:contributed.length,approved:0,resources:recipe.resources,recipe:path.join('Build Recipes',job.id+'.json')};
}
export async function migrateLegacy(project){
 const root=await initLibrary(project),idx=await indexLibrary(project);if(idx.migrations.legacy_v1)return;
 const legacyRoot=path.join(storageRoot(project),'public/generated/material-library'),old=await readJSON(path.join(legacyRoot,'index.json'),{assets:[]}),catalog=await readJSON(path.join(legacyRoot,'catalog.json'),{}),results=[];
 for(const oldEntry of old.assets||[]){try{const a=catalog[oldEntry.id]||{},dims=a.dimensions;
 // Legacy tileMeters was clamped. Only the original source dimensions establish coverage.
 if(!dims?.[0]||!dims?.[1])throw Error('Provider dimensions unavailable; legacy cache preserved');
 const m=await ingestMaterial(project,{name:oldEntry.name,asset_id:oldEntry.id,provider:'Poly Haven',source_url:oldEntry.source,license:'CC0-1.0',license_url:'https://polyhaven.com/license',authors:a.authors||oldEntry.authors||{},category:a.category?.split('/')[0]||a.categories?.[0]||oldEntry.role,type:oldEntry.role,tags:a.tags||[],condition:a.attributes?.condition||[],physical_width_m:dims[0]/1000,physical_height_m:dims[1]/1000,scale_source:'provider',download_date:null,provenance:{migration:'Legacy cache; original download date unknown'},maps:oldEntry.maps});results.push({id:m.id,version:m.version});}catch(e){results.push({id:oldEntry.id,error:e.message});}}
 await transaction(root,async()=>{const current=await indexLibrary(project);current.migrations.legacy_v1={date:now(),results};await atomicJSON(path.join(root,'index.json'),current);});return results;
}
