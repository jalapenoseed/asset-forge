import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {gameRoot} from './surface-build.mjs';
const hash=b=>createHash('sha256').update(b).digest('hex');
async function optional(p){try{return await fs.readFile(p);}catch(e){if(e.code==='ENOENT')return null;throw e;}}
async function atomic(p,b){
 const temp=p+'.surface-tmp';await fs.writeFile(temp,b);
 for(let attempt=0;attempt<5;attempt++)try{await fs.rename(temp,p);return;}catch(e){if(!['EPERM','EBUSY'].includes(e.code))throw e;await new Promise(r=>setTimeout(r,100*(attempt+1)));}
 // Windows editors/AV can hold an existing file without delete sharing. The original
 // source is already backed up; an ordinary permitted write preserves those handles.
 await fs.copyFile(temp,p);await fs.rm(temp,{force:true});
}
export async function installSurfaces(job,c){
 const game=c.gameRoot||gameRoot(),pub=path.join(c.PUBLIC,job.id),forge=path.resolve(c.PUBLIC,'../../..');
 const manifest=JSON.parse(await fs.readFile(path.join(pub,'surface_manifest.json'),'utf8')),bytes=await fs.readFile(path.join(pub,'pagosa_surfaces.json')),data=JSON.parse(bytes);
 if(job.state!=='complete'||manifest.assets?.length!==18||manifest.validation?.failed!==0||hash(bytes)!==manifest.dataHash)throw Error('Landscape batch has not passed integrity validation.');
 for(const array of [data.roads,data.lakes,data.rivers])for(const f of array)if(!Array.isArray(f.p)||f.p.length<2||f.p.some(p=>p.length!==2||!p.every(Number.isFinite)))throw Error('Invalid geographic geometry.');
 if(data.lakes.some(l=>!Number.isFinite(l.level)||l.level<0||l.level>3000))throw Error('Invalid lake level.');
 const revision=job.id+'-'+hash(bytes).slice(0,12);data.revision=revision;
 const assetDir=path.join(game,'assets/pagosa/landscape-batches',revision);await fs.mkdir(assetDir,{recursive:true});
 for(const a of manifest.assets)for(const level of ['Hero','Game','Background']){
  const file=a.lods[level];if(!/^[a-z0-9_]+_(Hero|Game|Background)\.glb$/.test(file))throw Error('Invalid model path');const b=await fs.readFile(path.join(pub,file));if(hash(b)!==a.hashes[level])throw Error('Model integrity check failed: '+file);const existing=await optional(path.join(assetDir,file));if(existing&&hash(existing)!==hash(b))throw Error('Installed asset was modified: '+file);if(!existing)await atomic(path.join(assetDir,file),b);
 }
 const worldPath=path.join(game,'src/pagosa-world.js'),buildPath=path.join(game,'build.py'),indexPath=path.join(game,'index.html'),dataPath=path.join(game,'src/pagosa-surface-data.js'),renderPath=path.join(game,'src/pagosa-surfaces.js');
 const originals=new Map();for(const p of [worldPath,buildPath,indexPath,dataPath,renderPath])originals.set(p,await optional(p));
 let world=originals.get(worldPath)?.toString(),build=originals.get(buildPath)?.toString();if(!world?.includes('const MAPDATA=')||!build?.includes('--output'))throw Error('Skydancer geographic adapter is unavailable.');
 const kernel=await fs.readFile(path.join(forge,'scripts/surface-adapter/lake-kernel.js'),'utf8'),renderer=await fs.readFile(path.join(forge,'scripts/surface-adapter/pagosa-surfaces.js'),'utf8');
 // The airport safety region takes precedence over inferred lake geometry.
 const airportX=(-107.022+107.1588710677572)*88484.95369448139+15,airportZ=(37.4673844771829-37.288)*111320;
 const lakes=data.lakes.filter(l=>!l.p.some(p=>Math.max(Math.abs(p[0]-airportX)-85,Math.abs(p[1]-airportZ)-810)<180));
 const kernelBlock='// SURFACE_LAKE_KERNEL_BEGIN\nconst PAGOSA_LAKE_BEDS='+JSON.stringify(lakes)+';\n'+kernel+'\n// SURFACE_LAKE_KERNEL_END\n';
 if(world.includes('// SURFACE_LAKE_KERNEL_BEGIN'))world=world.replace(/\/\/ SURFACE_LAKE_KERNEL_BEGIN[\s\S]*?\/\/ SURFACE_LAKE_KERNEL_END\n/,kernelBlock);
 else{
  if(!world.includes('const WORLD =')||!world.includes('return h+(poiH[POI_N-1]-h)*airfieldBlend;'))throw Error('Terrain integration anchors changed; map was not modified.');
  world=world.replace('const WORLD =',kernelBlock+'const WORLD =');
  world=world.replace('return h+(poiH[POI_N-1]-h)*airfieldBlend;','const lakeAdjusted=launchClearance(x,z)>180?lakeBedHeight(x,z,h):h;\n return lakeAdjusted+(poiH[POI_N-1]-lakeAdjusted)*airfieldBlend;');
  world=world.replace('let natureGroup=null;','let surfaceLayer=null;\nlet natureGroup=null;');
  world=world.replace('for(const road of MAPDATA.roads){','if(!surfaceLayer)for(const road of MAPDATA.roads){');
  world=world.replace('natureGroup.add(mergeWorldMeshes(roadMeshes,roadMat));natureGroup.add(mergeWorldMeshes(trackMeshes,trackMat));','if(!surfaceLayer){natureGroup.add(mergeWorldMeshes(roadMeshes,roadMat));natureGroup.add(mergeWorldMeshes(trackMeshes,trackMat));}');
  world=world.replace('for(const lake of MAPDATA.lakes){','if(!surfaceLayer)for(const lake of MAPDATA.lakes){');
  world=world.replace('if(launchClearance(xx,zz)<45)continue;','if(launchClearance(xx,zz)<45||surfaceLayer?.excludesTree(xx,zz))continue;');
  world=world.replace('launchClearance(x,z)>45)forestPositions','launchClearance(x,z)>45&&!surfaceLayer?.excludesTree(x,z))forestPositions');
  world=world.replace('if(!sceneryReady){buildNature();','if(!sceneryReady){surfaceLayer=window.createPagosaSurfaces(THREE,scene,window.PAGOSA_SURFACES,(x,z)=>groundHeight(x-ORIGIN_X,z-ORIGIN_Z),launchClearance);buildNature();');
  world=world.replace('initTerrainWorker();ready=true;','surfaceLayer?.update(ORIGIN_X,ORIGIN_Z,true);initTerrainWorker();ready=true;');
  world=world.replace('if(housingSpawner)housingSpawner.update(px,pz);','if(housingSpawner)housingSpawner.update(px,pz);\n if(surfaceLayer)surfaceLayer.update(px,pz);');
  world=world.replace('get housingStats(){','get surfaceStats(){return surfaceLayer?.stats;},\n get housingStats(){');
 }
 if(!build.includes("'pagosa-surface-data.js'"))build=build.replace("'pagosa-world.js'","'pagosa-surface-data.js', 'pagosa-surfaces.js', 'pagosa-world.js'");
 const stamp=new Date().toISOString().replace(/[:.]/g,'-'),backup=path.join(game,'landscape-backups',stamp+'-'+job.id);await fs.mkdir(backup,{recursive:true});for(const [p,b] of originals)if(b)await fs.writeFile(path.join(backup,path.basename(p)),b);
 const staged=path.join(game,'.landscape-'+revision+'.html');let committed=false;
 try{
  await atomic(worldPath,world);await atomic(buildPath,build);await atomic(dataPath,'window.PAGOSA_SURFACES='+JSON.stringify(data).replace(/</g,'\\u003c')+';\n');await atomic(renderPath,renderer);
  await c.processRun(job,process.env.ASSET_FORGE_PYTHON||'python',[buildPath,'--output',staged],'','install-landscape',120000);
  const html=await fs.readFile(staged,'utf8');if(!html.includes(revision)||!html.includes('createPagosaSurfaces')||html.includes('@@GAME_JS@@'))throw Error('Landscape build validation failed.');
  await atomic(path.join(assetDir,'surface_manifest.json'),JSON.stringify(manifest,null,2));await atomic(path.join(assetDir,'pagosa_surfaces.json'),bytes);await fs.rename(staged,indexPath);committed=true;
  const receipt={state:'complete',revision,installedAt:new Date().toISOString(),models:18,exports:54,...manifest.geography,backup,gameUrl:'http://localhost:8089/'};await atomic(path.join(assetDir,'installation.json'),JSON.stringify(receipt,null,2));return receipt;
 }catch(e){if(!committed)for(const [p,b] of originals){if(b)await atomic(p,b);else await fs.rm(p,{force:true});}throw e;
 }finally{await fs.rm(staged,{force:true});}
}
