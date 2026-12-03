import fs from 'node:fs/promises';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {acquireMaterial,providerCatalog,matchScore,safeFetch} from './materials.mjs';
import {modelCatalog,acquireModel,validateModel} from './resource-models.mjs';
import {libraryRoot,listResources,getResource,atomicJSON,readJSON,transaction,indexLibrary,validateMaterial,now} from './library.mjs';

const MB=1024*1024;
export const PRESETS={
 mixed:{name:'World building',queries:['asphalt','gravel','concrete','brick wall','wood plank','roof','forest ground','grass','rock','bark','plaster','metal','sand','soil'],models:['fern_02','weed_plant_02','nettle_plant','shrub_03','shrub_02','shrub_04','dandelion_01','periwinkle_plant','grass_bermuda_01','dry_branches_medium_01','tree_stump_01','tree_stump_02','dead_tree_trunk','rock_07','rock_09','rock_moss_set_01','rock_moss_set_02','stone_01']},
 forest:{name:'Temperate forest',queries:['forest ground','grass','soil','bark','rock','wood plank','gravel'],models:['fern_02','weed_plant_02','nettle_plant','shrub_03','shrub_02','shrub_04','grass_bermuda_01','dry_branches_medium_01','tree_stump_01','tree_stump_02','dead_tree_trunk','rock_moss_set_01','rock_moss_set_02','rock_07','rock_09']},
 urban:{name:'Roads and buildings',queries:['asphalt','concrete','brick wall','roof','metal','plaster','wood plank','gravel','paving'],models:['weed_plant_02','dandelion_01','grass_bermuda_01','shrub_03','nettle_plant','rock_07']},
 ground:{name:'Ground and roadside',queries:['soil','gravel','grass','forest ground','rock','sand','asphalt','mud'],models:['grass_bermuda_01','weed_plant_02','dandelion_01','shrub_03','fern_02','rock_07','rock_09','dry_branches_medium_01']}
};
export function packOptions(input={}){
 const preset=input.preset||'mixed',materials=Number(input.materials??70),models=Number(input.models??16),resolution=Number(input.resolution??1024),budgetMB=Number(input.budgetMB??2048);
 if(!PRESETS[preset]||!Number.isInteger(materials)||materials<0||materials>300||!Number.isInteger(models)||models<0||models>40||materials+models<1||![1024,2048].includes(resolution)||!Number.isFinite(budgetMB)||budgetMB<64||budgetMB>10240)throw Error('Choose 0–300 materials, 0–40 models, 1K/2K and a 64–10240 MB budget');
 return {preset,materials,models,resolution,budgetMB};
}
export function selectMaterials(catalog,queries,count,existing=new Set()){
 const used=new Set(),groups=queries.map(query=>({query,items:Object.entries(catalog).filter(([id,a])=>a.type===1&&a.dimensions?.[0]>0&&a.dimensions?.[1]>0&&!existing.has(id)).map(([id,a])=>({id,score:matchScore({name:a.name,asset_id:id,category:a.category,tags:a.tags}, {query})})).filter(x=>x.score>=60).sort((a,b)=>b.score-a.score||a.id.localeCompare(b.id))})),result=[];
 while(result.length<count){let grew=false;for(const group of groups){const item=group.items.find(x=>!used.has(x.id));if(item){result.push({provider:'Poly Haven',type:'material',assetId:item.id,category:group.query,state:'queued'});used.add(item.id);grew=true;}if(result.length===count)break;}if(!grew)break;}
 return result;
}
const taskFolder=root=>path.join(libraryRoot(root),'Resource Packs');
export async function listPacks(root){await fs.mkdir(taskFolder(root),{recursive:true});const packs=[];for(const name of await fs.readdir(taskFolder(root)))if(/^[a-f0-9-]+\.json$/.test(name))packs.push(await readJSON(path.join(taskFolder(root),name)));return packs.sort((a,b)=>b.created.localeCompare(a.created));}
export function createPackManager(root,{blender=process.env.ASSET_FORGE_BLENDER||'C:/Program Files/Blender Foundation/Blender 4.4/blender.exe'}={}){
 let running=false;const tasks=new Map();
 const save=t=>atomicJSON(path.join(taskFolder(root),t.id+'.json'),{...t,updated:now()});
 async function init(){for(const t of await listPacks(root)){if(['downloading','planning','validating'].includes(t.state)){t.state='queued';for(const i of t.items||[])if(i.state==='downloading')i.state='queued';}tasks.set(t.id,t);}void pump();}
 async function create(input){const options=packOptions(input);if([...tasks.values()].filter(t=>['queued','planning','downloading','validating','paused'].includes(t.state)).length>=5)throw Error('Five resource packs already active; finish or cancel one first');const t={schema:'asset-forge-resource-pack-v1',id:randomUUID(),name:PRESETS[options.preset].name,...options,state:'queued',created:now(),items:[],bytes:0,message:'Queued',warnings:[],provider:'Powered by Poly Haven'};tasks.set(t.id,t);await save(t);void pump();return t;}
 async function control(id,action){const t=tasks.get(id);if(!t)throw Error('Unknown resource pack');if(!['pause','resume','retry','cancel'].includes(action))throw Error('Unknown pack action');
 if(action==='pause'&&['queued','planning','downloading','validating'].includes(t.state))t.state='paused';
 if(action==='cancel'&&!['complete','complete_with_errors'].includes(t.state))t.state='cancelled';
 if(action==='resume'&&t.state==='paused')t.state='queued';
 if(action==='retry'&&['error','complete_with_errors'].includes(t.state)){for(const i of t.items)if(i.state==='error')i.state='queued';t.state='queued';delete t.error;}
 await save(t);void pump();return t;}
 async function plan(t){
 const existing=await listResources(root),catalog=await providerCatalog(root),models=await modelCatalog(root),preset=PRESETS[t.preset];
 const excluded=new Set(existing.filter(m=>m.provider==='Poly Haven').map(m=>m.asset_id));
 t.items=selectMaterials(catalog,preset.queries,t.materials,excluded);
 const preferred=preset.models.filter(id=>models[id]&&!excluded.has(id));
 const extra=Object.entries(models).filter(([id,a])=>!excluded.has(id)&&!preferred.includes(id)&&a.type===2&&a.polycount>0&&a.polycount<=120000&&(a.categories?.includes('rocks')||a.categories?.includes('ground cover'))&&!/moon|namaqualand|food|quiver|potted/.test(id+' '+a.categories.join(' '))).map(([id])=>id).sort();
 t.items.push(...[...preferred,...extra].slice(0,t.models).map(assetId=>({provider:'Poly Haven',assetId,type:'model',state:'queued'})));
 t.planned=true;if(t.items.length<t.materials+t.models)t.warnings.push('Only '+t.items.length+' new suitable catalog resources available; existing library items were skipped.');await save(t);
 }
 async function estimate(item,t){const f=await safeFetch('https://api.polyhaven.com/files/'+item.assetId,{json:true,maxBytes:8*MB}),res=t.resolution/1024+'k';
 if(item.type==='model'){const s=f.gltf?.[res]?.gltf;if(!s)throw Error('No portable glTF download');return [s,...Object.values(s.include||{})].reduce((n,x)=>n+Number(x.size||Infinity),0);}
 return Object.values({base:['Diffuse','diff'],rough:['Rough','rough'],normal:['nor_gl'],height:['Displacement','disp'],ao:['AO','ao'],metal:['Metal','Metallic','metal'],alpha:['Opacity','Alpha']}).map(keys=>keys.map(k=>f[k]?.[res]?.png||f[k]?.[res]?.jpg).find(Boolean)).filter(Boolean).reduce((n,x)=>n+Number(x.size||Infinity),0);
 }
 async function qa(t){
 const batch=t.items.filter(i=>i.state==='downloaded');for(let start=0;start<batch.length;start+=8){if(['paused','cancelled'].includes(t.state))return;
 const items=batch.slice(start,start+8),resources=[];for(const i of items)resources.push(await getResource(root,i.resource.id,i.resource.version));
 const folder=path.join(taskFolder(root),t.id),request=path.join(folder,'qa-request.json'),report=path.join(folder,'qa-report.json');await fs.mkdir(folder,{recursive:true});await fs.rm(report,{force:true});await atomicJSON(request,{resources,report});t.message='Blender checking '+(start+1)+'–'+Math.min(start+8,batch.length)+' of '+batch.length;await save(t);
 await new Promise((resolve,reject)=>{const log=[];const p=spawn(blender,['--background','--factory-startup','--disable-autoexec','--python-exit-code','1','--python',path.join(root,'scripts/resource-pack-qa.py'),'--',request],{windowsHide:true});p.stdout.on('data',b=>{log.push(b.toString());if(log.length>30)log.shift();});p.stderr.on('data',b=>{log.push(b.toString());if(log.length>30)log.shift();});const timer=setTimeout(()=>{p.kill();reject(Error('Resource validation exceeded five minutes'));},300000);p.on('error',e=>{clearTimeout(timer);reject(e);});p.on('exit',code=>{clearTimeout(timer);code===0?resolve():reject(Error('Blender resource validation failed: '+log.join('').slice(-1200)));});});
 const results=(await readJSON(report)).results;
 for(const i of items){const m=resources.find(m=>m.id===i.resource.id&&m.version===i.resource.version),result=results.find(r=>r.id===m.id&&r.version===m.version);const integrity=m.kind==='Materials'?await validateMaterial(m):await validateModel(m);
 if(!result?.passed||!integrity.passed){i.state='error';i.error=result?.error||integrity.errors.join('; ')||'No Blender validation result';continue;}
 await transaction(libraryRoot(root),async()=>{const idx=await indexLibrary(root),rec=idx.resources.find(r=>r.id===m.id),v=rec.versions.find(v=>v.version===m.version);if(rec.archived||v.review?.status==='rejected'){i.state='skipped';i.error='Resource archived/rejected during download';return;}
 v.review={status:'approved',reviewed_at:now(),review_scope:m.kind==='Materials'?'Blender decoded PBR maps, node connections and physical scale validated on test geometry; aesthetic review separate':'Blender imported glTF, decoded images, checked finite geometry/UVs and measured bounds; regional suitability and aesthetics require review',pack_id:t.id,technical_qa:result};await atomicJSON(path.join(libraryRoot(root),'index.json'),idx);i.state='complete';});
 }await atomicJSON(path.join(folder,'qa-'+start+'.json'),{results});await save(t);
 }
 }
 async function run(t){
 if(!t.planned){t.state='planning';t.message='Selecting new resources across categories';await save(t);await plan(t);}
 if(['paused','cancelled'].includes(t.state))return;t.state='downloading';await save(t);
 for(const i of t.items){if(['paused','cancelled'].includes(t.state))return;if(i.state!=='queued')continue;
 try{const existing=(await listResources(root)).find(m=>m.provider===i.provider&&m.asset_id===i.assetId&&m.resolution===t.resolution&&!m.archived&&m.status!=='rejected');
 if(existing){i.resource={id:existing.id,version:existing.version};i.state=existing.approved?'complete':'downloaded';await save(t);continue;}
 const estimated=await estimate(i,t);if(estimated>t.budgetMB*MB-t.bytes){i.state='skipped';i.error='Pack download budget reached';await save(t);continue;}
 // Reserve before downloading: crashes/retries cannot silently exceed the configured budget.
 t.bytes+=estimated;i.reservedBytes=(i.reservedBytes||0)+estimated;i.state='downloading';await save(t);
 const progress=async message=>{t.message=message;await save(t);};
 const m=i.type==='material'?await acquireMaterial(root,i.assetId,t.resolution,{progress}):await acquireModel(root,i.assetId,t.resolution,{progress,maxBytes:estimated});
 i.resource={id:m.id,version:m.version};i.state='downloaded';delete i.error;
 }catch(e){i.state='error';i.error=e.message;}await save(t);
 }
 if(['paused','cancelled'].includes(t.state))return;t.state='validating';await save(t);await qa(t);if(['paused','cancelled'].includes(t.state))return;
 t.state=t.items.some(i=>['error','skipped'].includes(i.state))?'complete_with_errors':'complete';t.message=t.items.filter(i=>i.state==='complete').length+' resources validated and ready';await save(t);
 }
 async function pump(){if(running)return;running=true;try{let t;while((t=[...tasks.values()].find(t=>t.state==='queued'))){try{await run(t);}catch(e){if(!['paused','cancelled'].includes(t.state)){t.state='error';t.error=e.message;await save(t);}}}}finally{running=false;}}
 return {init,create,control,list:()=>[...tasks.values()].sort((a,b)=>b.created.localeCompare(a.created))};
}
