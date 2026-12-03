import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {libraryRoot,atomicJSON,getResource} from '../library.mjs';
const digest=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const jobPattern=/^[a-f0-9-]{36}$/;
const normalize=s=>String(s).trim().replace(/\s+/g,' ');
export async function learningCandidates(root,jobs){
 const dir=path.join(libraryRoot(root),'Build Recipes'),groups=new Map(),warnings=[];
 const files=(await fs.readdir(dir).catch(e=>{if(e.code==='ENOENT')return [];throw e;})).filter(x=>/^[a-f0-9-]{36}\.json$/.test(x)).sort();
 if(files.length>500)warnings.push('Only first 500 recipes inspected; narrow/index the library before further scaling.');
 for(const file of files.slice(0,500)){
  try{
   const full=path.join(dir,file);if((await fs.stat(full)).size>1e6)continue;
   const recipe=JSON.parse(await fs.readFile(full,'utf8'));
   if(recipe.schema!=='asset-forge-build-recipe-v1'||recipe.qa?.passed!==true||!jobPattern.test(recipe.job_id)||file!==recipe.job_id+'.json')continue;
   const job=JSON.parse(await fs.readFile(path.join(jobs,recipe.job_id,'job.json'),'utf8'));
   if(job.id!==recipe.job_id||job.quality?.passed!==true)continue;
   const steps=(recipe.plan?.build_steps||[]).map(normalize).filter(Boolean);
   if(steps.length>100||steps.some(s=>s.length>1000)||steps.join('').length>20000){warnings.push(file+': oversized procedure requires manual review');continue;}
   if(!steps.length||JSON.stringify(steps)!==JSON.stringify((job.plan?.build_steps||[]).map(normalize).filter(Boolean)))continue;
   const resources=(recipe.resources||[]).map(x=>({id:x.id,version:x.version,fingerprint:x.fingerprint})).sort((a,b)=>String(a.id).localeCompare(String(b.id)));
   const id=digest({steps,resources});
   const group=groups.get(id)||{id,steps,resources,jobs:[],visuallyApprovedJobs:[],technicalSuccesses:0,visualApprovals:0};
   if(!group.jobs.includes(job.id)){
    group.jobs.push(job.id);group.technicalSuccesses++;
    if(job.state==='complete'&&job.visualReview?.approved===true){group.visualApprovals++;group.visuallyApprovedJobs.push(job.id);}
   }
   group.promotable=group.visualApprovals>=3;groups.set(id,group);
  }catch(e){warnings.push(file+': '+(e.code==='ENOENT'?'missing source job':'invalid recipe evidence'));}
 }
 return {candidates:[...groups.values()].sort((a,b)=>b.visualApprovals-a.visualApprovals||b.technicalSuccesses-a.technicalSuccesses),warnings};
}
export async function promoteLearning(root,jobs,id,{reviewer,note}){
 if(!/^[a-f0-9]{64}$/.test(id)||typeof reviewer!=='string'||!reviewer.trim()||typeof note!=='string'||note.trim().length<20)throw Error('Candidate ID, reviewer and review note required');
 const candidate=(await learningCandidates(root,jobs)).candidates.find(c=>c.id===id);
 if(!candidate?.promotable)throw Error('Promotion requires three distinct technically validated and visually approved source jobs');
 for(const ref of candidate.resources){
  const resource=await getResource(root,ref.id,ref.version);
  if(resource.status!=='approved'||resource.archived||resource.fingerprint!==ref.fingerprint)throw Error('Pinned resource is not currently approved or changed');
 }
 const result={schema:'asset-forge-learned-procedure-v1',...candidate,reviewer:reviewer.trim(),note:note.slice(0,2000),reviewedAt:new Date().toISOString(),automaticExecution:false,visualApprovalInherited:false};
 const folder=path.join(libraryRoot(root),'Build Recipes','promoted');await fs.mkdir(folder,{recursive:true});
 // Immutable promotion receipt; never overwrite source recipes or executable skills.
 await fs.writeFile(path.join(folder,id+'.json'),JSON.stringify(result,null,2),{flag:'wx'});return result;
}
export async function reusableLearning(root,jobs,query=''){
 const {candidates}=await learningCandidates(root,jobs),terms=normalize(query).toLowerCase().split(/\W+/).filter(x=>x.length>3);
 const dir=path.join(libraryRoot(root),'Build Recipes','promoted'),result=[];
 for(const c of candidates.filter(x=>x.promotable)){
  try{const receipt=JSON.parse(await fs.readFile(path.join(dir,c.id+'.json'),'utf8'));
   if(receipt.schema!=='asset-forge-learned-procedure-v1'||receipt.id!==c.id||receipt.automaticExecution!==false)continue;
   let approved=true;for(const ref of c.resources){const r=await getResource(root,ref.id,ref.version);if(r.status!=='approved'||r.archived||r.fingerprint!==ref.fingerprint)approved=false;}
   if(!approved)continue;
   const score=terms.filter(t=>c.steps.join(' ').toLowerCase().includes(t)).length;
   if(terms.length&&!score)continue;
   result.push({id:c.id,steps:c.steps.slice(0,8).map(s=>s.slice(0,300)),resources:c.resources.slice(0,8),visualApprovals:c.visualApprovals,score,summaryOnly:true,fullProcedure:'Build Recipes/promoted/'+c.id+'.json'});
  }catch(e){if(e.code!=='ENOENT')continue;}
 }
 return result.sort((a,b)=>b.score-a.score).slice(0,3);
}
