import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {scatterOptions,scatterPoints,MAX_SCATTER_INSTANCES} from '../scripts/workspace/scatter.mjs';
import {SceneStore,validateScene} from '../scripts/workspace/scene-store.mjs';
test('scatter placement repeats, remains stable when density increases and obeys masks/budgets',()=>{
 const a=scatterPoints({seed:123,density:1,patchiness:0}),b=scatterPoints({seed:123,density:2,patchiness:0});
 assert.deepEqual(a.points,b.points.slice(0,a.points.length));assert.deepEqual(a,scatterPoints({seed:123,density:1,patchiness:0}));
 assert.notDeepEqual(a.points,scatterPoints({seed:124,density:1,patchiness:0}).points);
 const masked=scatterPoints({region:'paint',patchiness:0,stamps:[{x:0,z:0,radius:4,erase:false},{x:0,z:0,radius:1,erase:true}]});
 assert.ok(masked.points.length);assert.ok(masked.points.every(p=>p.x*p.x+p.z*p.z<=16&&p.x*p.x+p.z*p.z>1));
 assert.equal(scatterPoints({region:'paint'}).points.length,0);
 const bounded=scatterPoints({width:100,depth:100,density:20,patchiness:0},25);assert.equal(bounded.points.length,25);assert.equal(bounded.capped,true);
 assert.equal(scatterPoints({density:0}).points.length,0);
});
test('scatter rejects unbounded and executable options and enforces layer limit',()=>{
 for(const input of [{density:Infinity},{height:0},{seed:1.5},{stamps:Array(129).fill({})},{stamps:[{x:100,z:0,radius:1,erase:false}]},{type:'script'},{path:'../file'},{version:2},[]])assert.throws(()=>scatterOptions(input));
 assert.throws(()=>validateScene({objects:Array.from({length:9},()=>({kind:'scatter'}))}));
});
test('scatter recipes, painted areas and undo survive persistence; stale updates cannot overwrite',async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'forge-scatter-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
 let store=new SceneStore(root),d=await store.create('Meadow');d=await store.change(d.id,0,{op:'add',object:{kind:'scatter',name:'Grass',scatter:{density:2}}});
 const id=d.scene.objects[0].id,recipe={...d.scene.objects[0].scatter,height:1,region:'paint',stamps:[{x:1,z:1,radius:2,erase:false}]};
 d=await store.change(d.id,1,{op:'update',objectId:id,changes:{scatter:recipe}});store=new SceneStore(root);
 assert.deepEqual((await store.read(d.id)).scene.objects[0].scatter,recipe);
 await assert.rejects(store.change(d.id,1,{op:'update',objectId:id,changes:{scatter:{height:2}}}),{status:409});
 d=await store.change(d.id,2,{op:'undo'});assert.equal(d.scene.objects[0].scatter.height,.45);
 d=await store.change(d.id,3,{op:'redo'});assert.deepEqual(d.scene.objects[0].scatter,recipe);
 d=await store.change(d.id,4,{op:'duplicate',objectId:id});assert.notEqual(d.scene.objects[1].id,id);assert.deepEqual(d.scene.objects[1].scatter,recipe);
});

test('instanced preview and portable export match positions, bounds and colors without mutating a source',async()=>{
 const THREE=await import('three'),{createScatter,portableScatter,disposeScatter}=await import('../src/scatter-layer.js');
 const o={name:'Grass',color:'#73944b',scatter:scatterOptions({density:1,patchiness:0})},preview=createScatter(o),root=new THREE.Group();root.position.set(5,2,-3);root.userData.scatterRecipe=o.scatter;root.add(preview);
 const exported=portableScatter(root);root.updateMatrixWorld(true);exported.updateMatrixWorld(true);
 const p=new THREE.Box3().setFromObject(root),e=new THREE.Box3().setFromObject(exported);
 assert.ok(p.min.distanceTo(e.min)<.00001);assert.ok(p.max.distanceTo(e.max)<.00001);
 assert.equal(exported.children.length,preview.userData.scatterStats.count);
 assert.ok(exported.children.every(m=>!m.isInstancedMesh));assert.equal(exported.userData.scatterRecipe.seed,1935);
 const source=new THREE.Mesh(new THREE.BoxGeometry(1,2,1),new THREE.MeshStandardMaterial({color:'#abcdef'}));source.position.y=1;source.rotation.y=Math.PI/4;
 const sourceColor=source.material.color.getHex(),instances=createScatter({...o,scatter:scatterOptions({type:'rocks',width:100,depth:100,density:20})},source);
 assert.ok(instances.userData.scatterStats.count<=256);assert.equal(source.material.color.getHex(),sourceColor);
 const portable=portableScatter(instances);instances.updateMatrixWorld(true);portable.updateMatrixWorld(true);const ib=new THREE.Box3().setFromObject(instances),eb=new THREE.Box3().setFromObject(portable);assert.ok(ib.min.distanceTo(eb.min)<.00001);assert.ok(ib.max.distanceTo(eb.max)<.00001);
 for(const mesh of portable.children){const position=new THREE.Vector3(),rotation=new THREE.Quaternion(),scale=new THREE.Vector3();mesh.matrix.decompose(position,rotation,scale);const composed=new THREE.Matrix4().compose(position,rotation,scale);assert.ok(mesh.matrix.elements.every((n,i)=>Math.abs(n-composed.elements[i])<.00001),'GLB node must remain TRS-decomposable');}
 disposeScatter(instances);assert.equal(source.geometry.attributes.position.count,24);disposeScatter(preview);
 const huge=new THREE.Mesh(new THREE.SphereGeometry(1,400,400),new THREE.MeshStandardMaterial());
 assert.throws(()=>createScatter(o,huge),/too detailed/);
});

test('dense grass defaults and budget support field-scale coverage',()=>{const r=scatterOptions({type:'grass'});assert.equal(r.density,8);assert.equal(MAX_SCATTER_INSTANCES,16000);const field=scatterPoints({type:'grass',width:100,depth:100,density:60,patchiness:0});assert.equal(field.points.length,16000);assert.equal(field.capped,true);});
