import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import * as THREE from 'three';
import {partEdits} from '../scripts/workspace/part-edits.mjs';
import {SceneStore,validateScene} from '../scripts/workspace/scene-store.mjs';
import {catalogParts,applyPartEdits,effectivelyVisible} from '../src/model-parts.js';
function pack(){const root=new THREE.Group(),group=new THREE.Group();group.name='Pack';for(let i=0;i<2;i++){const m=new THREE.Mesh(new THREE.BoxGeometry(),new THREE.MeshStandardMaterial());m.name='Same name';m.position.x=i*3;group.add(m);}root.add(group);return root;}
test('part addresses and work budgets reject path/code abuse and invalid transforms',()=>{
 for(const edits of [[{path:'../x'}],[{path:'0',exec:'x'}],[{path:'0',position:[Infinity,0,0]}],[{path:'0',scale:[0,1,1]}],[{path:'0',removed:'true'}],[{path:'0'},{path:'0'}],Array.from({length:513},(_,i)=>({path:'0/'+i}))])assert.throws(()=>partEdits(edits));
 assert.throws(()=>validateScene({objects:[{kind:'box',partEdits:[]}]}));
 assert.deepEqual(partEdits([{path:'0/0',removed:true}]),[{path:'0/0',removed:true}]);
});
test('duplicate names use stable hierarchy addresses; transform/remove/reset never changes a source copy',()=>{
 const source=pack(),copy=source.clone(true),rows=catalogParts(copy).rows;assert.equal(rows.length,4);
 applyPartEdits(copy,[{path:'0/0/0',removed:true},{path:'0/0/1',position:[8,2,1]}]);assert.equal(effectivelyVisible(copy.children[0].children[0]),false);assert.deepEqual(copy.children[0].children[1].position.toArray(),[8,2,1]);assert.equal(source.children[0].children[0].visible,true);
 applyPartEdits(copy,[{path:'0/0',removed:true}]);assert.equal(effectivelyVisible(copy.children[0].children[1]),false);
 applyPartEdits(copy,[]);assert.equal(effectivelyVisible(copy.children[0].children[0]),true);assert.deepEqual(copy.children[0].children[1].position.toArray(),[3,0,0]);
 assert.throws(()=>applyPartEdits(copy,[{path:'0/9',removed:true}]),/Unavailable/);
 const bone=new THREE.Bone();copy.children[0].add(bone);const rig=pack();rig.add(new THREE.Bone());assert.throws(()=>applyPartEdits(rig,[{path:'0',removed:true}]),/unsupported/);
});
test('part edits persist through restart, duplicate, undo/redo and reject stale revisions',async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'forge-parts-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));let store=new SceneStore(dir);
 let d=await store.create('Parts');d=await store.change(d.id,0,{op:'add',object:{kind:'model',assetId:'11111111-1111-4111-8111-111111111111'}});const id=d.scene.objects[0].id;
 const changes={partEdits:[{path:'0/0',removed:true}]};d=await store.change(d.id,1,{op:'update',objectId:id,changes});store=new SceneStore(dir);assert.deepEqual((await store.read(d.id)).scene.objects[0].partEdits,changes.partEdits);
 await assert.rejects(store.change(d.id,1,{op:'update',objectId:id,changes:{partEdits:[]}}),{status:409});
 d=await store.change(d.id,2,{op:'duplicate',objectId:id});assert.deepEqual(d.scene.objects[1].partEdits,changes.partEdits);
 d=await store.change(d.id,3,{op:'undo'});d=await store.change(d.id,4,{op:'undo'});assert.equal(d.scene.objects[0].partEdits,undefined);
 d=await store.change(d.id,5,{op:'redo'});assert.deepEqual(d.scene.objects[0].partEdits,changes.partEdits);
});

test('deep hierarchies retain whole-object support; bone attachments stay locked',()=>{
 const deep=new THREE.Group();let node=deep;for(let i=0;i<70;i++){const g=new THREE.Group();node.add(g);node=g;}node.add(new THREE.Mesh(new THREE.BoxGeometry(),new THREE.MeshStandardMaterial()));
 assert.doesNotThrow(()=>applyPartEdits(deep,[]));assert.match(catalogParts(deep).reason,/depth/);assert.throws(()=>applyPartEdits(deep,[{path:'0',removed:true}]));
 const rig=new THREE.Group(),bone=new THREE.Bone(),mesh=new THREE.Mesh(new THREE.BoxGeometry(),new THREE.MeshStandardMaterial());rig.add(bone);bone.add(mesh);
 assert.equal(catalogParts(rig).byPath.get('0/0/0').locked,true);assert.throws(()=>applyPartEdits(rig,[{path:'0/0/0',removed:true}]),/unsupported/);
});

test('whole-model export clones skeleton references into the exported hierarchy',async()=>{
 const {clone}=await import('three/examples/jsm/utils/SkeletonUtils.js'),{GLTFExporter}=await import('three/examples/jsm/exporters/GLTFExporter.js');
 const previous=globalThis.FileReader;
 globalThis.FileReader=class{readAsArrayBuffer(b){b.arrayBuffer().then(r=>{this.result=r;this.onloadend?.();});}readAsDataURL(b){b.arrayBuffer().then(r=>{this.result='data:application/octet-stream;base64,'+Buffer.from(r).toString('base64');this.onloadend?.();});}};
 try{
  const root=new THREE.Group(),bone=new THREE.Bone(),g=new THREE.BoxGeometry(),count=g.attributes.position.count,weights=new Float32Array(count*4);for(let i=0;i<count;i++)weights[i*4]=1;
  g.setAttribute('skinIndex',new THREE.Uint16BufferAttribute(new Uint16Array(count*4),4));g.setAttribute('skinWeight',new THREE.Float32BufferAttribute(weights,4));
  const mesh=new THREE.SkinnedMesh(g,new THREE.MeshStandardMaterial());root.add(bone,mesh);mesh.bind(new THREE.Skeleton([bone]));
  const gltf=await new GLTFExporter().parseAsync(clone(root),{binary:false,onlyVisible:true});assert.equal(gltf.skins.length,1);assert.ok(gltf.skins[0].joints.every(j=>Number.isInteger(j)&&gltf.nodes[j]));
 }finally{globalThis.FileReader=previous;}
});
