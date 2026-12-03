import {storageRoot} from './runtime.mjs';
import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {migrateLegacy,listResources,getResource,ingestMaterial,validateMaterial,readJSON,atomicJSON,now,slug,sha256,libraryRoot,indexLibrary} from './library.mjs';
const UA='AssetForge/0.5 (local production library; Powered by Poly Haven)';
let pending=Promise.resolve();
const API_HOSTS=new Set(['api.polyhaven.com']);
const DOWNLOAD_HOSTS=new Set(['dl.polyhaven.org','dl.polyhaven.com']);
export async function safeFetch(url,{json=false,maxBytes=64*1024*1024}={}){
 for(let redirects=0;redirects<4;redirects++){
  const u=new URL(url);if(u.protocol!=='https:'||u.username||u.password||u.port||!(json?API_HOSTS:DOWNLOAD_HOSTS).has(u.hostname))throw Error('Unapproved material source URL');
  const r=await fetch(u,{headers:{'User-Agent':UA},redirect:'manual',signal:AbortSignal.timeout(45000)});
  if([301,302,303,307,308].includes(r.status)){url=new URL(r.headers.get('location'),u).href;await r.body?.cancel();continue;}
  if(!r.ok)throw Error('Material source HTTP '+r.status);if(Number(r.headers.get('content-length'))>maxBytes){await r.body?.cancel();throw Error('Material exceeds download budget');}
  let count=0,chunks=[];for await(const chunk of r.body){count+=chunk.length;if(count>maxBytes){throw Error('Material exceeds download budget');}chunks.push(chunk);}const b=Buffer.concat(chunks);return json?JSON.parse(b.toString()):b;
 }
 throw Error('Too many material redirects');
}
export function materialRoles(text='',map=null){
 const t=text.toLowerCase(),tags=map?.buildings?.map(b=>b.tags||{})||[];
 const ground=/snow|arctic|winter/.test(t)?'snow':/desert|dune|sand beach/.test(t)?'sand':'grass ground';
 const wallHint=/\b(wood|wooden|timber|cabin)\b/.test(t)?'weathered wood plank':/stucco|adobe|plaster/.test(t)?'plaster':/concrete|brutalist/.test(t)?'concrete wall':/stone facade|stone wall/.test(t)?'stone wall':'brick wall';
 if(map?.procedural)return {ground:map.landcover.some(l=>l.kind==='bare_rock')?'rock ground':'grass ground',gravel:'gravel',stone:'rock',bark:'bark',forest:'forest ground'};
 if(map)return {ground,asphalt:'asphalt',gravel:'gravel',wall:tags.some(b=>b['building:material']==='wood')?'wood plank':wallHint,concrete:'concrete',roof:tags.some(b=>/tile/.test(b['roof:material']||''))?'clay roof':'roof',bark:'bark',forest:'forest ground'};
 const roles={};for(const [role,re,q] of [['wood',/wood|timber|barn|cabin|desk/,'wood plank'],['metal',/metal|brass|steel|fan|plane|vehicle/,'metal'],['wall',/building|house|town|city|brick/,'brick wall'],['ground',/terrain|map|landscape|grass|field/,'grass ground'],['stone',/stone|rock|creek/,'rock'],['asphalt',/asphalt|highway|road/,'asphalt'],['concrete',/concrete|foundation/,'concrete'],['roof',/shingle|roof/,'roof']])if(re.test(t))roles[role]=q;
 return roles;
}
const aliases={planks:'plank',boards:'plank',board:'plank',timber:'wood',wooden:'wood',stones:'stone',rocks:'rock',shingles:'roof',shingle:'roof',roofing:'roof',rusted:'rust',rusty:'rust',weathering:'weathered',siding:'plank',grey:'gray'};
const tokens=s=>String(s||'').toLowerCase().split(/[^a-z0-9]+/).map(x=>aliases[x]||x).filter(x=>x.length>2&&!['material','surface','texture','exterior','interior','pbr','the','and','for'].includes(x));
const families={wood:['wood','plank','cedar','pine','oak'],metal:['metal','steel','iron','aluminum','copper','brass'],asphalt:['asphalt'],concrete:['concrete','cement'],grass:['grass'],gravel:['gravel'],brick:['brick'],roof:['roof','tile'],bark:['bark'],forest:['forest'],sand:['sand'],snow:['snow'],rock:['rock','stone'],plaster:['plaster','stucco']};
export function matchScore(m,req){
 const q=tokens(req.query),words=new Set(tokens([m.name,m.asset_id,m.category,...(m.tags||[])].join(' ')));
 const f=Object.values(families).find(v=>q.some(x=>v.includes(x)));if(f&&!f.some(x=>words.has(x)))return -1;
 const hits=q.filter(x=>words.has(x)).length;if(!hits)return -1;
 let score=hits/q.length*100;
 const nameWords=new Set(tokens([m.name,m.asset_id,m.category].join(' ')));score+=20*q.filter(x=>nameWords.has(x)).length/Math.max(1,q.length);
 const context=new Set(tokens(req.query+' '+(req.condition||'')+' '+(req.region||'')));
 for(const special of ['burned','burnt','charred','lava','snow','ice','coast'])if(nameWords.has(special)&&!context.has(special))score-=65;
 for(const t of tokens(req.condition))if(words.has(t))score+=10;
 if(req.region&&m.regions?.includes(req.region))score+=8;
 if(m.favorite)score+=3;return score;
}
export function requirementsFor(j,map){
 const explicit=j.plan?.material_requirements;
 if(!map&&explicit?.length)return explicit.slice(0,12).map(r=>({...r,role:slug(r.role),query:String(r.query).slice(0,160),region:j.region||null}));
 return Object.entries(materialRoles(j.prompt+' '+(j.plan?.style||'')+' '+(j.plan?.palette||[]).map(p=>p.material).join(' '),map)).map(([role,query])=>({role,query,condition:'',region:j.region||null}));
}
const budget=j=>j.materialQuality==='hero'?4096:j.materialQuality==='high'||j.mapOptions?.quality==='high'?2048:1024;
export async function providerCatalog(project){
 const cache=path.join(storageRoot(project),'public/generated/material-library/catalog.json');let existing=await readJSON(cache,{});
 try{const st=await fs.stat(cache);if(Date.now()-st.mtimeMs<7*86400000&&Object.keys(existing).length)return existing;}catch{}
 try{existing=await safeFetch('https://api.polyhaven.com/assets?t=textures',{json:true,maxBytes:20*1024*1024});await atomicJSON(cache,existing);return existing;}catch(e){if(Object.keys(existing).length)return existing;throw e;}
}
export async function acquireMaterial(project,id,resolution=1024,{originJob=null,progress=async()=>{}}={}){
 if(!/^[a-z0-9_-]{1,100}$/.test(id)||![1024,2048,4096].includes(resolution))throw Error('Invalid material ID or resolution');
 const catalog=await providerCatalog(project),a=catalog[id];if(!a||a.type!==1)throw Error('Only cataloged Poly Haven textures are supported by this adapter');
 const dims=a.dimensions;if(!dims?.[0]||!dims?.[1])throw Error('Source did not provide physical coverage');
 const cache=path.join(storageRoot(project),'public/generated/material-library',id),res=(resolution/1024)+'k';await fs.mkdir(cache,{recursive:true});
 const meta=await safeFetch('https://api.polyhaven.com/files/'+id,{json:true,maxBytes:8*1024*1024});await atomicJSON(path.join(cache,'files.json'),meta);
 const maps={};let bytesTotal=0,downloaded=0;
 for(const [channel,keys] of Object.entries({baseColor:['Diffuse','diff'],roughness:['Rough','rough'],normal:['nor_gl'],height:['Displacement','disp'],ao:['AO','ao'],metallic:['Metal','Metallic','metal'],alpha:['Opacity','Alpha']})){
  const spec=keys.map(k=>meta[k]?.[res]?.png||meta[k]?.[res]?.jpg).find(Boolean);if(!spec)continue;
  if(!spec.md5||!/^[a-f0-9]{32}$/i.test(spec.md5))throw Error('Provider checksum missing');
  const ext=path.extname(new URL(spec.url).pathname).toLowerCase();if(!['.png','.jpg','.jpeg'].includes(ext))throw Error('Unsupported map format');
  const folder=path.join(cache,res);await fs.mkdir(folder,{recursive:true});const dest=path.join(folder,channel+'-'+spec.md5+ext);
  let b;try{b=await fs.readFile(dest);}catch(e){if(e.code!=='ENOENT')throw e;}
  if(!b||createHash('md5').update(b).digest('hex')!==spec.md5){await progress('Downloading '+a.name+' / '+channel+' ('+res+')');b=await safeFetch(spec.url);if(createHash('md5').update(b).digest('hex')!==spec.md5)throw Error('Provider checksum mismatch');await fs.writeFile(dest+'.partial',b);await fs.rename(dest+'.partial',dest);downloaded++;}
  bytesTotal+=b.length;if(bytesTotal>192*1024*1024)throw Error('Material exceeds 192 MB budget');
  maps[channel]={path:dest,source:spec.url,md5:spec.md5,sha256:sha256(b)};
 }
 const m=await ingestMaterial(project,{name:a.name||id,asset_id:id,type:a.categories?.[0]||'surface',category:a.category?.split('/')[0]||a.categories?.[0]||'Other',tags:a.tags||[],condition:a.attributes?.condition||[],provider:'Poly Haven',source_url:'https://polyhaven.com/a/'+id,license:'CC0-1.0',license_url:'https://polyhaven.com/license',authors:a.authors||{},physical_width_m:dims[0]/1000,physical_height_m:dims[1]/1000,scale_source:'provider',download_date:now(),provenance:{api:'https://api.polyhaven.com/files/'+id,metadata:meta,asset_metadata:a},maps},{originJob});
 return {...m,downloaded};
}
export function prepareMaterialPack(j,c,map=null){const work=()=>collect(j,c,map);const result=pending.then(work,work);pending=result.catch(()=>{});return result;}
async function collect(j,c,map){
 await migrateLegacy(c.ROOT);const pub=path.join(c.PUBLIC,j.id);await fs.mkdir(pub,{recursive:true});
 // Never re-resolve an existing job on a build retry. Rebuild requests explicitly remove this lock after backup.
 const lockPath=path.join(pub,'library-lock.json'),existing=await readJSON(lockPath,null);
 if(existing){const pack=await readJSON(path.join(pub,'material-pack.json'));for(const m of pack.materials.filter(m=>m.library_id)){const qa=await validateMaterial(m);if(!qa.passed)throw Error('Pinned material damaged: '+qa.errors.join('; '));}for(const m of pack.models||[]){const qa=await (await import('./resource-models.mjs')).validateModel(m);if(!qa.passed)throw Error('Pinned model damaged: '+qa.errors.join('; '));}j.materialPlan=pack.requirements;j.materialPack=pack.summary;return pack;}
 const requirements=requirementsFor(j,map);for(const pin of j.librarySelections||[])if(!requirements.some(r=>r.role===pin.role))requirements.push({role:pin.role,query:pin.query,condition:'',region:j.region});const materials=[],warnings=[],max=budget(j),all=await listResources(c.ROOT);const index=await indexLibrary(c.ROOT);for(const record of index.resources)for(const version of record.versions)if(version.version!==record.latest&&version.review?.status==='approved')all.push(await getResource(c.ROOT,record.id,version.version));let catalog=null;
 const stage=message=>c.stage(j,j.state==='building'?'building':'planning',message);
 for(const req of requirements){await stage('Resolving '+req.role+': local library first…');let chosen=null,method='local';
  const pin=(j.librarySelections||[]).find(p=>p.role===req.role);
  if(pin){chosen=await getResource(c.ROOT,pin.id,pin.version);if(chosen.kind!=='Materials')throw Error('Select a material for this surface role');if(!chosen.approved||chosen.archived)throw Error('Selected resource must be approved and active');}
  if(!chosen){const candidates=all.filter(m=>m.kind==='Materials'&&m.approved&&!m.archived&&m.resolution<=max&&matchScore(m,req)>=45).sort((a,b)=>matchScore(b,req)-matchScore(a,req)||b.version-a.version);for(const m of candidates){if((await validateMaterial(m)).passed){chosen=m;break;}}}
  if(!chosen&&j.materialOptions?.allowAcquisition!==false){
   try{catalog??=await providerCatalog(c.ROOT);const rejected=new Set(all.filter(m=>m.archived||m.status==='rejected').map(m=>m.asset_id));
    const candidates=Object.entries(catalog).filter(([id,a])=>a.type===1&&!rejected.has(id)).map(([id,a])=>({id,a,score:matchScore({name:a.name,asset_id:id,category:a.category,tags:a.tags},req)})).filter(x=>x.score>=45).sort((a,b)=>b.score-a.score);
    for(const item of candidates.slice(0,2)){try{chosen=await acquireMaterial(c.ROOT,item.id,max,{originJob:j.id,progress:stage});method=chosen.downloaded?'acquire':'cached_candidate';break;}catch(e){warnings.push(req.role+' / '+item.id+': '+e.message);}}
   }catch(e){warnings.push(req.role+': '+e.message);}
  }
  if(chosen){const qa=await validateMaterial(chosen);if(!qa.passed)throw Error(qa.errors.join('; '));
   materials.push({...chosen,library_id:chosen.id,role:req.role,query:req.query,source:chosen.source_url,tileMeters:chosen.physical_width_m,downloaded:chosen.downloaded||0,method});
   req.method=method;req.resource={id:chosen.id,version:chosen.version,name:chosen.name};req.status=chosen.approved?'approved':'awaiting_job_qa';
  }else{req.method='reconstruct';req.status='unresolved';req.reason='No approved suitable material available. Original procedural approximation required; no reference image may be copied as a texture.';warnings.push(req.role+': procedural fallback required and must be identified in build notes');}
 }
 // Keep several approved options per surface. Stable per-feature selection happens in Blender.
 if(map){for(const req of requirements){const primary=materials.find(m=>m.role===req.role);if(!primary)continue;
  const variants=all.filter(m=>m.kind==='Materials'&&m.approved&&!m.archived&&m.resolution<=max&&m.id!==primary.id&&matchScore(m,req)>=60).sort((a,b)=>matchScore(b,req)-matchScore(a,req)||a.id.localeCompare(b.id)||b.version-a.version);
  const seen=new Set([primary.id]);for(const m of variants){if(seen.size>=3)break;if(seen.has(m.id)||!(await validateMaterial(m)).passed)continue;seen.add(m.id);materials.push({...m,library_id:m.id,role:req.role,query:req.query,source:m.source_url,tileMeters:m.physical_width_m,downloaded:0,method:'local',variant:true});}
  req.resources=materials.filter(m=>m.role===req.role).map(m=>({id:m.id,version:m.version,name:m.name}));
 }}
 const models=[];
 if(map&&j.mapOptions?.vegetation!==false){const {validateModel}=await import('./resource-models.mjs');
  // Region-specific species selection is not inferred from an asset's filename. Use broadly
  // suitable ground-cover candidates only; source provenance and inferred placement are visible.
  const context=String(j.prompt+' '+(j.region||'')).toLowerCase();
  const vegetationAllowed=j.environmentOptions?.biome!=='rocky'&&!/desert|arctic|tundra|snow|winter|tropical/.test(context);
  const candidates=all.filter(m=>['Vegetation','Environment'].includes(m.kind)&&m.approved&&!m.archived&&m.resolution<=max&&m.technical_qa?.triangles<=60000&&(vegetationAllowed||m.kind==='Environment')).sort((a,b)=>a.id.localeCompare(b.id));
  for(const m of candidates){if(models.length>=8)break;if((await validateModel(m)).passed)models.push({...m,library_id:m.id,method:'local',placement:'inferred ground cover; not surveyed species'});}
 }
 // Preserve the existing photographed leaf-atlas path; atlas extraction is not tileable material ingestion.
 if(map){const legacy=await readJSON(path.join(storageRoot(c.ROOT),'public/generated/material-library/index.json'),{assets:[]});const foliage=legacy.assets.find(m=>m.role==='foliage'&&m.maps?.alpha);if(foliage){materials.push({...foliage,method:'legacy_atlas',atlas:true});warnings.push('Photographed foliage atlas retained from legacy cache; atlas-library ingestion is a later slice.');}}
 const summary={modelCount:models.length,variantCount:materials.filter(m=>m.variant).length,count:materials.length,resolution:max/1024+'k',cached:materials.filter(m=>m.method==='local').length,warnings};
 const pack={schema:'asset-forge-material-pack-v2',created:now(),provider:'Powered by Poly Haven',requirements,materials,models,warnings,summary,selection:'Local approved materials first; exact version and hashes pinned. Appearance inferred unless documented. No visual similarity engine yet.'};
 await atomicJSON(path.join(pub,'material-pack.json'),pack);await atomicJSON(lockPath,{schema:'asset-forge-library-lock-v1',job_id:j.id,resources:materials.filter(m=>m.library_id).map(m=>({role:m.role,id:m.library_id,version:m.version,fingerprint:m.fingerprint,maps:Object.fromEntries(Object.entries(m.maps).map(([k,v])=>[k,v.sha256]))})),models:models.map(m=>({id:m.id,version:m.version,fingerprint:m.fingerprint,files:Object.fromEntries(Object.entries(m.files).map(([k,v])=>[k,v.sha256]))}))});
 j.materialPlan=requirements;j.materialPack=summary;j.artifacts??={};j.artifacts.materials='/generated/jobs/'+j.id+'/material-pack.json';j.artifacts.libraryLock='/generated/jobs/'+j.id+'/library-lock.json';return pack;
}
