import fs from 'node:fs/promises';
import path from 'node:path';
import {readJSON,atomicJSON,recordSuccessfulUse,validateMaterial,sha256,now} from './library.mjs';
export async function validateAndIngestJob(j,c){
 const pub=path.join(c.PUBLIC,j.id),pack=await readJSON(path.join(pub,'material-pack.json'),null);
 if(pack?.schema!=='asset-forge-material-pack-v2'||!j.blendUrl)return;
 const reportPath=path.join(pub,'library-qa.json');
 try{
  const blend=path.join(pub,path.basename(j.blendUrl)),glb=path.join(pub,path.basename(j.modelUrl));
  const bytes=await fs.readFile(glb);if(bytes.length<20||bytes.toString('ascii',0,4)!=='glTF'||bytes.readUInt32LE(4)!==2||bytes.readUInt32LE(8)!==bytes.length)throw Error('Invalid GLB container');
  for(const m of pack.materials.filter(m=>m.library_id)){const qa=await validateMaterial(m);if(!qa.passed)throw Error('Pinned material changed: '+qa.errors.join('; '));}
  for(const m of pack.models||[]){const qa=await (await import('./resource-models.mjs')).validateModel(m);if(!qa.passed)throw Error('Pinned model changed: '+qa.errors.join('; '));}
  const request=path.join(c.dir(j.id),'library-qa-request.json');await atomicJSON(request,{blend,pack:path.join(pub,'material-pack.json'),report:reportPath});
  await c.processRun(j,c.BLENDER,['--background','--factory-startup','--python-exit-code','1','--python',path.join(c.ROOT,'scripts/library_blender.py'),'--',request],'','blender-library-qa',5*60*1000);
  const report=await readJSON(reportPath);report.export_sha256=sha256(bytes);report.checked_at=now();await atomicJSON(reportPath,report);
  j.libraryIngestion=report.passed?{state:'complete',...await recordSuccessfulUse(c.ROOT,{...j,state:'complete'},pack,report)}:{state:'held',errors:report.errors};
 }catch(e){j.libraryIngestion={state:'held',errors:[e.message]};await atomicJSON(reportPath,{passed:false,errors:[e.message],scope:'Library ingestion held; exported files preserved'});}
 j.artifacts??={};j.artifacts.libraryQA='/generated/jobs/'+j.id+'/library-qa.json';
}
