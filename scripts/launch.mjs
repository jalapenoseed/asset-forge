import {spawn} from 'node:child_process';
import path from 'node:path';
import {createRequire} from 'node:module';
import {loadRuntime} from './runtime.mjs';
const c=await loadRuntime(),require=createRequire(import.meta.url);
async function up(port,route,auth=false){try{const r=await fetch('http://127.0.0.1:'+port+route,{headers:auth?{Authorization:'Bearer '+c.token}:{},signal:AbortSignal.timeout(1500)});if(!r.ok)return false;return auth?(await r.json()).apiVersion===1:true;}catch{return false;}}
function launch(file,args=[]){const child=spawn(process.execPath,[file,...args],{cwd:c.root,detached:true,stdio:'ignore',windowsHide:true});child.on('error',e=>console.error(e.message));child.unref();}
if(!await up(c.port,'/v1/health',true))launch(path.join(c.root,'scripts/worker.mjs'));
if(!await up(c.widgetPort,'/'))launch(path.join(path.dirname(require.resolve('vite/package.json')),'bin/vite.js'),['--host',process.env.ASSET_FORGE_HOST||'0.0.0.0']);
const address='http://127.0.0.1:'+c.widgetPort;
for(let i=0;i<30&&!await up(c.widgetPort,'/');i++)await new Promise(r=>setTimeout(r,200));
console.log('Asset Forge: '+address);
const command=process.platform==='win32'?'cmd':process.platform==='darwin'?'open':'xdg-open';
const args=process.platform==='win32'?['/c','start','',address]:[address];const browser=spawn(command,args,{detached:true,stdio:'ignore'});browser.on('error',()=>console.log('Open '+address+' in your browser'));browser.unref();
