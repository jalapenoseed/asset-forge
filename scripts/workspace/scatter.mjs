// Pure, shared recipe validation and deterministic placement; no browser or AI.
export const SCATTER_VERSION=1;
export const MAX_SCATTER_INSTANCES=16000;
export const MAX_SCATTER_TRIANGLES=900000;
const finite=(v,min,max,name)=>{if(typeof v!=='number'||!Number.isFinite(v)||v<min||v>max)throw Error(name+' must be '+min+'–'+max);return v;};
export function scatterOptions(input={}){
 if(!input||typeof input!=='object'||Array.isArray(input))throw Error('Invalid scatter recipe');
 const allowed=['version','type','width','depth','density','height','spread','variation','patchiness','offset','seed','region','stamps'];
 if(Object.keys(input).some(k=>!allowed.includes(k)))throw Error('Unknown scatter option');
 const type=input.type??'grass';if(!['grass','rocks'].includes(type))throw Error('Choose grass or rocks');
 if((input.version??1)!==1)throw Error('Unsupported scatter recipe version');
 const r={version:1,type,width:finite(input.width??12,1,100,'Patch width'),depth:finite(input.depth??12,1,100,'Patch depth'),
 density:finite(input.density??(type==='grass'?8:.15),0,60,'Density'),height:finite(input.height??(type==='grass'?.45:1),.05,5,'Height'),
 spread:finite(input.spread??1,.2,3,'Spread'),variation:finite(input.variation??.3,0,.8,'Variation'),
 patchiness:finite(input.patchiness??.25,0,1,'Patchiness'),offset:finite(input.offset??0,-2,2,'Ground offset'),
 seed:finite(input.seed??1935,0,2147483647,'Seed'),region:input.region??'rectangle',stamps:[]};
 if(!Number.isInteger(r.seed))throw Error('Seed must be an integer');
 if(!['rectangle','paint'].includes(r.region))throw Error('Unknown scatter region');
 if(input.stamps!==undefined&&(!Array.isArray(input.stamps)||input.stamps.length>128))throw Error('Paint supports up to 128 strokes');
 r.stamps=(input.stamps||[]).map(s=>{if(!s||Object.keys(s).some(k=>!['x','z','radius','erase'].includes(k))||typeof s.erase!=='boolean')throw Error('Invalid paint stroke');return {x:finite(s.x,-50,50,'Paint X'),z:finite(s.z,-50,50,'Paint Z'),radius:finite(s.radius,.25,10,'Brush radius'),erase:s.erase};});
 return r;
}
function random(seed,index,channel){let x=(seed^Math.imul(index+1,0x9e3779b1)^Math.imul(channel+1,0x85ebca6b))>>>0;x=Math.imul(x^(x>>>16),0x7feb352d);x=Math.imul(x^(x>>>15),0x846ca68b);return ((x^(x>>>16))>>>0)/4294967296;}
export function scatterPoints(input,limit=MAX_SCATTER_INSTANCES){
 const r=scatterOptions(input),requested=Math.floor(r.width*r.depth*r.density),candidates=Math.min(requested,Math.max(0,Math.min(MAX_SCATTER_INSTANCES,Math.floor(limit))));
 const points=[];
 for(let i=0;i<candidates;i++){
  const x=(random(r.seed,i,0)-.5)*r.width,z=(random(r.seed,i,1)-.5)*r.depth;
  let inside=r.region==='rectangle';for(const s of r.stamps)if((x-s.x)**2+(z-s.z)**2<=s.radius**2)inside=!s.erase;if(!inside)continue;
  // A smooth spatial field makes gaps coherent, rather than deleting isolated blades.
  const patch=(Math.sin(x*.65+r.seed%31)*Math.cos(z*.57+r.seed%23)+1)/2;
  if(patch<r.patchiness*.8)continue;
  const scale=1-r.variation+random(r.seed,i,2)*r.variation*2;
  points.push({index:i,x,z,y:r.offset,height:r.height*scale,yaw:random(r.seed,i,3)*Math.PI*2,stretch:.8+random(r.seed,i,4)*.4,tint:random(r.seed,i,5)});
 }
 return {points,requested,candidates,capped:requested>candidates};
}
