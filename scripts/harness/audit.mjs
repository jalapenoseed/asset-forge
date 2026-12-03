import fs from 'node:fs/promises';
import path from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {catalog} from './catalog.mjs';
import {sourceFingerprint} from './engineering.mjs';
const exec=promisify(execFile);
export const requiredTools=['forge_create_job','forge_get_job','forge_build_job','forge_cancel_job','forge_retry_job','forge_validate_job','forge_job_logs','forge_job_events','forge_job_exports','forge_library'];
export async function audit(root){
 const read=p=>fs.readFile(path.join(root,p),'utf8').catch(()=>''),exists=async p=>!!await fs.stat(path.join(root,p)).catch(()=>null);
 const [worker,mcp,workspace,defs]=await Promise.all([read('scripts/worker.mjs'),read('scripts/mcp-server.mjs'),read('scripts/workspace/mcp-tools.mjs'),catalog(root)]);
 const tools=[...mcp.matchAll(/\['(forge_[a-z_]+)'/g),...workspace.matchAll(/\['(forge_[a-z_]+)'/g)].map(x=>x[1]);
 const missing=requiredTools.filter(x=>!tools.includes(x));
 let git={available:false},fingerprint=null;
 try{const [head,status,tracked]=await Promise.all(['rev-parse HEAD','status --short','ls-files'].map(cmd=>exec('git',cmd.split(' '),{cwd:root,maxBuffer:4e6})));
  const unsafe=tracked.stdout.split('\n').filter(x=>/^(jobs\/|public\/generated\/|imports\/|workspace\/|backup|\.forge\/)|(^|\/)\.env|forge.config.json/.test(x));
  git={available:true,head:head.stdout.trim(),changedFiles:status.stdout.trim().split('\n').filter(Boolean).length,unsafeTracked:unsafe};fingerprint=await sourceFingerprint(root);
 }catch(e){git.error=e.message;}
 const tests=(await fs.readdir(path.join(root,'tests'))).filter(x=>x.endsWith('.test.mjs'));
 const verificationDirs=(await fs.readdir(path.join(root,'.forge/engineering')).catch(()=>[])).filter(x=>x.startsWith('verification-'));
 let verification=null;
 for(const dir of verificationDirs){try{const r=JSON.parse(await read('.forge/engineering/'+dir+'/report.json'));if(r.fingerprint===fingerprint&&r.passed&&(!verification||r.checkedAt>verification.checkedAt))verification={...r,path:'.forge/engineering/'+dir+'/report.json'};}catch{}}
 const sizes=await Promise.all([...defs.roles,...defs.workflows].map(async d=>({name:d.name,bytes:Buffer.byteLength(await read(d.path))})));
 const small=sizes.every(x=>x.bytes>0&&x.bytes<=16000);
 const categories=[
  {name:'tool coverage',status:missing.length?'gap':'pass',evidence:{existingTools:tools.length,missingRequired:missing},limits:['Some specialized resource acquisition/review remains in the widget.']},
  {name:'QA/verification coverage',status:verification?'pass':'partial',evidence:{verification:verification?.path||null,humanApprovalGate:worker.includes("j.visualReview={approved:data.approved")},limits:['Visual quality requires human inspection; passing tests does not approve an asset.']},
  {name:'security',status:'partial',evidence:{generatedGate:worker.includes('guardedBlenderArgs'),runtimeAudit:await exists('scripts/harness/blender_runner.py')},limits:['AST checks and Python audit hooks are defense in depth, not an OS sandbox. Native Blender IO and extensions remain a residual risk. Trusted repository builders are not generated-code screened.']},
  {name:'recovery/resume behavior',status:verification?'pass':'partial',evidence:{workerLease:worker.includes('acquireWorkerLease'),resumePreserved:worker.includes('resumeBuild'),engineeringReceipts:await exists('scripts/harness/engineering.mjs'),regression:'tests/worker.test.mjs'},limits:['No arbitrary instruction-level Blender resume. Interrupted evidence locks require owner inspection.']},
  {name:'context efficiency',status:small?'pass':'gap',evidence:{roleCount:defs.roles.length,workflowCount:defs.workflows.length,maxCapabilityBytes:Math.max(...sizes.map(x=>x.bytes)),loadOnDemand:true}},
  {name:'reusable knowledge',status:await exists('scripts/harness/learning.mjs')?'pass':'gap',evidence:{source:'Existing Build Recipes and versioned resource usage',promotion:'Three distinct technically validated and visually approved jobs plus explicit recipe review'},limits:['Exact procedure matching only; promotion records data and does not execute code or install skills automatically.']},
  {name:'test coverage',status:verification?'pass':'partial',evidence:{testFiles:tests,verifiedCurrentSource:!!verification},limits:['Behavioral coverage; no claim of a line/branch coverage percentage.']},
  {name:'MCP coverage',status:missing.length?'gap':'pass',evidence:{existingTools:tools.filter(x=>!x.startsWith('forge_harness')),harnessTools:tools.filter(x=>x.startsWith('forge_harness')),transport:'Existing authenticated worker + stdio MCP'},limits:['Independent reviews are evidence-producing tasks; this harness does not silently spawn external agents.']},
  {name:'Git/change safety',status:git.available&&!git.unsafeTracked?.length?'pass':'gap',evidence:git,limits:['Local commits/bundles protect source. User assets stay on disk; an off-device data backup is separate.']},
  {name:'performance review',status:'partial',evidence:{verificationTimings:verification?.checks.map(x=>({name:x.name,durationMs:x.durationMs}))||[],mobileBudgets:await exists('scripts/mobile-preview.mjs')},limits:['Build/test timings are recorded. No FPS or memory improvement is claimed without representative device measurements.']}
 ];
 return {schema:'asset-forge-harness-audit-v1',version:'0.4.0',checkedAt:new Date().toISOString(),fingerprint,categories,summary:{pass:categories.filter(x=>x.status==='pass').length,partial:categories.filter(x=>x.status==='partial').length,gap:categories.filter(x=>x.status==='gap').length},scope:'Evidence inventory; pass means the documented control exists, not certification or visual approval.',visualApproved:false};
}
