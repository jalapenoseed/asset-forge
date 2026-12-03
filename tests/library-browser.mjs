import {spawn} from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
const out=path.resolve('library-verification');await fs.mkdir(out,{recursive:true});
const profile=await fs.mkdtemp(path.join(os.tmpdir(),'forge-library-browser-'));
const proc=spawn('C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',['--headless=new','--remote-debugging-port=9341','--user-data-dir='+profile,'--no-first-run','--no-default-browser-check','--enable-unsafe-swiftshader','--window-size=1440,1000','about:blank'],{windowsHide:true,stdio:'ignore'});
const pause=ms=>new Promise(r=>setTimeout(r,ms));let tabs;
for(let i=0;i<40;i++){try{tabs=await(await fetch('http://127.0.0.1:9341/json')).json();if(tabs.length)break;}catch{}await pause(250);}if(!tabs?.length)throw Error('Test browser did not start');
const ws=new WebSocket(tabs.find(t=>t.type==='page').webSocketDebuggerUrl);await new Promise(r=>ws.addEventListener('open',r,{once:true}));
let seq=0;const calls=new Map(),errors=[];
ws.addEventListener('message',e=>{const m=JSON.parse(e.data);if(m.id){const p=calls.get(m.id);calls.delete(m.id);if(m.error)p.reject(Error(JSON.stringify(m.error)));else p.resolve(m.result);}else if(m.method==='Runtime.exceptionThrown')errors.push(m.params.exceptionDetails);});
const send=(method,params={})=>new Promise((resolve,reject)=>{const id=++seq;calls.set(id,{resolve,reject});ws.send(JSON.stringify({id,method,params}));});
const evaluate=async expression=>{const r=await send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw Error(JSON.stringify(r.exceptionDetails));return r.result.value;};
async function shot(name){const r=await send('Page.captureScreenshot',{format:'png'});await fs.writeFile(path.join(out,name+'.png'),Buffer.from(r.data,'base64'));}
async function check(expression,message){if(!await evaluate(expression))throw Error(message);}
async function until(expression){for(let i=0;i<60;i++){if(await evaluate(expression))return;await pause(250);}throw Error('Timed out: '+expression);}
const report={};
try{
 await send('Page.enable');await send('Runtime.enable');await send('Emulation.setDeviceMetricsOverride',{width:1440,height:1000,deviceScaleFactor:1,mobile:false});
 await send('Page.navigate',{url:'http://localhost:5290/'});await until('!!document.querySelector("#materialLibrary")');
 await evaluate('document.querySelector("#materialLibrary").click()');await until('document.querySelectorAll(".library-item").length>0');
 report.cards=await evaluate('document.querySelectorAll(".library-item").length');await shot('library-desktop');
 await evaluate('(()=>{const x=document.querySelector(".library-toolbar input");x.value="asphalt";x.dispatchEvent(new Event("input"));})()');await check('[...document.querySelectorAll(".library-item h3")].every(x=>/asphalt/i.test(x.textContent))','Search failed');
 await evaluate('document.querySelector(".library-item button").click()');await check('document.querySelector(".library-details").textContent.includes("30.00")||document.querySelector(".library-details").textContent.includes("metadata")','Details missing');
 await evaluate('[...document.querySelectorAll(".library-details button")].find(x=>x.textContent==="FAVORITE").click()');await until('[...document.querySelectorAll(".library-details button")].some(x=>x.textContent==="UNFAVORITE")');
 await evaluate('[...document.querySelectorAll(".library-details button")].find(x=>x.textContent==="UNFAVORITE").click()');await until('[...document.querySelectorAll(".library-details button")].some(x=>x.textContent==="FAVORITE")');report.favoriteRoundTrip=true;
 await evaluate('[...document.querySelectorAll(".library-details button")].find(x=>x.textContent==="CLOSE DETAILS").click();document.querySelector(".library-toolbar input").value="";document.querySelector(".library-toolbar input").dispatchEvent(new Event("input"));');
 await send('Emulation.setDeviceMetricsOverride',{width:390,height:844,deviceScaleFactor:1,mobile:true});await evaluate('document.querySelector("#materialPanel").scrollTop=0');await pause(300);await shot('library-mobile');
 report.mobile=await evaluate('({width:document.querySelector("#materialPanel").clientWidth,scroll:document.querySelector("#materialPanel").scrollWidth,images:[...document.querySelectorAll(".library-item img")].filter(x=>x.complete&&x.naturalWidth>0).length})');if(report.mobile.scroll>report.mobile.width+2)throw Error('Mobile horizontal overflow');if(!report.mobile.images)throw Error('Material previews did not load');
 await evaluate('(()=>{const x=document.querySelector(".library-toolbar input");x.value="Brown Planks 09";x.dispatchEvent(new Event("input"));})()');
 await check('document.querySelectorAll(".library-item").length===1','Approved material missing');await evaluate('document.querySelector(".library-item button").click()');await evaluate('[...document.querySelectorAll(".library-details button")].find(x=>x.textContent==="USE IN NEW JOB").click()');await check('document.querySelector("#assetInfo").textContent.includes("pinned Brown Planks 09 v1")','Use in new job did not pin the selected resource');report.useInNewJob=true;
 report.runtimeErrors=errors;if(errors.length)throw Error('Browser runtime errors');await fs.writeFile(path.join(out,'browser-report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report));
}finally{ws.close();proc.kill();}
