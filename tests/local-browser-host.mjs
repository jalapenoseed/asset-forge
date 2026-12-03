// Explicit host-browser check. Uses isolated data, ports and a fresh Edge profile.
import {spawn} from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import assert from 'node:assert/strict';
const out=path.resolve('.forge/local-ui');await fs.mkdir(out,{recursive:true});
const data=await fs.mkdtemp(path.join(os.tmpdir(),'forge-local-browser-'));
const pause=ms=>new Promise(r=>setTimeout(r,ms));
async function port(){const s=net.createServer();await new Promise(r=>s.listen(0,'127.0.0.1',r));const p=s.address().port;await new Promise(r=>s.close(r));return p;}
const workerPort=await port(),widgetPort=await port(),debugPort=await port();
const env={...process.env,ASSET_FORGE_DATA_ROOT:data,ASSET_FORGE_JOBS:path.join(data,'jobs'),ASSET_FORGE_PUBLIC:path.join(data,'public/generated/jobs'),ASSET_FORGE_PORT:String(workerPort),ASSET_FORGE_WIDGET_PORT:String(widgetPort),ASSET_FORGE_TOKEN:'d'.repeat(64)};
const children=[];let ws,output='';
function child(file,args){const p=spawn(file,args,{env,windowsHide:true,stdio:['ignore','pipe','pipe']});p.stdout.on('data',b=>output+=b);p.stderr.on('data',b=>output+=b);children.push(p);return p;}
let seq=0;const calls=new Map(),errors=[];
const send=(method,params={})=>new Promise((resolve,reject)=>{const id=++seq;calls.set(id,{resolve,reject});ws.send(JSON.stringify({id,method,params}));});
const evaluate=async expression=>{const r=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw Error(JSON.stringify(r.exceptionDetails));return r.result.value;};
async function until(expression){for(let i=0;i<160;i++){if(await evaluate(expression))return;await pause(250);}throw Error('Timed out '+expression);}
const click=id=>evaluate('document.querySelector('+JSON.stringify(id)+').click()');
async function shot(name){const r=await send('Page.captureScreenshot',{format:'png'});await fs.writeFile(path.join(out,name+'.png'),Buffer.from(r.data,'base64'));}
const report={};
try{
 child(process.execPath,['scripts/worker.mjs']);
 child(process.execPath,['node_modules/vite/bin/vite.js','--host','127.0.0.1','--port',String(widgetPort)]);
 for(let i=0;i<80;i++){try{if((await fetch('http://127.0.0.1:'+widgetPort)).ok)break;}catch{}await pause(250);}
 child('C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',['--headless=new','--remote-debugging-port='+debugPort,'--user-data-dir='+path.join(data,'edge'),'--no-first-run','--no-default-browser-check','--enable-unsafe-swiftshader','--window-size=1440,1000','about:blank']);
 let tabs;for(let i=0;i<80;i++){try{tabs=await(await fetch('http://127.0.0.1:'+debugPort+'/json')).json();if(tabs.length)break;}catch{}await pause(250);}
 if(!tabs?.length)throw Error('Test browser unavailable: '+output);
 ws=new WebSocket(tabs.find(t=>t.type==='page').webSocketDebuggerUrl);await new Promise(r=>ws.addEventListener('open',r,{once:true}));
 ws.addEventListener('message',e=>{const m=JSON.parse(e.data);if(m.id){const p=calls.get(m.id);calls.delete(m.id);m.error?p.reject(Error(JSON.stringify(m.error))):p.resolve(m.result);}else if(m.method==='Runtime.exceptionThrown')errors.push(m.params.exceptionDetails);});
 await send('Page.enable');await send('Runtime.enable');await send('Emulation.setDeviceMetricsOverride',{width:1440,height:1000,deviceScaleFactor:1,mobile:false});
 await send('Page.navigate',{url:'http://127.0.0.1:'+widgetPort});await until('!!document.querySelector("#localBuilders")');
 await click('#localBuilders');await until('!document.querySelector("#localSubmit").disabled');
 assert.match(await evaluate('document.querySelector("#localMessage").textContent'),/Ready/);
 await shot('desktop');
 // Delayed rejection proves immediate acknowledgement, double-click protection and error recovery.
 await evaluate(`window.originalFetch=window.fetch;window.submits=0;window.fetch=async(url,options)=>{if(url==='/api/forge/jobs'&&options?.method==='POST'){window.submits++;await new Promise(r=>setTimeout(r,800));throw Error('Test connection interrupted');}return originalFetch(url,options);};document.querySelector('#localSubmit').click();document.querySelector('#localSubmit').click();`);
 assert.equal(await evaluate('document.querySelector("#localSubmit").textContent'),'SUBMITTING…');
 assert.equal(await evaluate('document.querySelector("#localForm").getAttribute("aria-busy")'),'true');
 await until('document.querySelector("#localMessage").dataset.tone==="error"');
 assert.equal(await evaluate('window.submits'),1);
 assert.match(await evaluate('document.querySelector("#localMessage").textContent'),/Recent Jobs/);
 assert.equal(await evaluate('document.querySelector("#localSubmit").disabled'),false);
 await shot('error-recovery');await evaluate('window.fetch=window.originalFetch');
 await send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});
 await evaluate('document.querySelector("#localKind").value="foliage";document.querySelector("#localKind").dispatchEvent(new Event("change"))');
 // Switching presets must not leave an invisible invalid seed blocking submission.
 await evaluate('document.querySelector("#localSeed").value="-1";document.querySelector("#localKind").value="material";document.querySelector("#localKind").dispatchEvent(new Event("change"))');
 assert.equal(await evaluate('document.querySelector("#localForm").checkValidity()'),true);
 await evaluate('document.querySelector("#localKind").value="foliage";document.querySelector("#localKind").dispatchEvent(new Event("change"))');
 await shot('mobile');
 report.mobile=await evaluate('({width:document.querySelector("#localBuildersPanel").clientWidth,scroll:document.querySelector("#localBuildersPanel").scrollWidth})');
 assert.ok(report.mobile.scroll<=report.mobile.width+1);
 await click('#localSubmit');await until('document.querySelector("#status").textContent==="REVIEW EXPORT"');
 assert.match(await evaluate('document.querySelector("#assetInfo").textContent'),/NO AI/);
 assert.ok(await evaluate('[...document.querySelectorAll("#qualityReview button")].some(b=>b.textContent==="APPROVE APPEARANCE")'));
 assert.equal(await evaluate('document.querySelector("#prompt").disabled'),true);
 await send('Emulation.setDeviceMetricsOverride',{width:1440,height:1000,deviceScaleFactor:1,mobile:false});
 await pause(1000);await shot('foliage-review');
 await click('#localSettings');await until('!document.querySelector("#localSubmit").disabled');
 assert.equal(await evaluate('document.querySelector("#localKind").value'),'foliage');
 assert.equal(await evaluate('document.querySelector("#localSize").value'),'4');
 await click('#localClose');await click('#back');
 await evaluate('document.querySelector("[data-mode=new]").click()');
 assert.equal(await evaluate('document.querySelector("#prompt").disabled'),false);
 // An older/offline worker must block submission with an actionable message.
 await click('#back');await evaluate(`window.fetch=async(url,o)=>url==='/api/forge/health'?new Response(JSON.stringify({ok:true}),{status:200}):originalFetch(url,o)`);
 await click('#localBuilders');await until('document.querySelector("#localMessage").dataset.tone==="error"');
 assert.equal(await evaluate('document.querySelector("#localSubmit").disabled'),true);
 assert.match(await evaluate('document.querySelector("#localMessage").textContent'),/restart/);
 report.errors=errors;assert.deepEqual(errors,[]);report.ok=true;report.jobCount=(await fs.readdir(path.join(data,'jobs'))).filter(x=>!x.startsWith('.')).length;assert.equal(report.jobCount,1);
 await fs.writeFile(path.join(out,'report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report));
}catch(e){if(ws)await shot('failure').catch(()=>{});console.error(output.slice(-4000));throw e;}
finally{ws?.close();await Promise.all(children.map(p=>new Promise(r=>{if(p.exitCode!==null)return r();p.once('exit',r);p.kill();})));/* Keep isolated outputs with evidence for inspection; never touch production jobs. */await fs.writeFile(path.join(out,'isolated-data.txt'),data);}
