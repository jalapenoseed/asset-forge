// Explicit host-browser check. Uses isolated data, ports and a fresh Edge profile.
import {spawn} from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import assert from 'node:assert/strict';
const out=path.resolve('.forge/scatter-ui');await fs.mkdir(out,{recursive:true});
const data=await fs.mkdtemp(path.join(os.tmpdir(),'forge-scatter-browser-'));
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

 await send('Page.enable');await send('Runtime.enable');await send('Browser.setDownloadBehavior',{behavior:'allow',downloadPath:out});
 await send('Emulation.setDeviceMetricsOverride',{width:1440,height:1000,deviceScaleFactor:1,mobile:false});
 await send('Page.navigate',{url:'http://127.0.0.1:'+widgetPort});await until('!!document.querySelector("#sceneWorkspace")');
 await click('#sceneWorkspace');await until('document.querySelector("#wsSaved").textContent.startsWith("Saved")');
 const saved=()=>evaluate('document.querySelector("#wsSaved").textContent');
 async function act(fn){const before=await saved();await fn();await until('document.querySelector("#wsSaved").textContent.startsWith("Saved") && document.querySelector("#wsSaved").textContent!=='+JSON.stringify(before));}
 const sceneDoc=()=>evaluate('(async()=>{const id=localStorage.getItem("forge-workspace-scene");return (await(await fetch("/api/workspace/scenes/"+id)).json()).document})()');
 await act(()=>evaluate('document.querySelector("#wsName").value="Scatter test";document.querySelector("#wsName").dispatchEvent(new Event("change"))'));
 await act(()=>click('#wsAddGrass'));await until('!!document.querySelector("[data-scatter=height]")');
 let doc=await sceneDoc();const grassId=doc.scene.objects[0].id,initialRevision=doc.revision;
 // Input previews before the server is asked to save.
 await evaluate('document.querySelector("[data-scatter=height]").value="1.2";document.querySelector("[data-scatter=height]").dispatchEvent(new Event("input"))');
 assert.match(await saved(),/Preview/);assert.equal((await sceneDoc()).revision,initialRevision);
 await act(()=>evaluate('document.querySelector("[data-scatter=height]").dispatchEvent(new Event("change"))'));
 assert.equal((await sceneDoc()).scene.objects[0].scatter.height,1.2);
 await act(()=>evaluate('document.querySelector("[data-scatter=density]").value="6";document.querySelector("[data-scatter=density]").dispatchEvent(new Event("input"));document.querySelector("[data-scatter=density]").dispatchEvent(new Event("change"))'));
 report.grassStats=await evaluate('document.querySelector("#wsLayerStats").textContent');
 await shot('grass-desktop');
 // A failed save must roll back the preview and offer explicit recovery.
 await evaluate(`window.originalFetch=window.fetch;window.failSave=true;window.fetch=async(url,o)=>{if(window.failSave&&String(url).endsWith('/commands')&&o?.method==='POST'){window.failSave=false;throw Error('Test save interrupted');}return originalFetch(url,o);};document.querySelector('[data-scatter=height]').value='2';document.querySelector('[data-scatter=height]').dispatchEvent(new Event('input'));document.querySelector('[data-scatter=height]').dispatchEvent(new Event('change'));`);
 await until('document.querySelector("#wsSaved").textContent==="Save not confirmed"');
 assert.equal((await sceneDoc()).scene.objects[0].scatter.height,1.2);
 assert.equal(await evaluate('document.querySelector("[data-scatter=height]").value'),'1.2');
 await evaluate('window.fetch=window.originalFetch');
 await act(()=>evaluate('[...document.querySelectorAll("#wsInspector button")].find(b=>b.textContent==="Retry changes").click()'));
 assert.equal((await sceneDoc()).scene.objects[0].scatter.height,2);
 // Paint and erase through real browser pointer events.
 await click('[data-paint=add]');
 const rect=await evaluate('(()=>{const r=document.querySelector("#wsStage canvas").getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()');
 async function strokeAt(x,y){await send('Input.dispatchMouseEvent',{type:'mousePressed',x,y,button:'left',clickCount:1});await send('Input.dispatchMouseEvent',{type:'mouseMoved',x:x+18,y,button:'left',buttons:1});await send('Input.dispatchMouseEvent',{type:'mouseReleased',x:x+18,y,button:'left',clickCount:1});}
 await act(()=>strokeAt(rect.x,rect.y));
 doc=await sceneDoc();assert.equal(doc.scene.objects[0].scatter.region,'paint');assert.ok(doc.scene.objects[0].scatter.stamps.length>0);
 report.paintedStats=await evaluate('document.querySelector("#wsLayerStats").textContent');
 await click('[data-paint=erase]');await act(()=>strokeAt(rect.x,rect.y));
 assert.ok((await sceneDoc()).scene.objects[0].scatter.stamps.some(s=>s.erase));
 await click('[data-paint=done]');await act(()=>click('#wsUndo'));
 assert.ok(!(await sceneDoc()).scene.objects[0].scatter.stamps.some(s=>s.erase));
 // An agent editing during a slider drag must produce a conflict, never a silent overwrite.
 await evaluate('document.querySelector("[data-scatter=height]").value="1";document.querySelector("[data-scatter=height]").dispatchEvent(new Event("input"))');
 await evaluate(`(async()=>{const id=localStorage.getItem('forge-workspace-scene'),d=(await(await fetch('/api/workspace/scenes/'+id)).json()).document;await fetch('/api/workspace/scenes/'+id+'/commands',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({revision:d.revision,command:{op:'rename',name:'Scatter test'}})});})()`);
 await evaluate('document.querySelector("[data-scatter=height]").dispatchEvent(new Event("change"))');await until('document.querySelector("#wsSaved").textContent==="Save not confirmed"');
 assert.match(await evaluate('document.querySelector("#wsMessage").textContent'),/changed elsewhere/);
 await evaluate('[...document.querySelectorAll("#wsInspector button")].find(b=>b.textContent==="Discard changes").click()');
 await act(()=>click('#wsAddRocks'));await shot('rocks-desktop');
 // Reload restores both layers and their parameters.
 await send('Page.reload');await until('!!document.querySelector("#sceneWorkspace")');await click('#sceneWorkspace');await until('document.querySelector("#wsObjects").children.length===2');
 assert.equal((await sceneDoc()).scene.objects.find(o=>o.id===grassId).scatter.height,2);
 await evaluate('document.querySelector("#wsObjects button").click()');
 await send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});await click('[data-ws-tab=inspect]');
 await shot('mobile-live-controls');
 report.mobile=await evaluate('({width:document.querySelector("#forgeWorkspace").clientWidth,scroll:document.querySelector("#forgeWorkspace").scrollWidth})');assert.ok(report.mobile.scroll<=report.mobile.width+1);
 await act(()=>evaluate('document.querySelector("[data-scatter=height]").value=".6";document.querySelector("[data-scatter=height]").dispatchEvent(new Event("input"));document.querySelector("[data-scatter=height]").dispatchEvent(new Event("change"))'));
 await send('Emulation.setDeviceMetricsOverride',{width:1440,height:1000,deviceScaleFactor:1,mobile:false});
 await fs.rm(path.join(out,'Scatter_test.glb'),{force:true});await click('#wsExport');for(let i=0;i<100;i++){if((await fs.readdir(out)).includes('Scatter_test.glb'))break;await pause(150);}
 const bytes=await fs.readFile(path.join(out,'Scatter_test.glb'));assert.equal(bytes.readUInt32LE(0),0x46546c67);
 const gltf=JSON.parse(bytes.toString('utf8',20,20+bytes.readUInt32LE(12)));assert.ok(!gltf.extensionsRequired?.includes('EXT_mesh_gpu_instancing'));assert.equal(gltf.nodes.filter(n=>n.extras?.scatterRecipe).length,2);
 report.exportBytes=bytes.length;
 // Create a small static GLB fixture, upload through the UI, then scatter its shelf model.
 const fixture=await evaluate('(async()=>{const THREE=await import("/node_modules/three/build/three.module.js"),{GLTFExporter}=await import("/node_modules/three/examples/jsm/exporters/GLTFExporter.js");const scene=new THREE.Scene(),mesh=new THREE.Mesh(new THREE.BoxGeometry(1,2,1),new THREE.MeshStandardMaterial({color:0x879765}));mesh.rotation.y=Math.PI/4;scene.add(mesh);return Array.from(new Uint8Array(await new GLTFExporter().parseAsync(scene,{binary:true})))})()');await fs.writeFile(path.join(out,'Static_fixture.glb'),Buffer.from(fixture));
 await send('DOM.enable');const dom=await send('DOM.getDocument'),input=await send('DOM.querySelector',{nodeId:dom.root.nodeId,selector:'#wsFile'});
 await act(()=>send('DOM.setFileInputFiles',{nodeId:input.nodeId,files:[path.join(out,'Static_fixture.glb')]}));
 await act(()=>evaluate('[...document.querySelectorAll("#wsResults button")].find(b=>b.textContent==="Scatter this model").click()'));
 await until('document.querySelector("#wsLayerStats")?.textContent.includes("instances")');
 const last=(await sceneDoc()).scene.objects.at(-1);assert.equal(last.kind,'scatter');assert.ok(last.assetId);
 report.modelStats=await evaluate('document.querySelector("#wsLayerStats").textContent');
 // Failed-save recovery must not strand the workspace if its layer is deleted.
 await evaluate(`window.originalFetch=window.fetch;window.failSave=true;window.fetch=async(url,o)=>{if(window.failSave&&String(url).endsWith('/commands')&&o?.method==='POST'){window.failSave=false;throw Error('Test save interrupted');}return originalFetch(url,o);};document.querySelector('[data-scatter=height]').value='2';document.querySelector('[data-scatter=height]').dispatchEvent(new Event('input'));document.querySelector('[data-scatter=height]').dispatchEvent(new Event('change'));`);
 await until('document.querySelector("#wsSaved").textContent==="Save not confirmed"');await evaluate('window.fetch=window.originalFetch');
 await act(()=>evaluate('[...document.querySelectorAll("#wsInspector button")].find(b=>b.textContent==="Delete").click()'));
 assert.ok(!(await sceneDoc()).scene.objects.some(o=>o.id===last.id));
 await click('#wsClose');await until('document.querySelector("#forgeWorkspace").classList.contains("hidden")');report.deletedFailedLayerRecovery=true;
 report.errors=errors;assert.deepEqual(errors,[]);report.ok=true;
 await fs.writeFile(path.join(out,'report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report));
}catch(e){if(ws)await shot('failure').catch(()=>{});console.error(output.slice(-4000));throw e;}
finally{ws?.close();await Promise.all(children.map(p=>new Promise(r=>{if(p.exitCode!==null)return r();p.once('exit',r);p.kill();})));/* Keep isolated outputs with evidence for inspection; never touch production jobs. */await fs.writeFile(path.join(out,'isolated-data.txt'),data);}
