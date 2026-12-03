import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';

const hash=data=>createHash('sha256').update(data).digest('hex');
async function optional(file){try{return await fs.readFile(file);}catch(e){if(e.code==='ENOENT')return null;throw e;}}
async function atomic(file,data){const temp=file+'.housing-tmp';await fs.writeFile(temp,data);await fs.rename(temp,file);}
function parsePlacements(text){const match=text.match(/^\s*window\.PAGOSA_BUILDINGS\s*=([\s\S]*?);?\s*$/);if(!match)throw Error('Unrecognized game building data; no files changed.');return JSON.parse(match[1].replace(/;\s*$/,''));}
function validatePlacements(data){
 if(!Array.isArray(data.buildings)||!data.buildings.length||data.buildings.length>30000)throw Error('Invalid placement count.');
 const ids=new Set();for(const b of data.buildings){
  if(b.id==null||ids.has(String(b.id)))throw Error('Missing or repeated building ID.');ids.add(String(b.id));
  if(!Array.isArray(b.p)||b.p.length<3||b.p.some(p=>!Array.isArray(p)||p.length!==2||!p.every(Number.isFinite)))throw Error('Invalid footprint: '+b.id);
  if(!Number.isFinite(b.h)||b.h<2||b.h>80)throw Error('Invalid height: '+b.id);
  if(b.replaceable&&(!b.frame||!['x','z','width','depth','rotation'].every(k=>Number.isFinite(b.frame[k]))||b.frame.width<=0||b.frame.depth<=0))throw Error('Invalid building alignment: '+b.id);
 }
}
export async function installCity(job,c){
 if(job.mode!=='buildings'||job.state!=='complete')throw Error('Finish a housing build before installing it.');
 const target=c.gameRoot||process.env.ASSET_FORGE_SKYDANCER_WEB;
 if(!target)throw Error('Set ASSET_FORGE_SKYDANCER_WEB to the target game checkout.');
 const game=path.resolve(target);
 const pub=path.join(c.PUBLIC,job.id),manifestBytes=await fs.readFile(path.join(pub,'pagosa_manifest.json'));
 const manifest=JSON.parse(manifestBytes),placements=JSON.parse(await fs.readFile(path.join(pub,'pagosa_placements.json'),'utf8'));
 validatePlacements(placements);
 if(!manifest.assets?.length||manifest.validation?.failed!==0)throw Error('Housing manifest has not passed validation.');
 const sourcePath=path.join(game,'src/pagosa-buildings.js'),indexPath=path.join(game,'index.html'),assetRoot=path.join(game,'assets/pagosa'),manifestPath=path.join(assetRoot,'pagosa_manifest.json');
 const buildScript=await fs.readFile(path.join(game,'build.py'),'utf8'),spawner=await fs.readFile(path.join(game,'src/pagosa-spawner.js'),'utf8');
 if(!buildScript.includes('--output')||!spawner.includes('PagosaBuildingSpawner'))throw Error('The Skydancer housing adapter must be installed first.');
 const previousSource=await fs.readFile(sourcePath),previousIndex=await fs.readFile(indexPath),previousManifest=await optional(manifestPath);
 const oldData=parsePlacements(previousSource.toString()),oldManifest=previousManifest?JSON.parse(previousManifest):{assets:[]};
 const models=new Map(),files=new Map();
 for(const a of manifest.assets){
  if(!/^[a-z0-9_]+$/.test(a.id)||models.has(a.id))throw Error('Invalid or repeated model ID.');models.set(a.id,a);
  for(const level of ['Hero','Game','Background']){
   const filename=a.lods?.[level];if(typeof filename!=='string'||!new RegExp('^[a-z0-9_]+_'+level+'\\.glb$').test(filename))throw Error('Invalid model filename.');
   const data=await fs.readFile(path.join(pub,filename));
   if(data.length<20||data.toString('ascii',0,4)!=='glTF'||data.readUInt32LE(4)!==2||data.readUInt32LE(8)!==data.length||hash(data)!==a.hashes?.[level])throw Error('Model failed integrity check: '+filename);
   files.set(filename,data);
  }
 }
 for(const b of placements.buildings)if(b.replaceable&&!models.has(b.asset))throw Error('Placement references missing model: '+b.asset);
 const digest=hash(Buffer.concat([manifestBytes,Buffer.from(JSON.stringify(placements))])).slice(0,16),revision=job.id+'-'+digest;
 const batchDir=path.join(assetRoot,'batches',revision);await fs.mkdir(batchDir,{recursive:true});
 // Batches are immutable. References switch only after every file is verified.
 for(const [filename,data] of files){const dest=path.join(batchDir,filename),existing=await optional(dest);if(existing){if(hash(existing)!==hash(data))throw Error('Installed batch was modified: '+filename);}else await atomic(dest,data);}
 for(const filename of ['pagosa_buildings.geojson','pagosa_placements.json','pagosa_manifest.json','pagosa_parcels.geojson']){const data=await optional(path.join(pub,filename));if(data)await atomic(path.join(batchDir,filename),data);}
 const mergedBuildings=new Map((oldData.buildings||[]).map(b=>[String(b.id),b]));for(const b of placements.buildings)mergedBuildings.set(String(b.id),{...b,batch:revision});
 const mergedAssets=new Map((oldManifest.assets||[]).map(a=>[a.id,a]));
 for(const a of manifest.assets)mergedAssets.set(a.id,{...a,lods:Object.fromEntries(Object.entries(a.lods).map(([level,file])=>[level,'batches/'+revision+'/'+file]))});
 const previousBatches=oldData.batches||[];const batches=[...previousBatches.filter(b=>b.revision!==revision),{jobId:job.id,revision,bbox:placements.bbox,count:placements.count,source:placements.source,attribution:placements.attribution,sourceDate:placements.sourceDate}];
 const nextData={...oldData,...placements,count:mergedBuildings.size,buildings:[...mergedBuildings.values()],batches};
 const nextManifest={...oldManifest,...manifest,assets:[...mergedAssets.values()],installedJob:job.id,revision,batches};
 const stamp=new Date().toISOString().replace(/[:.]/g,'-'),backup=path.join(game,'housing-backups',stamp+'-'+job.id);await fs.mkdir(backup,{recursive:true});
 await fs.writeFile(path.join(backup,'pagosa-buildings.js'),previousSource);await fs.writeFile(path.join(backup,'index.html'),previousIndex);if(previousManifest)await fs.writeFile(path.join(backup,'pagosa_manifest.json'),previousManifest);
 const stagedIndex=path.join(game,'.housing-'+revision+'.html');let committed=false;
 try{
  await atomic(sourcePath,'window.PAGOSA_BUILDINGS='+JSON.stringify(nextData).replace(/</g,'\\u003c')+';\n');
  await c.processRun(job,process.env.ASSET_FORGE_PYTHON||'python',[path.join(game,'build.py'),'--output',stagedIndex],'','install-skydancer',120000);
  const html=await fs.readFile(stagedIndex,'utf8');if(!html.includes('PagosaBuildingSpawner')||!html.includes(revision)||html.includes('@@GAME_JS@@'))throw Error('Rebuilt game did not contain this housing batch.');
  await atomic(manifestPath,JSON.stringify(nextManifest,null,2));await fs.rename(stagedIndex,indexPath);committed=true;
  const receipt={state:'complete',jobId:job.id,revision,installedAt:new Date().toISOString(),models:manifest.assets.length,importedFootprints:placements.count,totalFootprints:mergedBuildings.size,backup,gameUrl:'http://localhost:8089/'};
  await atomic(path.join(assetRoot,'installation.json'),JSON.stringify(receipt,null,2));return receipt;
 }catch(e){
  if(!committed){await atomic(sourcePath,previousSource);await atomic(indexPath,previousIndex);if(previousManifest)await atomic(manifestPath,previousManifest);else await fs.rm(manifestPath,{force:true});}
  throw e;
 }finally{await fs.rm(stagedIndex,{force:true});}
}
