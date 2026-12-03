import * as THREE from 'three';
import {partEdits} from '../scripts/workspace/part-edits.mjs';
const catalogs=new WeakMap();
export function catalogParts(model){
 if(catalogs.has(model))return catalogs.get(model);
 model.updateMatrixWorld(true);const rows=[],byPath=new Map();
 function visit(node,path,depth,ancestorRig=false){
  if(depth>63)throw Error('Model hierarchy exceeds part-edit depth limit');
  const baseline={position:node.position.toArray(),rotation:[node.rotation.x,node.rotation.y,node.rotation.z],quaternion:node.quaternion.clone(),scale:node.scale.toArray(),matrix:node.matrix.clone(),auto:node.matrixAutoUpdate,visible:node.visible};
  let meshes=node.isMesh?1:0,rigged=!!(node.isSkinnedMesh||node.isBone);
  const row={node,path,depth,name:node.name||('Unnamed '+(node.isMesh?'mesh':'group')),baseline,meshes:0,locked:false};
  rows.push(row);byPath.set(path,row);node.userData.forgePartPath=path;
  node.children.forEach((child,i)=>{const r=visit(child,path+'/'+i,depth+1,ancestorRig||node.isBone||node.isSkinnedMesh);meshes+=r.meshes;rigged ||= r.rigged;});
  row.meshes=meshes;row.rigged=rigged;
  const reconstructed=new THREE.Matrix4().compose(node.position,node.quaternion,node.scale);
  row.locked=ancestorRig||rigged||node.scale.toArray().some(n=>n<=0)||!reconstructed.elements.every((v,i)=>Math.abs(v-node.matrix.elements[i])<1e-5);
  return row;
 }
 try{visit(model,'0',0);}catch(e){const result={rows:[],byPath:new Map(),reason:e.message+'. Use whole-object controls or simplify the hierarchy in Blender.'};catalogs.set(model,result);return result;}
 const result={rows:rows.filter(r=>r.meshes&&!r.node.isBone),byPath};catalogs.set(model,result);return result;
}
export function effectivelyVisible(node){for(let n=node;n;n=n.parent)if(!n.visible)return false;return true;}
export function applyPartEdits(model,edits=[]){
 const normalized=partEdits(edits),catalog=catalogParts(model);
 for(const e of normalized){const r=catalog.byPath.get(e.path);if(!r||!r.meshes||r.locked)throw Error('Unavailable or unsupported model part: '+e.path);}
 for(const r of catalog.byPath.values()){
  const n=r.node,b=r.baseline;n.position.fromArray(b.position);n.quaternion.copy(b.quaternion);n.scale.fromArray(b.scale);n.matrix.copy(b.matrix);n.matrixAutoUpdate=b.auto;n.visible=b.visible;
 }
 for(const e of normalized){const n=catalog.byPath.get(e.path).node;if(e.removed)n.visible=false;
  for(const key of ['position','scale'])if(e[key])n[key].fromArray(e[key]);
  if(e.rotation)n.rotation.set(...e.rotation);
  if(e.position||e.rotation||e.scale){n.matrixAutoUpdate=true;n.updateMatrix();}
 }
 model.updateMatrixWorld(true);return catalog;
}
