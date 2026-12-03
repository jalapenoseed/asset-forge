import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {loadRuntime} from './runtime.mjs';
const c=await loadRuntime(),host=process.argv[2]||'127.0.0.1',job=process.argv[3];
if(!job)throw Error('Usage: node scripts/verify-mobile.mjs HOST JOB_ID');
const origin='http://'+host+':'+c.widgetPort,out=path.join(c.root,'verification');await fs.mkdir(out,{recursive:true});
const pause=ms=>new Promise(r=>setTimeout(r,ms));
async function until(fn,count=100){for(let i=0;i<count;i++){const r=await fn();if(r)return r;await pause(500);}throw Error('Verification timed out');}
const unpaired=await fetch(origin+'/api/forge/jobs');assert.equal(unpaired.status,401);
const profile=await fs.mkdtemp(path.join(os.tmpdir(),'forge-mobile-browser-'));
const browser=spawn('C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',['--headless=new','--remote-debugging-port=9342','--user-data-dir='+profile,'--no-first-run','--no-default-browser-check','--enable-unsafe-swiftshader','about:blank'],{stdio:'ignore',windowsHide:true});
let tabs;await until(async()=>{try{tabs=await(await fetch('http://127.0.0.1:9342/json')).json();return tabs.length;}catch{return false;}});
const ws=new WebSocket(tabs.find(t=>t.type==='page').webSocketDebuggerUrl);await new Promise(r=>ws.addEventListener('open',r,{once:true}));
let seq=0;const pending=new Map(),errors=[];
ws.addEventListener('message',e=>{const m=JSON.parse(e.data);if(m.id){const x=pending.get(m.id);pending.delete(m.id);m.error?x.reject(Error(JSON.stringify(m.error))):x.resolve(m.result);}else if(m.method==='Runtime.exceptionThrown')errors.push(m.params.exceptionDetails.text);});
const send=(method,params={})=>new Promise((resolve,reject)=>{const id=++seq;pending.set(id,{resolve,reject});ws.send(JSON.stringify({id,method,params}));});
async function evaluate(expression){const r=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw Error(r.exceptionDetails.text);return r.result.value;}
try{
 await send('Page.enable');await send('Runtime.enable');await send('Network.enable');
 await send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
 await send('Emulation.setTouchEmulationEnabled',{enabled:true});
 await send('Page.navigate',{url:origin});await until(()=>evaluate('!!document.querySelector("input[name=token]")'));
 await evaluate('document.querySelector("input[name=token]").value='+JSON.stringify(c.token)+';document.querySelector("form").submit()');
 await until(()=>evaluate('!!document.querySelector("#forgeSetup")'));
 await send('Page.navigate',{url:origin+'/?job='+job});
 await until(()=>evaluate('!!document.querySelector("#viewer canvas")'));
 await until(()=>evaluate('document.querySelector("#emptyViewer").classList.contains("hidden")'),300);
 const text=await evaluate('document.querySelector("#log").textContent');assert.match(text,/Phone preview/);
 const overflow=await evaluate('document.documentElement.scrollWidth>window.innerWidth+2');assert.equal(overflow,false);
 const pack=await evaluate('fetch("/api/forge/resource-packs").then(r=>r.json()).then(j=>j.ok)');assert.equal(pack,true,'Resource packs remain available');
 await fs.writeFile(path.join(out,'mobile.png'),Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'));
 // Reload exercises cached preview retrieval, not a second optimizer job.
 await evaluate('document.querySelector("#reload").click()');await pause(1000);await until(()=>evaluate('document.querySelector("#emptyViewer").classList.contains("hidden")'));
 await send('Emulation.setDeviceMetricsOverride',{width:1200,height:900,deviceScaleFactor:1,mobile:false});await send('Emulation.setTouchEmulationEnabled',{enabled:false});
 await send('Page.navigate',{url:origin});await until(()=>evaluate('!!document.querySelector("#forgeSetup")'));
 await evaluate('document.querySelector("#forgeSetup").click()');await pause(1200);assert.equal(await evaluate('!document.querySelector("#setupPanel").classList.contains("hidden")'),true);
 await fs.writeFile(path.join(out,'desktop-setup.png'),Buffer.from((await send('Page.captureScreenshot',{format:'png'})).data,'base64'));
 assert.equal(errors.length,0,JSON.stringify(errors));const report={passed:true,origin,job,mobileOverflow:overflow,browserErrors:errors,resourcePacks:pack,preview:text};await fs.writeFile(path.join(out,'mobile-report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report));
}finally{try{await send('Browser.close');}catch{}ws.close();browser.kill();}
