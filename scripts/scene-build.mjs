import fs from 'node:fs/promises';
import path from 'node:path';
import {exportFiles} from './export-names.mjs';

import {environmentRecipe} from './environment-options.mjs';
const number={type:'number'},string={type:'string'},boolean={type:'boolean'};
const object=properties=>({type:'object',properties,required:Object.keys(properties),additionalProperties:false});
const list=(items,max=40)=>({type:'array',items,maxItems:max});
export const recipeSchema=object({
 title:string,width:number,depth:number,seed:number,creek_x:number,
 buildings:list(object({name:string,kind:{type:'string',enum:['house','cottage','barn','hangar','workshop','office','shed','silo']},x:number,y:number,width:number,depth:number,height:number,roof:number,color:string,floors:number,door:number,heading:number,interior:boolean}),32),
 aircraft:list(object({name:string,x:number,y:number,span:number,color:string}),6),
 fields:list(object({name:string,kind:{type:'string',enum:['crop','pasture','orchard','airstrip','apron']},x:number,y:number,width:number,depth:number}),12),
 paths:list(object({name:string,width:number,points:list(list(number,2),14)}),10),
 props:list(object({name:string,kind:{type:'string',enum:['pickup','car','tractor','wagon','tent','fuel','bench','hay','crate']},x:number,y:number}),32),
 groves:list(object({name:string,x:number,y:number,width:number,depth:number,count:number,height:number}),8)
});
export function isEnvironment(job){
 return job.mode==='new'&&job.plan?.components?.length>=10&&/\benvironment\b|\blandscape\b|\bsettlement\b/i.test(job.plan.summary||'')&&/\brural\b|\bfarm\b|\bbarn\b|\bairfield\b/i.test((job.prompt||'')+' '+(job.plan.summary||''));
}
function validate(r){
 if(!Number.isFinite(r.width)||!Number.isFinite(r.depth)||r.width<=0||r.depth<=0||r.width>20000||r.depth>20000)throw Error('Scene dimensions are invalid.');
 for(const b of r.buildings||[]){
  if(![b.x,b.y,b.width,b.depth,b.height].every(Number.isFinite)||Math.min(b.width,b.depth,b.height)<=0)throw Error('Building dimensions are invalid: '+b.name);
  if(!/^#[0-9a-f]{6}$/i.test(b.color))throw Error('Building palette color is invalid: '+b.name);
 }
 for(const g of r.groves||[])if(g.count<0||g.count>120)throw Error('Grove count is outside the preview budget.');
 for(const p of r.paths||[])if(p.points.some(v=>v.length!==2||!v.every(Number.isFinite)))throw Error('Path coordinates must be pairs.');
}
export async function buildEnvironment(j,c){
 const names=exportFiles(j),pub=path.join(c.PUBLIC,j.id),recipePath=path.join(c.dir(j.id),'scene-layout.json');
 await fs.mkdir(pub,{recursive:true});
 let recipe;
 try{recipe=JSON.parse(await fs.readFile(recipePath,'utf8'))}catch(e){if(e.code!=='ENOENT')throw e}
 if(!recipe){
  await c.stage(j,'generating','Preparing the scene layout for five bounded Blender stages…');
  const context={title:j.plan.title,summary:j.plan.summary,palette:j.plan.palette,components:j.plan.components};
  const prompt='Translate this reviewed rural environment plan into a COMPACT scene recipe for the supplied schema. Return JSON only, no Python, no prose, no web research. This is the first-pass preview layout, not a final detailed environment. Keep the specified overall dimensions, all main building footprints and positions, landing strip, fields, roads, creek, two planes, farm props and orchard. House wall height excludes roof height. Building heading is degrees around Z; default front door faces south, use 180 for north-facing hangars. Use the supplied palette hex values. Keep at most 20 buildings, 2 aircraft, 8 fields, 6 paths of at most 8 XY points, 20 prop clusters and 4 groves. Avoid planning or verifying new features; only translate provided coordinates. Generic preview geometry will be expanded locally by a Blender toolkit, with detailed finishing deferred.\n'+JSON.stringify(context);
  recipe=await c.ask(j,prompt,recipeSchema,'scene-layout');
 }
 validate(recipe);
 recipe.environment=environmentRecipe(j.environmentOptions);
 recipe.output_blend=path.join(pub,names.blend);recipe.output_glb=path.join(pub,names.glb);recipe.material_pack=path.join(pub,'material-pack.json');
 await fs.writeFile(recipePath,JSON.stringify(recipe,null,2));
 j.exportBaseName=names.stem;j.exportFiles={blend:names.blend,glb:names.glb};
 j.buildNotes=['Staged first-pass environment: site layout, open-entry building shells, simple furnished interiors, airfield, generic preview aircraft and props, and vegetation.','Full terrain relief, historically detailed hero assets, weathering, final texture atlases, navigation, collision, streaming, and interactive doors remain later passes.'];
 j.sceneBuild=true;j.totalStages=5;j.canRetryBuild=true;
 let first=Math.max(0,Math.min(5,j.completedStages||0));
 if(first){try{await fs.copyFile(path.join(c.dir(j.id),'checkpoint-'+String(first).padStart(2,'0')+'.blend'),recipe.output_blend)}catch(e){if(e.code!=='ENOENT')throw e;first=0;j.completedStages=0}}
 const labels=['Site, fields, paths and creek','Farm buildings, houses and interiors','Hangars, airfield and preview aircraft','Props, vehicles, orchard and hedgerows','Review cameras, lighting and final export'];
 for(let i=first;i<5;i++){
  j.buildStage=i+1;j.buildStageLabel='Stage '+(i+1)+'/5: '+labels[i];
  await c.stage(j,'building',j.buildStageLabel);
  await c.processRun(j,c.BLENDER,['--background','--factory-startup','--python-exit-code','1','--python',path.join(c.ROOT,'scripts/scene-builder.py'),'--',recipePath,String(i)],'','blender-stage-'+(i+1),5*60*1000);
  const data=await fs.readFile(recipe.output_glb);
  if(data.subarray(0,4).toString()!=='glTF')throw Error('Stage '+(i+1)+' did not export a valid GLB.');
  const stageBlend=recipe.output_blend.replace(/\.blend$/,'.stage-'+(i+1)+'.blend');
  await fs.copyFile(stageBlend,recipe.output_blend);
  await fs.copyFile(stageBlend,path.join(c.dir(j.id),'checkpoint-'+String(i+1).padStart(2,'0')+'.blend'));
  await fs.unlink(stageBlend);
  j.completedStages=i+1;j.previewAvailable=true;j.previewRevision=i+1;
  await c.publishExports(j,recipe.output_blend,recipe.output_glb);await c.save(j);
 }
 j.artifacts.environment='/generated/jobs/'+j.id+'/environment-recipe.json';
 await c.stage(j,'complete','First-pass environment ready. All five stages exported; see Build notes for remaining detail work.');
}
