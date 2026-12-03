import {spawn} from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
const out=path.resolve('pagosa-verification');await fs.mkdir(out,{recursive:true});
const profile=await fs.mkdtemp(path.join(os.tmpdir(),'pagosa-browser-'));
const proc=spawn('C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',['--headless=new','--remote-debugging-port=9337','--user-data-dir='+profile,'--no-first-run','--no-default-browser-check','--enable-unsafe-swiftshader','--window-size=1440,1000','about:blank'],{windowsHide:true,stdio:'ignore'});
const pause=ms=>new Promise(r=>setTimeout(r,ms));let tabs;
for(let i=0;i<40;i++){try{tabs=await(await fetch('http://127.0.0.1:9337/json')).json();if(tabs.length)break;}catch{}await pause(250);}
if(!tabs?.length)throw Error('Test browser did not start');
const ws=new WebSocket(tabs.find(t=>t.type==='page').webSocketDebuggerUrl);await new Promise(r=>ws.addEventListener('open',r,{once:true}));
let seq=0;const calls=new Map(),errors=[];
ws.addEventListener('message',e=>{const m=JSON.parse(e.data);if(m.id){const p=calls.get(m.id);calls.delete(m.id);if(m.error)p.reject(Error(JSON.stringify(m.error)));else p.resolve(m.result);}else if(m.method==='Runtime.exceptionThrown')errors.push(m.params.exceptionDetails);});
const send=(method,params={})=>new Promise((resolve,reject)=>{const id=++seq;calls.set(id,{resolve,reject});ws.send(JSON.stringify({id,method,params}));});
const evaluate=async expression=>{const r=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw Error(JSON.stringify(r.exceptionDetails));return r.result.value;};
async function shot(name){const r=await send('Page.captureScreenshot',{format:'png'});await fs.writeFile(path.join(out,name+'.png'),Buffer.from(r.data,'base64'));}
try{
 await send('Page.enable');await send('Runtime.enable');await send('Emulation.setDeviceMetricsOverride',{width:1440,height:1000,deviceScaleFactor:1,mobile:false});
 await send('Page.navigate',{url:'http://localhost:5290/'});await pause(3500);
 const buttons=await evaluate('[...document.querySelectorAll("button")].map(b=>b.textContent)');if(!buttons.some(b=>b.includes('BUILDINGS / CITY IMPORT')))throw Error('City button missing');
 await evaluate('[...document.querySelectorAll("button")].find(b=>b.textContent.includes("BUILDINGS / CITY IMPORT")).click()');await shot('forge-city-import');
 const cityVisible=await evaluate('!document.querySelector(".city-panel").classList.contains("hidden")');if(!cityVisible)throw Error('City panel did not open');
 await send('Page.navigate',{url:'http://localhost:5290/?job=090c4745-1b5b-4d16-9ed4-6a1d63478789'});await pause(5000);await shot('forge-completed-batch');
 console.log('FORGE',JSON.stringify(await evaluate('({status:document.querySelector("#status").textContent,title:document.querySelector("#subtitle").textContent,footprints:document.querySelectorAll(".city-footprints polygon").length})')));
 const installButton=await evaluate('!!document.querySelector("#cityInstall")');if(!installButton)throw Error('Install button missing');
 await evaluate('document.querySelector("#cityInstall").click()');
 let installed=false;for(let i=0;i<30;i++){await pause(500);installed=await evaluate('document.querySelector("#cityInstallStatus").textContent.startsWith("Installed:")');if(installed)break;}
 if(!installed)throw Error('Install button did not finish: '+await evaluate('document.querySelector("#cityInstallStatus").textContent'));
 console.log('INSTALL_UI',await evaluate('document.querySelector("#cityInstallStatus").textContent'));
 await send('Page.navigate',{url:'http://localhost:8089/'});
 let ready=false;for(let i=0;i<50;i++){await pause(500);ready=await evaluate('!!window.pagosaMap?.ready');if(ready)break;}
 console.log('GAME_READY',ready);if(!ready)throw Error('Game did not finish initializing');
 await shot('game-airfield');
 // Inspect mapped housing through a separate review camera, preserving gameplay controls.
 await evaluate(`(()=>{const map=window.pagosaMap,root=map.root,scene=root.parent,T=window.THREE;const p=map.geoPoint(37.2695,-107.0105);window.__housingReview={scene,map,p};const camera=new T.PerspectiveCamera(55,1440/1000,1,18000);camera.position.set(p.x+180,map.heightAt(p.x,p.z)+170,p.z+150);camera.lookAt(p.x,map.heightAt(p.x,p.z)+5,p.z);const canvas=document.createElement('canvas');canvas.id='housing-review';canvas.style='position:fixed;inset:0;width:100vw;height:100vh;z-index:10000';document.body.append(canvas);const renderer=new T.WebGLRenderer({canvas,antialias:true});renderer.setSize(1440,1000);renderer.setPixelRatio(1);window.__housingReview.renderer=renderer;window.__housingReview.camera=camera;const mapUpdate=map.update;map.update=()=>mapUpdate(camera.position);window.__housingReview.timer=setInterval(()=>{map.update(camera.position);renderer.render(scene,camera)},100);return true;})()`);
 await pause(15000);console.log('HOUSING',JSON.stringify(await evaluate('window.pagosaMap.housingStats')));
 await evaluate(`(()=>{const r=window.__housingReview,T=window.THREE;r.renderer.outputEncoding=T.sRGBEncoding;r.renderer.toneMapping=T.ACESFilmicToneMapping;r.renderer.toneMappingExposure=.8;r.scene.traverse(o=>{if(o.isLight)o.visible=false;});r.scene.add(new T.HemisphereLight(0xc9e3ff,0x887752,1.4));const sun=new T.DirectionalLight(0xffefd1,1.3);sun.position.set(200,500,150);r.scene.add(sun);r.scene.fog.density=.00005;const b=window.PAGOSA_BUILDINGS.buildings.find(b=>b.replaceable&&b.frame.x>12700&&b.frame.x<13000&&b.frame.z>22400&&b.frame.z<23000);if(b){const p=r.map.root.localToWorld(new T.Vector3(b.frame.x,0,b.frame.z)),y=r.map.heightAt(p.x,p.z);r.camera.position.set(p.x+50,y+32,p.z+45);r.camera.lookAt(p.x,y+3,p.z);}return true;})()`);await pause(6000);await shot('game-pagosa-housing');
 const collision=await evaluate(`(()=>{const map=window.pagosaMap,b=window.PAGOSA_BUILDINGS.buildings.find(b=>b.replaceable&&b.p.length===4),offset=map.root.position;const f=b.frame,roof=map.roofHeight(f.x+offset.x,f.z+offset.z);const old={x:f.x+offset.x-f.width*2,y:map.sourceHeightAt(f.x+offset.x,f.z+offset.z)+.2,z:f.z+offset.z};const p={x:f.x+offset.x,y:old.y,z:old.z};map.resolveBuildingMove(old,p);return {finiteRoof:Number.isFinite(roof),blocked:p.x===old.x&&p.z===old.z};})()`);console.log('COLLISION',JSON.stringify(collision));
 if(!collision.finiteRoof||!collision.blocked)throw Error('Building collision check failed');
 await fs.writeFile(path.join(out,'browser-report.json'),JSON.stringify({ready,errors,collision,housing:await evaluate('window.pagosaMap.housingStats')},null,2));
 if(errors.length)throw Error('Browser reported '+errors.length+' runtime exception(s)');
 console.log('BROWSER_CHECK_PASS',out);
}finally{try{await send('Browser.close');}catch{}ws.close();proc.kill();}
