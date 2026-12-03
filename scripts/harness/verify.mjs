import fs from 'node:fs/promises';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {atomicJSON} from '../library.mjs';
import {sourceFingerprint} from './engineering.mjs';
export async function verify(root){
 const output=path.join(root,'.forge','engineering','verification-'+randomUUID());await fs.mkdir(output,{recursive:true});
 const fingerprint=await sourceFingerprint(root),checks=[];
 for(const [name,args] of [['tests',['scripts/run-tests.mjs']],['build',['--input-type=module','-e',"import {build} from 'vite'; await build({root:process.cwd(),build:{outDir:process.argv[1],copyPublicDir:false}})",path.join(output,'build')]]]){
  const started=Date.now();let log='',tail='';
  const code=await new Promise(resolve=>{
   const child=spawn(process.execPath,args,{cwd:root,windowsHide:true,stdio:['ignore','pipe','pipe']});
   for(const stream of [child.stdout,child.stderr])stream.on('data',b=>{log=(log+b.toString()).slice(-10000000);tail=(tail+b.toString()).slice(-2000);});
   child.on('error',e=>{tail+=e.message;resolve(-1);});child.on('close',c=>resolve(c??-1));
  });
  await fs.writeFile(path.join(output,name+'.log'),log);checks.push({name,exitCode:code,passed:code===0,durationMs:Date.now()-started,log:path.relative(root,path.join(output,name+'.log')),tail});
  if(code!==0)break;
 }
 const unchanged=await sourceFingerprint(root)===fingerprint;
 const report={schema:'asset-forge-verification-v1',fingerprint,checkedAt:new Date().toISOString(),checks,sourceUnchanged:unchanged,passed:unchanged&&checks.length===2&&checks.every(x=>x.passed),visualApproved:false};
 const file=path.join(output,'report.json');await atomicJSON(file,report);
 return {file,...report};
}
