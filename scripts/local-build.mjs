import {createHash} from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import {LOCAL_PRESETS,validateLocalOptions} from './local-options.mjs';
import {exportFiles} from './export-names.mjs';
export async function prepareLocal(j,c){
 try{
  j.localOptions=validateLocalOptions(j.localOptions);
  const o=j.localOptions,p=LOCAL_PRESETS[o.kind];
  await c.stage(j,'planning','Preparing a local preset. No AI or downloads.');
  j.plan={title:j.prompt,summary:p.description,style:'Original procedural geometry and portable PBR colors.',
   assumptions:['The job name is a label; geometry follows the controls.','Dimensions are in meters.'],
   questions:[],references:[],palette:[{name:'Primary color',hex:o.color,material:'Original solid PBR'}],
   components:[p.label,o.size+' meter size',o.count+' sample(s)','Seed '+o.seed],
   build_steps:['Load the versioned local preset and validated parameters.','Generate geometry and portable PBR materials in Blender.','Export Blender and GLB files.','Run technical QA, then wait for human appearance review.'],
   deliverables:['Blender source','GLB model','Repeatable local recipe'],
   limitations:['Starter assets, not photorealistic scans.','No external textures, interiors, LODs or animated foliage.','Material samples are solid PBR swatches, not baked texture maps.'],
   ready_for_build:true};
  await c.pack(j);await c.stage(j,'plan_ready','Local plan ready. Review the settings, then build in Blender.');
 }catch(e){await c.stage(j,'error',e.message);}
}
export async function buildLocal(j,c){
 const options=validateLocalOptions(j.localOptions),pub=path.join(c.PUBLIC,j.id),names=exportFiles(j);
 await fs.mkdir(pub,{recursive:true});
 const builderBytes=await fs.readFile(path.join(c.ROOT,'scripts/local-builder.py'));
 const recipe={schema:'asset-forge-local-v1',builderVersion:1,options,aiUsed:false,provenance:{source:'scripts/local-builder.py',sha256:createHash('sha256').update(builderBytes).digest('hex'),origin:'Existing Asset Forge procedural builder',externalAssets:[],license:'Project source terms; no third-party assets introduced'},qualityTarget:j.qualityTarget};
 await fs.writeFile(path.join(pub,'local-recipe.json'),JSON.stringify(recipe,null,2));
 const config=path.join(c.dir(j.id),'local-build.json');
 await fs.writeFile(config,JSON.stringify({...recipe,blend:path.join(pub,names.blend),glb:path.join(pub,names.glb)}));
 await c.stage(j,'building','Running the local '+options.kind+' preset in Blender. No AI request.');
 await c.processRun(j,c.BLENDER,['--background','--factory-startup','--python-exit-code','1','--python',path.join(c.ROOT,'scripts/local-builder.py'),'--',config],'','blender-local',5*60*1000);
 await c.publishExports(j,path.join(pub,names.blend),path.join(pub,names.glb));
 j.artifacts.localRecipe='/generated/jobs/'+j.id+'/local-recipe.json';
 j.buildNotes=['Built locally from preset version 1. Same settings and seed reproduce the design.','Technical validation does not approve appearance.'];
 await c.stage(j,'complete','Local preset exported for review.');
}
