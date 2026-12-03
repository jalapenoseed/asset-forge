import {spawn} from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
const out=path.resolve('workspace-verification');await fs.mkdir(out,{recursive:true});
const profile=await fs.mkdtemp(path.join(os.tmpdir(),'forge-workspace-browser-'));
const proc=spawn('C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',['--headless=new','--remote-debugging-port=9346','--user-data-dir='+profile,'--no-first-run','--no-default-browser-check','--enable-unsafe-swiftshader','--window-size=1440,1000','about:blank'],{windowsHide:true,stdio:'ignore'});
const pause=ms=>new Promise(r=>setTimeout(r,ms));let tabs;for(let i=0;i<40;i++){try{tabs=await(await fetch('http://127.0.0.1:9346/json')).json();if(tabs.length)break;}catch{}await pause(250);}if(!tabs?.length)throw Error('Test browser did not start');
const ws=new WebSocket(tabs.find(t=>t.type==='page').webSocketDebuggerUrl);await new Promise(r=>ws.addEventListener('open',r,{once:true}));let seq=0;const calls=new Map(),errors=[];
ws.addEventListener('message',e=>{const m=JSON.parse(e.data);if(m.id){const p=calls.get(m.id);calls.delete(m.id);if(m.error)p.reject(Error(JSON.stringify(m.error)));else p.resolve(m.result);}else if(m.method==='Runtime.exceptionThrown')errors.push(m.params.exceptionDetails);});
const send=(method,params={})=>new Promise((resolve,reject)=>{const id=++seq;calls.set(id,{resolve,reject});ws.send(JSON.stringify({id,method,params}));});
const evaluate=async expression=>{const r=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw Error(JSON.stringify(r.exceptionDetails));return r.result.value;};
async function shot(name){const r=await send('Page.captureScreenshot',{format:'png'});await fs.writeFile(path.join(out,name+'.png'),Buffer.from(r.data,'base64'));}
async function until(expression){for(let i=0;i<80;i++){if(await evaluate(expression))return;await pause(250);}throw Error('Timed out: '+expression);}
const click=id=>evaluate(`document.querySelector(${JSON.stringify(id)}).click()`);
const revision=()=>evaluate('document.querySelector("#wsSaved").textContent');
async function act(fn){const before=await revision();await fn();await until('document.querySelector("#wsSaved").textContent.startsWith("Saved") && document.querySelector("#wsSaved").textContent !== '+JSON.stringify(before));}
const report={};let testId;await fs.rm(path.join(out,'Workspace_test.glb'),{force:true});
try{
 await send('Page.enable');await send('Runtime.enable');await send('Browser.setDownloadBehavior',{behavior:'allow',downloadPath:out});await send('Emulation.setDeviceMetricsOverride',{width:1440,height:1000,deviceScaleFactor:1,mobile:false});
 await send('Page.navigate',{url:'http://localhost:5290/'});await until('!!document.querySelector("#sceneWorkspace")');await click('#sceneWorkspace');await until('document.querySelector("#wsSaved").textContent.startsWith("Saved")');
 // Dedicated QA scene; preserve user scenes and assets.
 await click('#wsNew');await until('document.querySelector("#wsName").value==="Untitled scene"');testId=await evaluate('localStorage.getItem("forge-workspace-scene")');
 await act(()=>evaluate('document.querySelector("#wsName").value="Workspace test";document.querySelector("#wsName").dispatchEvent(new Event("change"))'));
 await act(()=>click('#wsAddTree'));assert.equal(await evaluate('document.querySelectorAll("#wsObjects button").length'),1);
 await act(()=>evaluate(`document.querySelector('[aria-label="position X"]').value='4';document.querySelector('[aria-label="position X"]').dispatchEvent(new Event('change'))`));
 assert.equal(await evaluate(`document.querySelector('[aria-label="position X"]').value`),'4');
 await act(()=>evaluate('[...document.querySelectorAll("#wsInspector button")].find(b=>b.textContent==="Duplicate").click()'));assert.equal(await evaluate('document.querySelectorAll("#wsObjects button").length'),2);
 await act(()=>click('#wsUndo'));assert.equal(await evaluate('document.querySelectorAll("#wsObjects button").length'),1);await act(()=>click('#wsRedo'));
 await act(()=>evaluate('document.querySelector("#wsLighting").value="sunset";document.querySelector("#wsLighting").dispatchEvent(new Event("change"))'));await click('#wsFit');await pause(400);await shot('workspace-desktop');
 await click('#wsExport');for(let i=0;i<40;i++){if((await fs.readdir(out)).includes('Workspace_test.glb'))break;await pause(250);}const bytes=await fs.readFile(path.join(out,'Workspace_test.glb'));assert.equal(bytes.readUInt32LE(0),0x46546c67);report.glbBytes=bytes.length;
 // Upload the exported GLB through the actual input, then place it.
 await send('DOM.enable');const dom=await send('DOM.getDocument');const input=await send('DOM.querySelector',{nodeId:dom.root.nodeId,selector:'#wsFile'});await act(()=>send('DOM.setFileInputFiles',{nodeId:input.nodeId,files:[path.join(out,'Workspace_test.glb')]}));assert.equal(await evaluate('document.querySelectorAll("#wsObjects button").length'),3);
 await evaluate('document.activeElement.blur()');const before=await revision();await evaluate(`(async()=>{const id=localStorage.getItem('forge-workspace-scene'),d=(await(await fetch('/api/workspace/scenes/'+id)).json()).document;return (await fetch('/api/workspace/scenes/'+id+'/commands',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({revision:d.revision,command:{op:'add',object:{kind:'box',name:'Agent placed crate',position:[-3,0,0]}}})})).status;})()`);await until('document.querySelector("#wsSaved").textContent!=='+JSON.stringify(before));report.agentSync=true;
 await send('Page.reload');await until('!!document.querySelector("#sceneWorkspace")');await click('#sceneWorkspace');await until('document.querySelector("#wsSaved").textContent.startsWith("Saved")');assert.equal(await evaluate('document.querySelectorAll("#wsObjects button").length'),4);report.persistence=true;
 await send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});await click('[data-ws-tab="inspect"]');await pause(300);await shot('workspace-mobile-edit');report.mobile=await evaluate('({width:document.querySelector("#forgeWorkspace").clientWidth,scroll:document.querySelector("#forgeWorkspace").scrollWidth})');assert.ok(report.mobile.scroll<=report.mobile.width+1);
 await click('[data-ws-tab="assets"]');await pause(200);await shot('workspace-mobile-assets');await click('[data-ws-tab="view"]');await pause(200);await shot('workspace-mobile-scene');
 report.errors=errors;assert.deepEqual(errors,[]);report.ok=true;console.log(JSON.stringify(report,null,2));await fs.writeFile(path.join(out,'browser-report.json'),JSON.stringify(report,null,2));
}catch(e){console.log('DIAGNOSTIC',await evaluate('({status:document.querySelector("#wsMessage")?.textContent, saved:document.querySelector("#wsSaved")?.textContent})').catch(()=>null));await shot('failure').catch(()=>{});throw e;}finally{ws.close();proc.kill();}
