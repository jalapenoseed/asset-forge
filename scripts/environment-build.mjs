import fs from 'node:fs/promises';
import path from 'node:path';
import {validateProcedural,makeProceduralMap,environmentRecipe} from './environment-options.mjs';
import {prepareMaterialPack} from './materials.mjs';
import {exportFiles} from './export-names.mjs';
export async function prepareProcedural(j,c){
 try{
  const o=validateProcedural(j.environmentOptions);j.environmentOptions=o;
  await c.stage(j,'planning','Preparing seeded terrain and resolving reusable materials…');
  const pub=path.join(c.PUBLIC,j.id);await fs.mkdir(pub,{recursive:true});
  const map=makeProceduralMap(o);await fs.writeFile(path.join(pub,'map-data.json'),JSON.stringify(map));
  const pack=await prepareMaterialPack(j,c,map);
  j.plan={title:j.prompt,summary:'Generate a '+o.sizeMeters+' m '+o.biome+' landscape from seed '+o.seed+'.',style:'Cached PBR surfaces, bounded foliage and ground detail, '+o.lighting+' lighting.',assumptions:['This preset creates synthetic terrain. The request is a job label; geometry follows the controls.','Species and placement are artistic approximations.'],questions:[],references:[],palette:[{name:'Ground',hex:'#727C42',material:'Cached ground PBR'},{name:'Stone',hex:'#858276',material:'Rock'}],components:['Seeded rolling terrain',o.trail?'Terrain-following walking trail':'Open terrain','Slope-aware vegetation and ground detail',o.profile+' performance budget'],build_steps:['Create deterministic terrain.','Reuse approved materials and models.','Exclude steep slopes and trail corridors from scattering.','Save Blender lighting and a portable lighting recipe.','Export and run existing technical QA.'],deliverables:['Blender scene and GLB','Environment recipe and scatter report','Pinned resource and attribution manifests'],limitations:['No surveyed geography, animated wind, runtime LOD or streaming.','Blender sky is not embedded in GLB; the viewer applies the companion recipe.','Procedural fallback grass and rocks are original approximations, not scans.',...pack.warnings],ready_for_build:true};
  await c.pack(j);await c.stage(j,'plan_ready','Environment plan ready. Review, then build.');
 }catch(e){await c.stage(j,'error',e.message);}
}
export async function buildProcedural(j,c){
 const pub=path.join(c.PUBLIC,j.id),names=exportFiles(j),recipe=path.join(c.dir(j.id),'environment-build.json');
 const environment=environmentRecipe(j.environmentOptions);
 await fs.writeFile(recipe,JSON.stringify({source:path.join(pub,'map-data.json'),blend:path.join(pub,names.blend),glb:path.join(pub,names.glb),materials:path.join(pub,'material-pack.json'),quality:'detailed',environment}));
 await c.stage(j,'building','Building terrain, reusable scenery and lighting…');
 await c.processRun(j,c.BLENDER,['--background','--factory-startup','--python-exit-code','1','--python',path.join(c.ROOT,'scripts/map-builder.py'),'--',recipe],'','blender-environment',10*60*1000);
 const b=await fs.readFile(path.join(pub,names.glb));if(b.subarray(0,4).toString()!=='glTF')throw Error('Invalid environment GLB');
 await c.publishExports(j,path.join(pub,names.blend),path.join(pub,names.glb));
 j.artifacts.environment='/generated/jobs/'+j.id+'/environment-recipe.json';j.artifacts.buildReport='/generated/jobs/'+j.id+'/map-build-report.json';
 j.buildNotes=['Lighting is stored in Blender and environment-recipe.json. Source licenses remain in material-pack.json. Actual scatter counts and fallback use are in the detail report.'];
 await c.stage(j,'complete','Environment exported for appearance review.');
}
