#!/usr/bin/env node
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {audit} from './audit.mjs';
import {catalog,loadCapability} from './catalog.mjs';
import {verify} from './verify.mjs';
import {startRun,getRun,recordEvidence} from './engineering.mjs';
import {learningCandidates,promoteLearning} from './learning.mjs';
import {loadRuntime} from '../runtime.mjs';
import {atomicJSON} from '../library.mjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
const [command,...args]=process.argv.slice(2);
try{
 let result;
 if(command==='audit'){result=await audit(root);await atomicJSON(path.join(root,'.forge/harness-audit.json'),result);}
 else if(command==='catalog')result=await catalog(root);
 else if(command==='context')result=await loadCapability(root,args[0]);
 else if(command==='verify'){result=await verify(root);if(!result.passed)process.exitCode=1;}
 else if(command==='start')result=await startRun(root,{request:args[0],author:args[1]});
 else if(command==='status')result=await getRun(root,args[0]);
 else if(command==='record'){
  const evidence=JSON.parse(await fs.readFile(path.resolve(args[1]),'utf8'));
  result=await recordEvidence(root,args[0],evidence,await loadRuntime());
 }else if(command==='learning'||command==='promote'){
  const c=await loadRuntime();process.env.ASSET_FORGE_DATA_ROOT=c.dataRoot;
  result=command==='learning'?await learningCandidates(root,c.jobs):await promoteLearning(root,c.jobs,args[0],{reviewer:args[1],note:args[2]});
 }else result={usage:['audit','catalog','context <capability>','verify','start "request" "author"','status <run-id>','record <run-id> <evidence.json>','learning','promote <candidate-id> "reviewer" "review note"'],note:'No deploy, arbitrary shell, asset approval or automatic recipe execution commands.'};
 console.log(JSON.stringify(result,null,2));
}catch(e){console.error(e.message);process.exitCode=1;}
