// Explicit host-browser check. Uses isolated data, ports and a fresh Edge profile.
import {spawn} from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import assert from 'node:assert/strict';
const out=path.resolve('.forge/parts-ui');await fs.mkdir(out,{recursive:true});
const data=await fs.mkdtemp(path.join(os.tmpdir(),'forge-parts-browser-'));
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
 const byText=text=>evaluate('[...document.querySelectorAll("#wsInspector button")].find(b=>b.textContent==='+JSON.stringify(text)+').click()');
 await act(()=>evaluate('document.querySelector("#wsName").value="Parts test";document.querySelector("#wsName").dispatchEvent(new Event("change"))'));
 const fixture=await evaluate('(async()=>{const THREE=await import("/node_modules/three/build/three.module.js"),{GLTFExporter}=await import("/node_modules/three/examples/jsm/exporters/GLTFExporter.js");const s=new THREE.Scene(),g=new THREE.Group();g.name="PackGroup";for(const [name,x,color]of [["RedCrate",0,0xff5555],["BlueCrate",4,0x5555ff]]){const m=new THREE.Mesh(new THREE.BoxGeometry(2,2,2),new THREE.MeshStandardMaterial({color}));m.position.set(x,1,0);m.name=name;g.add(m);}s.add(g);return Array.from(new Uint8Array(await new GLTFExporter().parseAsync(s,{binary:true})))})()');await fs.writeFile(path.join(out,'Pack_fixture.glb'),Buffer.from(fixture));
 await send('DOM.enable');const dom=await send('DOM.getDocument'),input=await send('DOM.querySelector',{nodeId:dom.root.nodeId,selector:'#wsFile'});
 await act(()=>send('DOM.setFileInputFiles',{nodeId:input.nodeId,files:[path.join(out,'Pack_fixture.glb')]}));
 await until('document.querySelectorAll("[data-part-path]").length>=4');
 const paths=await evaluate('Object.fromEntries([...document.querySelectorAll("[data-part-path]")].map(b=>[b.textContent.split(" · ")[0],b.dataset.partPath]))');
 const choose=name=>click('[data-part-path="'+paths[name]+'"]');
 await choose('RedCrate');await byText('Frame part');await click('#wsPartMode');
 // Real viewport click chooses the framed mesh, not its containing pack.
 const point=await evaluate('(()=>{const r=document.querySelector("#wsStage canvas").getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()');
 await send('Input.dispatchMouseEvent',{type:'mousePressed',...point,button:'left',clickCount:1});await send('Input.dispatchMouseEvent',{type:'mouseReleased',...point,button:'left',clickCount:1});
 await until('document.querySelector("#wsSelectionLabel").textContent.includes("RedCrate")');report.viewportSelection=true;
 await act(()=>evaluate(`const i=document.querySelector('[aria-label="Part position Y"]');i.value="3";i.dispatchEvent(new Event("change"))`));
 assert.equal((await sceneDoc()).scene.objects[0].partEdits.find(e=>e.path===paths.RedCrate).position[1],3);assert.equal(await evaluate('[...document.querySelectorAll("#wsInspector button")].find(b=>b.textContent==="Remove part").disabled'),false);
 await choose('BlueCrate');await act(()=>click('#wsRemoveSelection'));
 assert.equal((await sceneDoc()).scene.objects[0].partEdits.find(e=>e.path===paths.BlueCrate).removed,true);
 await shot('desktop-parts');
 await act(()=>click('#wsUndo'));assert.ok(!(await sceneDoc()).scene.objects[0].partEdits.some(e=>e.path===paths.BlueCrate&&e.removed));
 await act(()=>click('#wsRedo'));
 // Reload and exported GLB must retain the removed part and moved sibling.
 await send('Page.reload');await until('!!document.querySelector("#sceneWorkspace")');await click('#sceneWorkspace');await until('document.querySelector("#wsObjects").children.length===1');await click('#wsObjects button');await until('document.querySelectorAll("[data-part-path]").length>=4');
 await choose('BlueCrate');assert.match(await evaluate('document.querySelector("[data-part-path="+JSON.stringify('+JSON.stringify(paths.BlueCrate)+')+"]").textContent'),/removed/);
 await fs.rm(path.join(out,'Parts_test.glb'),{force:true});await click('#wsExport');for(let i=0;i<100;i++){if((await fs.readdir(out)).includes('Parts_test.glb'))break;await pause(150);}
 const bytes=await fs.readFile(path.join(out,'Parts_test.glb')),gltf=JSON.parse(bytes.toString('utf8',20,20+bytes.readUInt32LE(12)));
 assert.ok(!gltf.nodes.some(n=>n.name==='BlueCrate'));const red=gltf.nodes.find(n=>n.name==='RedCrate');assert.ok(red);assert.equal(red.matrix[13],3);report.exportBytes=bytes.length;
 // Original shelf remains unchanged, and restore clears the override.
 const original=JSON.parse(Buffer.from(fixture).toString('utf8',20,20+Buffer.from(fixture).readUInt32LE(12)));assert.ok(original.nodes.some(n=>n.name==='BlueCrate'));
 await act(()=>byText('Restore / reset part'));assert.ok(!(await sceneDoc()).scene.objects[0].partEdits.some(e=>e.path===paths.BlueCrate));
 // A failed part save restores known saved state and allows another edit.
 await evaluate('window.originalFetch=window.fetch;window.failSave=true;window.fetch=async(url,o)=>{if(window.failSave&&String(url).endsWith("/commands")&&o?.method==="POST"){window.failSave=false;throw Error("Test interrupted");}return originalFetch(url,o);};document.querySelector("#wsRemoveSelection").click()');
 await until('document.querySelector("#wsSaved").textContent==="Part save not confirmed"');await evaluate('window.fetch=window.originalFetch');assert.ok(!(await sceneDoc()).scene.objects[0].partEdits.some(e=>e.path===paths.BlueCrate));
 await act(()=>click('#wsRemoveSelection'));report.failedSaveRecovery=true;
 // A lost POST response after a committed save is reconciled by the recovery GET.
 await evaluate('window.originalFetch=window.fetch;window.failSave=true;window.fetch=async(url,o)=>{const response=await originalFetch(url,o);if(window.failSave&&String(url).endsWith("/commands")&&o?.method==="POST"){window.failSave=false;throw Error("Lost response after commit");}return response;};');
 await act(()=>byText('Restore / reset part'));await evaluate('window.fetch=window.originalFetch');assert.match(await evaluate('document.querySelector("#wsMessage").textContent'),/confirmed after/);assert.equal(await evaluate('[...document.querySelectorAll("#wsInspector button")].find(b=>b.textContent==="Remove part").disabled'),false);report.lostResponseRecovery=true;
 // The cached shelf bytes themselves still contain both parts.
 const assetId=(await sceneDoc()).scene.objects[0].assetId;
 const shelfBytes=await evaluate('(async()=>{const a=(await(await fetch("/api/workspace/assets")).json()).assets.find(a=>a.id==='+JSON.stringify(assetId)+');return Array.from(new Uint8Array(await(await fetch(a.url)).arrayBuffer()))})()');
 assert.deepEqual(shelfBytes,fixture);report.sourceUnchanged=true;
 // Group removal and restoration cover the complete subtree.
 await choose('PackGroup');await act(()=>click('#wsRemoveSelection'));assert.equal((await sceneDoc()).scene.objects[0].partEdits.find(e=>e.path===paths.PackGroup).removed,true);
 await act(()=>byText('Restore / reset part'));
 await send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});await click('[data-ws-tab=tools]');await shot('mobile-tools');
 report.mobile=await evaluate('({width:document.querySelector("#forgeWorkspace").clientWidth,scroll:document.querySelector("#forgeWorkspace").scrollWidth,tools:getComputedStyle(document.querySelector("#wsToolPanel")).display})');assert.equal(report.mobile.width,report.mobile.scroll);assert.notEqual(report.mobile.tools,'none');
 await click('[data-ws-tab=inspect]');await choose('RedCrate');await shot('mobile-parts');
 await click('[data-ws-tab=assets]');assert.equal(await evaluate('document.querySelector("#wsAssetShelf").hidden'),false);
 report.errors=errors;assert.deepEqual(errors,[]);report.ok=true;await fs.writeFile(path.join(out,'report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report));
}catch(e){if(ws)await shot('failure').catch(()=>{});console.error(output.slice(-4000));throw e;}
finally{ws?.close();await Promise.all(children.map(p=>new Promise(r=>{if(p.exitCode!==null)return r();p.once('exit',r);p.kill();})));/* Keep isolated outputs with evidence for inspection; never touch production jobs. */await fs.writeFile(path.join(out,'isolated-data.txt'),data);}
