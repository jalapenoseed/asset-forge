import fs from 'node:fs/promises';
import {partEdits} from './part-edits.mjs';
import {scatterOptions} from './scatter.mjs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
export const uuid=()=>randomUUID();
export function validId(id){if(typeof id!=='string'||!/^[a-f0-9-]{36}$/.test(id))throw Error('Invalid ID');return id;}
const copy=v=>structuredClone(v);
const label=v=>String(v||'Untitled').trim().slice(0,120);
const number=(v,min,max)=>{if(typeof v!=='number'||!Number.isFinite(v)||v<min||v>max)throw Error(`Expected a number between ${min} and ${max}`);return v;};
const vector=(v,scale=false)=>{if(!Array.isArray(v)||v.length!==3)throw Error('Expected three coordinates');return v.map(n=>number(n,scale?.001:-100000,scale?10000:100000));};
export function environment(v={}){const presets=['daylight','sunset','night','studio'];if(!presets.includes(v.lighting||'daylight'))throw Error('Unknown lighting');return {lighting:v.lighting||'daylight',exposure:number(v.exposure??1,.1,3),groundColor:/^#[0-9a-f]{6}$/i.test(v.groundColor||'')?v.groundColor:'#52664a',groundSize:number(v.groundSize??100,1,10000),grid:v.grid!==false,ground:v.ground!==false};}
export function object(v){
 if(!v||!['box','sphere','cylinder','tree','model','scatter'].includes(v.kind))throw Error('Unsupported object kind');
 const o={id:validId(v.id||uuid()),name:label(v.name||v.kind),kind:v.kind,position:vector(v.position||[0,0,0]),rotation:vector(v.rotation||[0,0,0]),scale:vector(v.scale||[1,1,1],true),color:/^#[0-9a-f]{6}$/i.test(v.color||'')?v.color:'#c5a476',visible:v.visible!==false};
 if(o.kind==='model'||o.kind==='scatter'&&v.assetId)o.assetId=validId(v.assetId);
 if(o.kind==='scatter')o.scatter=scatterOptions(v.scatter);
 if(v.partEdits!==undefined){if(o.kind!=='model')throw Error('Part edits require an imported model');o.partEdits=partEdits(v.partEdits);}
 return o;
}
export function validateScene(v){if(!Array.isArray(v.objects)||v.objects.length>500)throw Error('Scenes support up to 500 objects');const objects=v.objects.map(object);if(objects.filter(o=>o.kind==='scatter').length>8)throw Error('Scenes support up to eight scatter layers');if(new Set(objects.map(o=>o.id)).size!==objects.length)throw Error('Duplicate object IDs');return {schemaVersion:1,name:label(v.name),environment:environment(v.environment),objects};}
export class SceneStore {
 constructor(root){this.root=path.join(root,'workspace','scenes');this.queue=Promise.resolve();}
 async read(id){return JSON.parse(await fs.readFile(path.join(this.root,validId(id)+'.json'),'utf8'));}
 async write(doc){await fs.mkdir(this.root,{recursive:true});const target=path.join(this.root,doc.id+'.json'),tmp=target+'.'+uuid()+'.tmp';await fs.writeFile(tmp,JSON.stringify(doc));await fs.rename(tmp,target);return doc;}
 exclusive(fn){const p=this.queue.then(fn);this.queue=p.catch(()=>{});return p;}
 async list(){await fs.mkdir(this.root,{recursive:true});const rows=[];for(const f of await fs.readdir(this.root)){if(!f.endsWith('.json'))continue;const d=await this.read(f.slice(0,-5));rows.push({id:d.id,name:d.scene.name,revision:d.revision,updated:d.updated,count:d.scene.objects.length});}return rows.sort((a,b)=>b.updated.localeCompare(a.updated));}
 create(name,scene){return this.exclusive(()=>this.write({id:uuid(),revision:0,updated:new Date().toISOString(),scene:validateScene(scene||{name,objects:[]}),undo:[],redo:[]}));}
 change(id,revision,command){return this.exclusive(async()=>{
  const d=await this.read(id);if(revision!==d.revision)throw Object.assign(Error('Scene changed elsewhere. Refresh and retry.'),{status:409});
  let next=copy(d.scene);const {op}=command||{};
  if(op==='undo'||op==='redo'){const from=d[op],to=d[op==='undo'?'redo':'undo'];if(!from.length)throw Error(`Nothing to ${op}`);to.push(d.scene);next=from.pop();}
  else{
   if(op==='add'){next.objects.push(object(command.object));}
   else if(op==='update'){const i=next.objects.findIndex(o=>o.id===command.objectId);if(i<0)throw Error('Object not found');const fields=command.changes||{};if(Object.keys(fields).some(k=>!['name','position','rotation','scale','color','visible','scatter','partEdits'].includes(k)))throw Error('Unknown object property');next.objects[i]=object({...next.objects[i],...fields});}
   else if(op==='delete'){if(!next.objects.some(o=>o.id===command.objectId))throw Error('Object not found');next.objects=next.objects.filter(o=>o.id!==command.objectId);}
   else if(op==='duplicate'){const original=next.objects.find(o=>o.id===command.objectId);if(!original)throw Error('Object not found');next.objects.push(object({...original,id:uuid(),name:original.name+' copy',position:[original.position[0]+2,original.position[1],original.position[2]]}));}
   else if(op==='environment')next.environment=environment({...next.environment,...command.changes});
   else if(op==='rename')next.name=label(command.name);
   else if(op==='replace')next=validateScene(command.scene);
   else throw Error('Unknown scene command');
   next=validateScene(next);d.undo.push(d.scene);d.undo=d.undo.slice(-30);d.redo=[];
  }
  d.scene=next;d.revision++;d.updated=new Date().toISOString();return this.write(d);
 });}
}
export const publicDoc=d=>({id:d.id,revision:d.revision,updated:d.updated,scene:d.scene,canUndo:d.undo.length>0,canRedo:d.redo.length>0});
