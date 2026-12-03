/* Asset Forge geographic surface adapter. All coordinates are map-local meters. */
window.createPagosaSurfaces=function(T,scene,data,ground,clearance){
 'use strict';
 const root=new T.Group();root.name='Asset Forge Pagosa roads yards water';scene.add(root);
 const SIZE=1024,buckets=new Map(),roadIndex=new Map(),buildingIndex=new Map(),yardIndex=new Map(),lakeIndex=new Map();
 const stats={roads:data.roads.length,highways:data.roads.filter(r=>r.highway).length,lakes:0,yards:0,yardTiles:0,driveways:0,triangles:0,chunks:0,visibleChunks:0,revision:data.revision};
 const key=(x,z,size=128)=>Math.floor(x/size)+','+Math.floor(z/size);
 const insert=(index,bounds,item)=>{for(let z=Math.floor(bounds[1]/128);z<=Math.floor(bounds[3]/128);z++)for(let x=Math.floor(bounds[0]/128);x<=Math.floor(bounds[2]/128);x++){const k=x+','+z;if(!index.has(k))index.set(k,[]);index.get(k).push(item);}};
 const bounds=(p,pad=0)=>[Math.min(...p.map(a=>a[0]))-pad,Math.min(...p.map(a=>a[1]))-pad,Math.max(...p.map(a=>a[0]))+pad,Math.max(...p.map(a=>a[1]))+pad];
 const inside=(x,z,p)=>{let c=false;for(let i=0,j=p.length-1;i<p.length;j=i++){const a=p[i],b=p[j];if((a[1]>z)!==(b[1]>z)&&x<(b[0]-a[0])*(z-a[1])/(b[1]-a[1])+a[0])c=!c;}return c;};
 function closest(x,z,a,b){const dx=b[0]-a[0],dz=b[1]-a[1],d=dx*dx+dz*dz,t=Math.max(0,Math.min(1,d?((x-a[0])*dx+(z-a[1])*dz)/d:0));const px=a[0]+t*dx,pz=a[1]+t*dz;return {x:px,z:pz,d:Math.hypot(x-px,z-pz)};}
 for(const r of data.roads)if(!r.tunnel)for(let i=1;i<r.p.length;i++)insert(roadIndex,bounds([r.p[i-1],r.p[i]],r.width/2+r.shoulder+8),{a:r.p[i-1],b:r.p[i],r});
 for(const b of data.buildings)insert(buildingIndex,bounds(b.p,1),b);
 for(const l of data.lakes)insert(lakeIndex,l.bounds,l);
 function waterAt(x,z){return (lakeIndex.get(key(x,z))||[]).some(l=>inside(x,z,l.p));}
 function roadAt(x,z,pad=0){return (roadIndex.get(key(x,z))||[]).some(s=>closest(x,z,s.a,s.b).d<s.r.width/2+s.r.shoulder+pad);}
 const safe=(x,z)=>x>=0&&z>=0&&x<=24576&&z<=24576&&clearance(x,z)>20;
 const materials={};
 for(const [name,hex] of Object.entries({asphalt:0x494d4e,gravel:0x9c8b70,grass:0x84925a,dry:0xaaa078,white:0xe4dfc8,yellow:0xd6ad48,water:0x3d777c,shore:0x978c70,steel:0xa1a8a7})){
  const color=new T.Color(hex).convertSRGBToLinear();const m=name==='water'?new T.MeshStandardMaterial({color,roughness:.28,metalness:.05}):new T.MeshLambertMaterial({color});m.side=T.DoubleSide;m.polygonOffset=true;m.polygonOffsetFactor=-1;m.polygonOffsetUnits=-1;materials[name]=m;
 }
 function triangle(points,material,offset,fixed=null){
  if(points.some(p=>!safe(p[0],p[1])))return;
  const x=points.reduce((s,p)=>s+p[0],0)/3,z=points.reduce((s,p)=>s+p[1],0)/3,k=key(x,z,SIZE);let chunk=buckets.get(k);if(!chunk){chunk={x:Math.floor(x/SIZE)*SIZE,z:Math.floor(z/SIZE)*SIZE,parts:new Map(),group:new T.Group()};chunk.group.name='Surface chunk '+k;root.add(chunk.group);buckets.set(k,chunk);}
  const pk=material+':'+offset+':'+fixed;let part=chunk.parts.get(pk);if(!part){part={material,offset,fixed,p:[],xz:[]};chunk.parts.set(pk,part);}
  for(const p of points){part.p.push(p[0]-chunk.x,(fixed??ground(p[0],p[1]))+offset,p[1]-chunk.z);part.xz.push(p[0],p[1]);}stats.triangles++;
 }
 const quad=(a,b,c,d,material,offset,fixed=null)=>{triangle([a,b,c],material,offset,fixed);triangle([c,b,d],material,offset,fixed);};
 function samples(points,step=8){const out=[];let distance=0;for(let i=1;i<points.length;i++){const a=points[i-1],b=points[i],len=Math.hypot(b[0]-a[0],b[1]-a[1]),n=Math.max(1,Math.ceil(len/step));for(let k=0;k<n;k++){const t=k/n;out.push({x:a[0]+(b[0]-a[0])*t,z:a[1]+(b[1]-a[1])*t,d:distance+len*t});}distance+=len;}const p=points.at(-1);out.push({x:p[0],z:p[1],d:distance});for(let i=0;i<out.length;i++){const a=out[Math.max(0,i-1)],b=out[Math.min(out.length-1,i+1)],len=Math.hypot(b.x-a.x,b.z-a.z)||1;out[i].nx=-(b.z-a.z)/len;out[i].nz=(b.x-a.x)/len;}return out;}
 function ribbon(list,left,right,material,offset,predicate=()=>true){
  for(let i=1;i<list.length;i++){const a=list[i-1],b=list[i];if(!predicate(a,b))continue;const pts=[[a.x+a.nx*left,a.z+a.nz*left],[a.x+a.nx*right,a.z+a.nz*right],[b.x+b.nx*left,b.z+b.nz*left],[b.x+b.nx*right,b.z+b.nz*right]];quad(...pts,material,offset);}
 }
 // Join geometry follows the original centerlines. Intersecting surfaces share one elevation.
 for(const r of data.roads){if(r.tunnel)continue;const s=samples(r.p,8),half=r.width/2;
  ribbon(s,-half-r.shoulder,half+r.shoulder,'gravel',.09);
  ribbon(s,-half,half,r.surface,.15);
  if(r.markings){
   const outsideJunction=(a,b)=>!(roadIndex.get(key(a.x,a.z))||[]).some(v=>v.r.id!==r.id&&closest(a.x,a.z,v.a,v.b).d<v.r.width/2+1.5);
   ribbon(s,-.21,-.08,'yellow',.18,outsideJunction);ribbon(s,.08,.21,'yellow',.18,outsideJunction);
   for(const side of [-1,1])ribbon(s,side*(half-.23)-.065,side*(half-.23)+.065,'white',.18,outsideJunction);
   if(r.lanes>=4)for(const side of [-1,1])ribbon(samples(r.p,2),side*half/2-.065,side*half/2+.065,'white',.18,(a,b)=>Math.floor(a.d/4)%3===0&&outsideJunction(a,b));
  }
 }
 for(const l of data.lakes){if(l.p.some(p=>!safe(...p)))continue;const shape=new T.Shape();shape.moveTo(l.p[0][0],-l.p[0][1]);for(const p of l.p.slice(1))shape.lineTo(p[0],-p[1]);const g=new T.ShapeGeometry(shape);g.rotateX(-Math.PI/2);const p=g.attributes.position,idx=g.index?.array||Array.from({length:p.count},(_,i)=>i);for(let i=0;i<idx.length;i+=3)triangle([0,1,2].map(k=>[p.getX(idx[i+k]),p.getZ(idx[i+k])]),'water',.03,l.level);g.dispose();stats.lakes++;
  const shore=samples(l.p,6);ribbon(shore,-1.3,1.3,'shore',.045,(a,b)=>!roadAt(a.x,a.z,1));
 }
 // Deterministic yard ownership prevents neighbouring garden envelopes overlapping.
 for(const y of data.yards){const f=y.frame,ang=-f.rotation,u=[Math.cos(ang),Math.sin(ang)],v=[-u[1],u[0]],w=f.width/2+y.margin,d=f.depth/2+y.margin;
  y.p=[[-w,-d],[w,-d],[w,d],[-w,d]].map(p=>[f.x+p[0]*u[0]+p[1]*v[0],f.z+p[0]*u[1]+p[1]*v[1]]);insert(yardIndex,bounds(y.p),y);
 }
 function clearYard(x,z,y){
  if(!safe(x,z)||waterAt(x,z)||roadAt(x,z,1)||!inside(x,z,y.p))return false;
  for(const b of buildingIndex.get(key(x,z))||[])if(inside(x,z,b.p))return false;
  const mine=(x-y.frame.x)**2+(z-y.frame.z)**2;
  for(const other of yardIndex.get(key(x,z))||[])if(other!==y&&inside(x,z,other.p)){const theirs=(x-other.frame.x)**2+(z-other.frame.z)**2;if(theirs<mine||(theirs===mine&&other.id<y.id))return false;}
  return true;
 }
 for(const y of data.yards){const b=bounds(y.p),initial=stats.yardTiles;for(let z=Math.ceil(b[1]/1.5)*1.5;z<b[3];z+=1.5)for(let x=Math.ceil(b[0]/1.5)*1.5;x<b[2];x+=1.5){const pts=[[x,z],[x+1.5,z],[x,z+1.5],[x+1.5,z+1.5]];if(!pts.every(p=>clearYard(...p,y)))continue;const h=pts.map(p=>ground(...p));if(Math.max(...h)-Math.min(...h)>1.3)continue;quad(...pts,y.margin===8?'dry':'grass',.045);stats.yardTiles++;}
  if(stats.yardTiles===initial)continue;stats.yards++;
  let nearest=null;for(let dz=-1;dz<=1;dz++)for(let dx=-1;dx<=1;dx++)for(const s of roadIndex.get(key(y.frame.x+dx*128,y.frame.z+dz*128))||[]){const c=closest(y.frame.x,y.frame.z,s.a,s.b);if(!nearest||c.d<nearest.d)nearest={...c,r:s.r};}
  if(nearest&&nearest.d<55&&nearest.d>6){const f=y.frame,len=nearest.d,ux=(nearest.x-f.x)/len,uz=(nearest.z-f.z)/len;const list=samples([[f.x,f.z],[nearest.x,nearest.z]],2);let valid=0;ribbon(list,-1.5,1.5,'gravel',.11,(a,b)=>{const q=[[a.x,a.z],[b.x,b.z],[a.x+a.nx*1.5,a.z+a.nz*1.5],[a.x-a.nx*1.5,a.z-a.nz*1.5]];if(q.some(p=>waterAt(...p)||!safe(...p)))return false;for(const p of q)for(const bb of buildingIndex.get(key(...p))||[])if(inside(...p,bb.p))return false;if(a.d>len-nearest.r.width/2)return false;valid++;return true;});if(valid)stats.driveways++;}
 }
 for(const chunk of buckets.values()){chunk.group.position.set(chunk.x,0,chunk.z);for(const part of chunk.parts.values()){const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(part.p,3));g.computeVertexNormals();g.computeBoundingSphere();part.mesh=new T.Mesh(g,materials[part.material]);part.mesh.receiveShadow=true;part.mesh.renderOrder=part.offset>.1?2:1;chunk.group.add(part.mesh);delete part.p;}}
 stats.chunks=buckets.size;let frame=0;
 function update(x,z,force=false){const refresh=force||frame++%12===0;let visible=0;for(const chunk of buckets.values()){const distance=Math.hypot(x-chunk.x-SIZE/2,z-chunk.z-SIZE/2);chunk.group.visible=distance<10500;if(chunk.group.visible)visible++;for(const part of chunk.parts.values()){part.mesh.visible=part.material==='asphalt'||part.material==='water'||distance<4200;}if(!refresh||(!force&&distance>3500))continue;for(const part of chunk.parts.values()){if(part.fixed!==null)continue;const p=part.mesh.geometry.attributes.position;let changed=false;for(let i=0;i<p.count;i++){const h=ground(part.xz[i*2],part.xz[i*2+1])+part.offset;if(Math.abs(p.getY(i)-h)>.005){p.setY(i,h);changed=true;}}if(changed){p.needsUpdate=true;part.mesh.geometry.computeVertexNormals();part.mesh.geometry.computeBoundingSphere();}}}stats.visibleChunks=visible;}
 return {root,stats,update,waterAt,excludesTree:(x,z)=>waterAt(x,z)||roadAt(x,z,3)||(yardIndex.get(key(x,z))||[]).some(y=>inside(x,z,y.p))};
};
