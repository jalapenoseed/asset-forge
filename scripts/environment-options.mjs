export const LIGHTING = {
  daylight: {label:'Clear daylight',sunElevation:48,sunAzimuth:135,sunEnergy:3,skyStrength:.45,color:'#fff1dc',background:'#9cbbd0'},
  golden: {label:'Golden hour',sunElevation:12,sunAzimuth:245,sunEnergy:2.2,skyStrength:.28,color:'#ffd09a',background:'#b8a396'},
  overcast: {label:'Soft overcast',sunElevation:55,sunAzimuth:135,sunEnergy:.45,skyStrength:.65,color:'#e1ebff',background:'#a5b1ba'},
  moonlight: {label:'Moonlight',sunElevation:28,sunAzimuth:210,sunEnergy:.16,skyStrength:.055,color:'#a4bcff',background:'#172337'}
};
export const PROFILES = {
  mobile:{trees:180,instances:180,triangles:100000},
  balanced:{trees:700,instances:500,triangles:300000},
  high:{trees:1600,instances:1000,triangles:650000}
};
function number(v,f,min,max,name){const n=v===undefined?f:Number(v);if(v===null||v===''||!Number.isFinite(n)||n<min||n>max)throw Error(name+' must be between '+min+' and '+max);return n;}
function choice(v,f,values,name){v=v??f;if(!values.includes(v))throw Error('Invalid '+name);return v;}
export function validateEnvironment(o={}){
  if(!o||typeof o!=='object'||Array.isArray(o))throw Error('Invalid environment options');
  const lighting=choice(o.lighting,'daylight',Object.keys(LIGHTING),'lighting preset');
  const profile=choice(o.profile,'mobile',Object.keys(PROFILES),'performance profile');
  const seed=number(o.seed,1935,0,2147483647,'Seed');if(!Number.isInteger(seed))throw Error('Seed must be an integer');
  return {version:1,lighting,profile,seed,density:number(o.density,1,0,2,'Density'),maxSlope:number(o.maxSlope,30,0,60,'Maximum slope'),sunAzimuth:number(o.sunAzimuth,LIGHTING[lighting].sunAzimuth,0,360,'Sun direction'),exposure:number(o.exposure,0,-3,3,'Exposure')};
}
export function validateProcedural(o={}){
  return {...validateEnvironment(o),biome:choice(o.biome,'meadow',['meadow','woodland','rocky'],'biome'),sizeMeters:number(o.sizeMeters,200,50,1000,'Scene width'),relief:number(o.relief,12,0,100,'Terrain relief'),trail:o.trail!==false};
}
export function environmentRecipe(options){const o=validateEnvironment(options);return {...o,...LIGHTING[o.lighting],sunAzimuth:o.sunAzimuth,budgets:PROFILES[o.profile],lightingExport:'Blender world and sun; GLB geometry plus environment-recipe.json for runtime lighting.'};}
export function makeProceduralMap(options){
  const o=validateProcedural(options),size=65,w=o.sizeMeters,grid=[];
  const phase=(o.seed%10007)/10007*Math.PI*2;
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    const u=x/(size-1),v=y/(size-1);
    grid.push(o.relief*(.48*Math.sin(u*5+phase)*Math.cos(v*4-phase)+.18*Math.sin(u*13+v*9+phase)+.08*Math.cos(v*27-u*19)));
  }
  const ring=[[-w/2,-w/2],[w/2,-w/2],[w/2,w/2],[-w/2,w/2]];
  const landcover=o.biome==='woodland'?[{id:'generated-woodland',kind:'wood',p:ring}]:o.biome==='rocky'?[{id:'generated-rock',kind:'bare_rock',p:ring}]:[{id:'generated-meadow',kind:'meadow',p:ring},{id:'generated-copse',kind:'wood',p:[[-w*.45,w*.12],[-w*.12,w*.12],[-w*.12,w*.45],[-w*.45,w*.45]]}];
  const points=Array.from({length:17},(_,i)=>[-w/2+i*w/16,Math.sin(i/16*5+phase)*w*.12]);
  return {schema:'asset-forge-procedural-terrain-v1',procedural:true,width:w,depth:w,place:o.biome+' environment',bbox:null,options:{vegetation:o.density>0},elevation:{size,grid,datum:Math.min(...grid)},landcover,trees:[],buildings:[],waters:[],roads:o.trail?[{id:'generated-trail',name:'Inferred walking trail',kind:'path',width:2.5,segments:points.slice(1).map((p,i)=>[points[i],p])}]:[],sources:{generator:{name:'Asset Forge seeded terrain',seed:o.seed,geographic:false}},warnings:['Synthetic landscape; not surveyed geography.']};
}
