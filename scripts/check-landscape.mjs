import {spawn} from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
const out=path.resolve('landscape-verification');await fs.mkdir(out,{recursive:true});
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
 await send('Page.navigate',{url:'http://localhost:5290/'});for(let i=0;i<40;i++){await pause(250);if(await evaluate('[...document.querySelectorAll("button")].some(b=>b.textContent.includes("ROADS / YARDS / WATER"))'))break;}
 if(!await evaluate('[...document.querySelectorAll("button")].some(b=>b.textContent.includes("ROADS / YARDS / WATER"))'))throw Error('Landscape entry missing');
 await evaluate('[...document.querySelectorAll("button")].find(b=>b.textContent.includes("ROADS / YARDS / WATER")).click()');await shot('forge-landscape-workshop');
 await send('Page.navigate',{url:'http://localhost:5290/?job=ba7c578d-2912-4f91-9280-52cca39b643e'});await pause(4000);
 if(!await evaluate('!!document.querySelector("#surfaceInstall")'))throw Error('Landscape install button missing');await shot('forge-landscape-batch');
 await evaluate('document.querySelector("#surfaceInstall").click()');let installed=false;
 for(let i=0;i<40;i++){await pause(500);const text=await evaluate('document.querySelector("#surfaceInstallStatus")?.textContent');if(text?.startsWith('Install failed:'))throw Error(text);if(text?.startsWith('Installed:')){installed=true;console.log('INSTALL_UI',text);break;}}
 if(!installed)throw Error('Installation did not finish');
 await send('Page.navigate',{url:'http://localhost:8089/'});let ready=false;
 for(let i=0;i<120;i++){await pause(500);if(errors.length)throw Error('Runtime errors: '+JSON.stringify(errors));ready=await evaluate('!!window.pagosaMap?.ready');if(ready)break;}
 if(!ready)throw Error('Map did not become ready');console.log('GAME_READY',ready);await shot('game-airfield');
 const stats=await evaluate('window.pagosaMap.surfaceStats');console.log('SURFACES',JSON.stringify(stats));if(!stats||stats.roads<800||stats.lakes<80||stats.yards<100||stats.triangles>2000000)throw Error('Surface count or budget check failed');
 await evaluate(`(()=>{const map=window.pagosaMap,scene=map.root.parent,T=window.THREE,p=map.geoPoint(37.2695,-107.0105),camera=new T.PerspectiveCamera(55,1.44,1,18000),canvas=document.createElement('canvas');canvas.style='position:fixed;inset:0;width:100vw;height:100vh;z-index:10000';document.body.append(canvas);const renderer=new T.WebGLRenderer({canvas,antialias:true});renderer.setSize(1440,1000);renderer.outputEncoding=T.sRGBEncoding;renderer.toneMapping=T.ACESFilmicToneMapping;renderer.toneMappingExposure=.8;scene.traverse(o=>{if(o.isLight)o.visible=false;});scene.add(new T.HemisphereLight(0xc9e3ff,0x887752,1.4));const sun=new T.DirectionalLight(0xffefd1,1.3);sun.position.set(200,500,150);scene.add(sun);scene.fog.density=.000025;camera.position.set(p.x+160,map.heightAt(p.x,p.z)+160,p.z+170);camera.lookAt(p.x,map.heightAt(p.x,p.z)+5,p.z);const update=map.update;map.update=()=>update(camera.position);window.review={map,scene,camera,renderer};setInterval(()=>{map.update(camera.position);renderer.render(scene,camera)},100);})()`);
 await pause(10000);await shot('pagosa-roads-and-yards');
 const groundCheck=await evaluate(`(()=>{const m=window.pagosaMap,T=window.THREE,root=m.root.getObjectByName('Asset Forge Pagosa roads yards water');let count=0,maxGap=0;root.traverse(o=>{if(!o.isMesh||!o.parent.visible||o.renderOrder!==2)return;const a=o.geometry.attributes.position;for(let i=0;i<a.count;i+=Math.max(1,Math.floor(a.count/30))){const p=o.localToWorld(new T.Vector3(a.getX(i),a.getY(i),a.getZ(i)));if(p.distanceTo(window.review.camera.position)>1500)continue;const gap=p.y-m.heightAt(p.x,p.z);maxGap=Math.max(maxGap,Math.abs(gap));count++;}});return {count,maxGap};})()`);console.log('GROUND_ALIGNMENT',JSON.stringify(groundCheck));if(!groundCheck.count||groundCheck.maxGap>1.0)throw Error('Roads failed terrain alignment check');
 await evaluate(`(()=>{const r=window.review,T=window.THREE,p=r.map.geoPoint(37.2808,-107.0851),h=r.map.heightAt(p.x,p.z);r.camera.position.set(p.x+600,h+520,p.z+650);r.camera.lookAt(p.x,h,p.z);})()`);await pause(12000);await shot('lake-pagosa');
 const lakeCheck=await evaluate(`(()=>{const m=window.pagosaMap,l=window.PAGOSA_SURFACES.lakes.find(l=>l.name==='Lake Pagosa'),b=l.bounds,x=(b[0]+b[2])/2+m.root.position.x,z=(b[1]+b[3])/2+m.root.position.z;return {name:l.name,water:l.level,terrain:m.sourceHeightAt(x,z),worker:m.stats.worker};})()`);console.log('LAKE',JSON.stringify(lakeCheck));if(!lakeCheck.worker||lakeCheck.terrain>=lakeCheck.water)throw Error('Lake basin/worker check failed');
 const report={ready,errors,stats,groundCheck,lakeCheck,housing:await evaluate('window.pagosaMap.housingStats')};await fs.writeFile(path.join(out,'browser-report.json'),JSON.stringify(report,null,2));if(errors.length)throw Error('Browser runtime exception');console.log('LANDSCAPE_CHECK_PASS');
}finally{try{await send('Browser.close');}catch{}ws.close();proc.kill();}
