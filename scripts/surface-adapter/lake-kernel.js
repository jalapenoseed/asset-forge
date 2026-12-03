// Included in both the main terrain kernel and the terrain worker.
const lakeBedIndex=new Map();
for(const lake of PAGOSA_LAKE_BEDS){const b=lake.bounds;for(let z=Math.floor((b[1]-160)/256);z<=Math.floor((b[3]+160)/256);z++)for(let x=Math.floor((b[0]-160)/256);x<=Math.floor((b[2]+160)/256);x++){const key=x+','+z;if(!lakeBedIndex.has(key))lakeBedIndex.set(key,[]);lakeBedIndex.get(key).push(lake);}}
function lakeBedHeight(x,z,h){
 const nearby=lakeBedIndex.get(Math.floor(x/256)+','+Math.floor(z/256));if(!nearby)return h;
 let result=h,best=0;
 for(const l of nearby){let inside=false,d=Infinity;for(let i=0,j=l.p.length-1;i<l.p.length;j=i++){
  const a=l.p[i],b=l.p[j];if((a[1]>z)!==(b[1]>z)&&x<(b[0]-a[0])*(z-a[1])/(b[1]-a[1])+a[0])inside=!inside;
  const dx=b[0]-a[0],dz=b[1]-a[1],dd=dx*dx+dz*dz,t=Math.max(0,Math.min(1,dd?((x-a[0])*dx+(z-a[1])*dz)/dd:0));d=Math.min(d,Math.hypot(x-a[0]-t*dx,z-a[1]-t*dz));
 }
 const weight=inside?1:Math.max(0,1-d/160);if(weight<=best)continue;best=weight;
 // A shallow, continuous shoreline shelf hides coarse terrain triangles at the water edge.
 const target=inside?l.level-.65-Math.min(4,d*.08):l.level-.65;
 const t=weight*weight*(3-2*weight);result=h+(target-h)*t;
 }return result;
}
