import fs from 'node:fs/promises';
import path from 'node:path';
import {atomicJSON} from './library.mjs';
export const qualityProfiles={standard:{maxTriangles:250000,maxTextureSize:2048},high:{maxTriangles:1000000,maxTextureSize:4096},hero:{maxTriangles:3000000,maxTextureSize:8192}};
export function qualityTarget(input={},mode='new'){
 const profile=input.profile||'standard';if(!qualityProfiles[profile])throw Error('Unknown quality profile');
 const result={profile,...qualityProfiles[profile],requiresVisualReview:true,units:'meters'};
 if(mode==='map')result.maxTriangles=3000000;
 for(const key of ['maxTriangles','maxTextureSize'])if(input[key]!==undefined){if(!Number.isInteger(input[key])||input[key]<1||input[key]>(key==='maxTriangles'?20000000:16384))throw Error('Invalid '+key);result[key]=input[key];}
 if(input.dimensionsMeters!==undefined){if(!Array.isArray(input.dimensionsMeters)||input.dimensionsMeters.length!==3||input.dimensionsMeters.some(n=>!Number.isFinite(n)||n<=0))throw Error('dimensionsMeters must contain three positive numbers');result.dimensionsMeters=input.dimensionsMeters;}
 return result;
}
export function inspectGLB(bytes,target){
 if(bytes.length<20||bytes.toString('ascii',0,4)!=='glTF'||bytes.readUInt32LE(4)!==2||bytes.readUInt32LE(8)!==bytes.length)throw Error('Invalid GLB header or length');
 const length=bytes.readUInt32LE(12);if(bytes.readUInt32LE(16)!==0x4e4f534a||length%4||20+length>bytes.length)throw Error('Invalid GLB JSON chunk');
 const doc=JSON.parse(bytes.toString('utf8',20,20+length).trim());let offset=20+length,binBytes=0;
 while(offset<bytes.length){if(offset+8>bytes.length)throw Error('Truncated GLB chunk');const n=bytes.readUInt32LE(offset);if(n%4||offset+8+n>bytes.length)throw Error('Invalid GLB chunk length');if(bytes.readUInt32LE(offset+4)===0x004e4942)binBytes+=n;offset+=8+n;}
 const errors=[],warnings=[];let triangles=0;
 if(doc.asset?.version!=='2.0')errors.push('Expected glTF 2.0');
 if(!doc.meshes?.length)errors.push('No exported mesh geometry');
 for(const b of doc.buffers||[]){if(b.uri)errors.push('External geometry buffer: export a self-contained GLB');else if(b.byteLength>binBytes)errors.push('Geometry buffer exceeds binary chunk');}
 for(const v of doc.bufferViews||[])if((v.byteOffset||0)+v.byteLength>(doc.buffers?.[v.buffer]?.byteLength||0))errors.push('Buffer view out of bounds');
 for(const mesh of doc.meshes||[])for(const p of mesh.primitives||[]){const a=doc.accessors?.[p.attributes?.POSITION];if(!a||!a.count)errors.push('Missing vertex positions');const count=doc.accessors?.[p.indices]?.count||a?.count||0;triangles+=(p.mode??4)===4?count/3:[5,6].includes(p.mode)?Math.max(0,count-2):0;}
 if(triangles>target.maxTriangles)errors.push('Triangle budget exceeded: '+triangles+' / '+target.maxTriangles);
 for(const img of doc.images||[])if(img.uri&&!img.uri.startsWith('data:'))errors.push('External texture: '+img.uri);
 if(!doc.materials?.length)warnings.push('No exported materials');
 return {passed:errors.length===0,errors,warnings,triangles,meshCount:doc.meshes?.length||0,materialCount:doc.materials?.length||0,scope:'GLB container, buffer ranges, mesh counts, primitive triangle budget and embedded dependencies'};
}
export async function validateQuality(j,c){
 const pub=path.join(c.PUBLIC,j.id),target=j.qualityTarget||qualityTarget({},j.mode),report={schema:'asset-forge-quality-v1',target,checkedAt:new Date().toISOString(),passed:false,errors:[],warnings:[]};
 try{
  if(!j.modelUrl||!j.blendUrl)throw Error('This legacy batch lacks a single model/Blender pair; inspect its individual exports.');
  const glb=path.join(pub,path.basename(j.modelUrl)),blend=path.join(pub,path.basename(j.blendUrl));await fs.access(blend);
  Object.assign(report,inspectGLB(await fs.readFile(glb),target));
  const request=path.join(c.dir(j.id),'quality-request.json'),result=path.join(pub,'geometry-qa.json');
  await atomicJSON(request,{glb,report:result,target});
  await c.processRun(j,c.BLENDER,['--background','--factory-startup','--python-exit-code','1','--python',path.join(c.ROOT,'scripts/quality_blender.py'),'--',request],'','blender-quality',5*60*1000);
  const geometry=JSON.parse(await fs.readFile(result,'utf8'));report.geometry=geometry;report.errors.push(...geometry.errors);report.warnings.push(...geometry.warnings);report.passed=report.errors.length===0;
 }catch(e){report.errors.push(e.message);report.passed=false;}
 await atomicJSON(path.join(pub,'quality-report.json'),report);
 j.artifacts??={};j.artifacts.quality='/generated/jobs/'+j.id+'/quality-report.json';
 j.quality={passed:report.passed,status:report.passed?'awaiting_visual_review':'failed',errors:report.errors,warnings:report.warnings,checkedAt:report.checkedAt};
 return report;
}
