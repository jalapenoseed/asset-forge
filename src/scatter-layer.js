import * as THREE from 'three';
import {scatterOptions,scatterPoints,MAX_SCATTER_INSTANCES,MAX_SCATTER_TRIANGLES} from '../scripts/workspace/scatter.mjs';

function grassGeometry(){
 const vertices=[];
 // One instance is a small tuft, not a single blade. This makes large fields visually dense
 // while keeping the browser preview instanced and cheap.
 for(let i=0;i<14;i++){
  const t=i/14,angle=i*2.399963229728653,ring=.08+.34*Math.sqrt(t),cx=Math.cos(angle)*ring,cz=Math.sin(angle)*ring;
  const yaw=angle*.71+.35*Math.sin(i*7.1),c=Math.cos(yaw),sn=Math.sin(yaw),half=.025+.012*((i%3)/2),h=.62+.34*((i*37%11)/10),lean=.05*Math.sin(i*2.3);
  const p=[[-half,0,0],[half,0,0],[-half*.55,h*.58,lean],[half*.55,h*.58,lean],[0,h,lean+.08]];
  const v=p.map(([x,y,z])=>[cx+x*c-z*sn,y,cz+x*sn+z*c]);
  for(const index of [0,1,2,1,3,2,2,3,4])vertices.push(...v[index]);
 }
 const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));g.computeVertexNormals();return g;
}
export function disposeScatter(root){
 root.traverse(o=>{if(o.isMesh){o.geometry.dispose();for(const m of(Array.isArray(o.material)?o.material:[o.material]))m.dispose();o.dispose?.();}});
}
export function createScatter(object,template){
 const recipe=scatterOptions(object.scatter),group=new THREE.Group(),parts=[];
 group.userData.scatterRecipe=recipe;group.userData.scatterLayer=true;group.name=object.name;
 if(template){
  template.updateMatrixWorld(true);
  const bounds=new THREE.Box3().setFromObject(template),height=bounds.max.y-bounds.min.y;
  if(!Number.isFinite(height)||height<.00001)throw Error('Scatter source has no usable height');
  const normalize=new THREE.Matrix4().makeScale(1/height,1/height,1/height).multiply(new THREE.Matrix4().makeTranslation(-(bounds.min.x+bounds.max.x)/2,-bounds.min.y,-(bounds.min.z+bounds.max.z)/2));
  template.traverse(o=>{
   if(!o.isMesh)return;
   let parent=o;while(parent){if(!parent.visible)return;parent=parent.parent;}
   if(o.isSkinnedMesh||o.isInstancedMesh||Object.keys(o.geometry.morphAttributes).length)throw Error('Scatter needs a static model without skinning, instancing or morphs');
   if(o.matrixWorld.determinant()<=0)throw Error('Apply mirrored transforms before scattering this model');
   parts.push({source:o,transform:normalize.clone().multiply(o.matrixWorld)});
  });
  if(!parts.length||parts.length>32)throw Error('Scatter source needs 1–32 static mesh parts');
 }else{
  const geometry=recipe.type==='grass'?grassGeometry():new THREE.IcosahedronGeometry(.5,1);
  if(recipe.type==='rocks'){
   const pos=geometry.attributes.position;
   for(let i=0;i<pos.count;i++){const x=pos.getX(i),y=pos.getY(i),z=pos.getZ(i),factor=1+.15*Math.sin(x*13+y*9+z*7);pos.setXYZ(i,x*factor*1.2,y*factor*.85+.48,z*factor);}
   geometry.computeBoundingBox();const bounds=geometry.boundingBox,h=bounds.max.y-bounds.min.y;geometry.translate(0,-bounds.min.y,0);geometry.scale(1/h,1/h,1/h);geometry.computeVertexNormals();
  }
  const material=new THREE.MeshStandardMaterial({color:object.color,roughness:recipe.type==='grass'?.95:.88,side:recipe.type==='grass'?THREE.DoubleSide:THREE.FrontSide,flatShading:recipe.type==='rocks'});
  parts.push({source:new THREE.Mesh(geometry,material),transform:new THREE.Matrix4(),owned:true});
 }
 const triangles=parts.reduce((n,p)=>n+(p.source.geometry.index?.count||p.source.geometry.attributes.position?.count||0)/3,0);
 if(template&&triangles>50000){throw Error('This model is too detailed to scatter. Use a model below 50,000 triangles.');}
 const budget=template?50000:MAX_SCATTER_TRIANGLES;
 const limit=Math.min(template?256:MAX_SCATTER_INSTANCES,Math.floor(budget/Math.max(1,triangles)));
 if(!limit){for(const p of parts)if(p.owned){p.source.geometry.dispose();p.source.material.dispose();}throw Error('This model is too detailed to scatter. Use a model below 50,000 triangles.');}
 const placement=scatterPoints(recipe,limit),matrix=new THREE.Matrix4(),quat=new THREE.Quaternion(),axis=new THREE.Vector3(0,1,0),color=new THREE.Color(),baseColor=new THREE.Color(object.color);
 for(const p of parts){
  const geometry=p.owned?p.source.geometry:p.source.geometry.clone().applyMatrix4(p.transform),mats=Array.isArray(p.source.material)?p.source.material:[p.source.material];
  const material=p.owned?p.source.material:(Array.isArray(p.source.material)?mats.map(m=>m.clone()):mats[0].clone());
  const mesh=new THREE.InstancedMesh(geometry,material,placement.points.length);mesh.name=object.name+' instances';mesh.castShadow=recipe.type==='rocks';mesh.receiveShadow=true;
  placement.points.forEach((point,i)=>{
   quat.setFromAxisAngle(axis,point.yaw);
   matrix.compose(new THREE.Vector3(point.x,point.y,point.z),quat,new THREE.Vector3(point.height*recipe.spread*point.stretch,point.height,point.height*recipe.spread));
   // Bake imported part transforms into geometry so each exported instance stays valid TRS (no shear).
   mesh.setMatrixAt(i,matrix);
   if(!template){color.copy(baseColor).multiplyScalar(.8+point.tint*.35);mesh.setColorAt(i,color);}
  });
  // Instance colors multiply material colors: use white base to avoid applying the color twice.
  if(!template)mesh.material.color.set(0xffffff);
  mesh.instanceMatrix.needsUpdate=true;mesh.computeBoundingBox();mesh.computeBoundingSphere();group.add(mesh);
 }
 group.userData.scatterStats={count:placement.points.length,requested:placement.requested,capped:placement.capped,triangles:Math.round(triangles*placement.points.length)};
 return group;
}
export function portableScatter(root){
 // Expand only at export so GLB consumers do not need an instancing extension.
 const group=new THREE.Group();group.name=root.name;group.position.copy(root.position);group.quaternion.copy(root.quaternion);group.scale.copy(root.scale);group.visible=root.visible;group.userData={scatterLayer:true,scatterRecipe:structuredClone(root.userData.scatterRecipe),provenance:structuredClone(root.userData.provenance||{})};
 const matrix=new THREE.Matrix4(),color=new THREE.Color();
 root.traverse(o=>{if(!o.isInstancedMesh)return;for(let i=0;i<o.count;i++){
  o.getMatrixAt(i,matrix);const materials=Array.isArray(o.material)?o.material:[o.material];
  const clones=materials.map(m=>m.clone());if(o.instanceColor){o.getColorAt(i,color);for(const m of clones)if(m.color)m.color.multiply(color);}
  const mesh=new THREE.Mesh(o.geometry,Array.isArray(o.material)?clones:clones[0]);mesh.name=root.name+' '+(i+1);mesh.matrixAutoUpdate=false;mesh.matrix.copy(matrix);group.add(mesh);
 }});
 return group;
}
export function scatterControls(object,{preview,commit,paint,painting,brush,setBrush}){
 const box=document.createElement('section');box.className='ws-scatter-controls';
 let draft=structuredClone(object.scatter);
 const note=document.createElement('p');note.className='ws-note';note.textContent=object.assetId?'Imported model · source shape and materials retained. Height is normalized in meters.':'Local procedural '+draft.type+' · no AI. Flat patch; move or rotate the layer as a whole.';box.append(note);
 const status=document.createElement('p');status.id='wsLayerStatus';status.setAttribute('role','status');status.textContent='Saved layer · drag a slider to preview';box.append(status);
 function control(key,label,min,max,step){
  const wrap=document.createElement('label'),caption=document.createElement('span'),value=document.createElement('output'),input=document.createElement('input');
  caption.textContent=label+' ';value.textContent=draft[key];wrap.append(caption,value);input.type='range';input.min=min;input.max=max;input.step=step;input.value=draft[key];input.dataset.scatter=key;input.setAttribute('aria-label',label);
  input.oninput=()=>{draft[key]=Number(input.value);value.textContent=input.value;status.textContent='Live preview · release to save';preview(scatterOptions(draft));};
  input.onchange=()=>commit(scatterOptions(draft));wrap.append(input);box.append(wrap);
 }
 for(const args of [['height','Height / m',.05,5,.05],['density','Clumps or rocks / m²',0,draft.type==='grass'?60:20,.05],['spread','Width multiplier',.2,3,.1],['width','Patch width / m',1,100,1],['depth','Patch depth / m',1,100,1],['patchiness','Patchiness',0,1,.05],['variation','Size variation',0,.8,.05],['offset','Ground offset / m',-2,2,.05]])control(...args);
 const label=document.createElement('label');label.textContent='Repeatable seed';const seed=document.createElement('input');seed.type='number';seed.min=0;seed.max=2147483647;seed.step=1;seed.value=draft.seed;seed.dataset.scatter='seed';seed.onchange=()=>{if(!seed.reportValidity())return;draft.seed=Number(seed.value);commit(scatterOptions(draft));};label.append(seed);box.append(label);
 const brushLabel=document.createElement('label');brushLabel.textContent='Brush radius / m';const radius=document.createElement('input');radius.type='range';radius.min=.25;radius.max=10;radius.step=.25;radius.value=brush;radius.setAttribute('aria-label','Brush radius');const radiusValue=document.createElement('output');radiusValue.textContent=brush;radius.oninput=()=>{setBrush(Number(radius.value));radiusValue.textContent=radius.value;};brushLabel.append(radiusValue,radius);box.append(brushLabel);
 for(const [text,mode] of [['Paint area','add'],['Erase area','erase'],['Finish painting',null]]){
  const button=document.createElement('button');button.textContent=text;button.type='button';button.dataset.paint=mode||'done';button.setAttribute('aria-pressed',String(painting===mode&&mode!==null));button.onclick=()=>paint(mode);box.append(button);
 }
 const reset=document.createElement('button');reset.textContent='Fill rectangular patch';reset.onclick=()=>{paint(null);draft.region='rectangle';draft.stamps=[];commit(scatterOptions(draft));};box.append(reset);
 const hint=document.createElement('p');hint.className='ws-note';hint.textContent='Paint or erase directly in the scene. Up to 128 brush marks; Undo restores the last edit. Grass uses dense instanced tufts; model detail is capped to keep the preview responsive.';box.append(hint);
 return box;
}
