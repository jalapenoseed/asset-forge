import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {fileURLToPath} from 'node:url';
import {randomBytes,timingSafeEqual} from 'node:crypto';
import {spawn} from 'node:child_process';
export const projectRoot=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
export const configPath=path.join(projectRoot,'forge.config.json');
const exists=async p=>!!p&&await fs.access(p).then(()=>true,()=>false);
async function onPath(name){for(const dir of (process.env.PATH||'').split(path.delimiter)){const p=path.join(dir,name);if(await exists(p))return p;}return null;}
export async function detectBlender(){
 const found=await onPath(process.platform==='win32'?'blender.exe':'blender');if(found)return found;
 if(process.platform==='darwin'&&await exists('/Applications/Blender.app/Contents/MacOS/Blender'))return '/Applications/Blender.app/Contents/MacOS/Blender';
 const base=path.join(process.env.ProgramFiles||'C:/Program Files','Blender Foundation');
 const dirs=await fs.readdir(base).catch(()=>[]);for(const d of dirs.sort((a,b)=>b.localeCompare(a,undefined,{numeric:true}))){const p=path.join(base,d,'blender.exe');if(await exists(p))return p;}return null;
}
export async function detectCodex(){
 const candidates=[path.join(os.homedir(),'AppData/Roaming/npm/node_modules/@openai/codex/bin/codex.js'),path.resolve(path.dirname(process.execPath),'../lib/node_modules/@openai/codex/bin/codex.js')];
 for(const p of candidates)if(await exists(p))return p;
 const p=await onPath('codex');return p?await fs.realpath(p):null;
}
export async function loadRuntime({root=projectRoot,env=process.env}={}){
 let saved={};try{saved=JSON.parse(await fs.readFile(path.join(root,'forge.config.json'),'utf8'));}catch(e){if(e.code!=='ENOENT')throw e;}
 const positive=(v,f,max)=>{const n=Number(v??f);if(!Number.isInteger(n)||n<1||n>max)throw Error('Invalid runtime numeric setting');return n;};
 const resolve=p=>path.resolve(root,p);
 const dataRoot=resolve(env.ASSET_FORGE_DATA_ROOT||saved.dataRoot||'.');
 const config={root,dataRoot,generated:path.join(dataRoot,'public/generated'),jobs:resolve(env.ASSET_FORGE_JOBS||saved.jobs||path.join(dataRoot,'jobs')),blender:env.ASSET_FORGE_BLENDER||saved.blender||await detectBlender(),codex:env.ASSET_FORGE_CODEX||saved.codex||await detectCodex(),port:positive(env.ASSET_FORGE_PORT||saved.port,5292,65535),widgetPort:positive(saved.widgetPort,5290,65535),buildConcurrency:positive(saved.buildConcurrency,1,4),planConcurrency:positive(saved.planConcurrency,1,2)};
 const tokenFile=path.join(root,'.forge','token');await fs.mkdir(path.dirname(tokenFile),{recursive:true});
 try{await fs.writeFile(tokenFile,randomBytes(32).toString('hex'),{flag:'wx',mode:0o600});}catch(e){if(e.code!=='EEXIST')throw e;}
 config.token=env.ASSET_FORGE_TOKEN||(await fs.readFile(tokenFile,'utf8')).trim();
 if(config.token.length<32)throw Error('Worker token must contain at least 32 characters');
 config.publicJobs=resolve(env.ASSET_FORGE_PUBLIC||path.join(config.generated,'jobs'));return config;
}
export const storageRoot=root=>process.env.ASSET_FORGE_DATA_ROOT||root;
export const isLoopback=ip=>['127.0.0.1','::1','::ffff:127.0.0.1'].includes(ip);
export function validToken(value,token){const a=Buffer.from(value||''),b=Buffer.from(token);return a.length===b.length&&timingSafeEqual(a,b);}
export function authorized(req,token){return validToken(String(req.headers.authorization||'').replace(/^Bearer /,''),token);}
export async function checkRuntime(c){
 const checks=[{name:'Node.js 22+',ok:Number(process.versions.node.split('.')[0])>=22,detail:process.version}];
 for(const [name,p] of [['Blender',c.blender],['Codex CLI',c.codex]])checks.push({name,ok:await exists(p),detail:p||'Not found; set its path in Setup'});
 for(const p of [c.jobs,c.generated]){try{await fs.mkdir(p,{recursive:true});const test=path.join(p,'.write-test-'+randomBytes(5).toString('hex'));await fs.writeFile(test,'ok',{flag:'wx'});await fs.unlink(test);checks.push({name:'Writable storage',ok:true,detail:p});}catch(e){checks.push({name:'Writable storage',ok:false,detail:e.message});}}
 return {ok:checks.every(x=>x.ok),checks,settings:{blender:c.blender,codex:c.codex,dataRoot:c.dataRoot,port:c.port,widgetPort:c.widgetPort,buildConcurrency:c.buildConcurrency,planConcurrency:c.planConcurrency},authentication:'Local worker bearer token; remote widget requires pairing',provider:'Codex CLI (separate sign-in required)',restartRequired:true};
}
export async function saveSettings(data){
 const keys=['blender','codex','dataRoot','port','widgetPort','buildConcurrency','planConcurrency'];const saved={};
 for(const key of keys)if(data[key]!==undefined){if(['blender','codex','dataRoot'].includes(key)){if(typeof data[key]!=='string'||!data[key].trim())throw Error('Invalid '+key);saved[key]=data[key].trim();}else{const max=key.endsWith('Concurrency')?(key==='buildConcurrency'?4:2):65535;if(!Number.isInteger(data[key])||data[key]<1||data[key]>max)throw Error('Invalid '+key);saved[key]=data[key];}}
 let previous={};try{previous=JSON.parse(await fs.readFile(configPath,'utf8'));}catch(e){if(e.code!=='ENOENT')throw e;}
 const temp=configPath+'.tmp';await fs.writeFile(temp,JSON.stringify({...previous,...saved},null,2));await fs.rename(temp,configPath);
 return {saved:true,restartRequired:true};
}
export async function acquireWorkerLease(jobs){
 await fs.mkdir(jobs,{recursive:true});const file=path.join(jobs,'.worker-lock');
 for(let attempt=0;attempt<2;attempt++){try{await fs.writeFile(file,JSON.stringify({pid:process.pid,created:new Date().toISOString()}),{flag:'wx'});return async()=>{const lock=JSON.parse(await fs.readFile(file,'utf8'));if(lock.pid===process.pid)await fs.unlink(file);};}catch(e){if(e.code!=='EEXIST')throw e;const lock=JSON.parse(await fs.readFile(file,'utf8'));let live=true;try{process.kill(lock.pid,0);}catch(err){if(err.code==='ESRCH')live=false;else throw err;}if(live)throw Error('A worker already owns this jobs folder (PID '+lock.pid+')');await fs.unlink(file);}}
 throw Error('Unable to acquire worker lease');
}
export function terminateTree(child){
 if(!child?.pid)return;
 if(process.platform==='win32'){const killer=spawn('taskkill',['/PID',String(child.pid),'/T','/F'],{windowsHide:true,stdio:'ignore'});killer.on('error',()=>child.kill());}
 else{try{process.kill(-child.pid,'SIGTERM');}catch{child.kill();}}
}
