import {installPhotoMaterials} from './photo-materials-ui.js';
import {installOperations} from './operations-ui.js';
import {installSceneWorkspace} from './scene-workspace.js';
// Geographic map options are supplied by map-ui; game-specific workshops are archived.
import {installLocalBuilders} from './local-builders-ui.js';
import {installEnvironmentUI} from './environment-ui.js';
import {LIGHTING} from '../scripts/environment-options.mjs';
import {installMapUI,renderMapPlan} from './map-ui.js';
import {installMaterialLibrary,materialCards} from './materials-ui.js';
import {taskLabel} from '../scripts/export-names.mjs';
import * as THREE from 'three';
import {OrbitControls} from 'three/examples/jsm/controls/OrbitControls.js';
import {GLTFLoader} from 'three/examples/jsm/loaders/GLTFLoader.js';
import './style.css';
import {installSetup} from './setup-ui.js';


document.querySelector('#app').innerHTML=`
<div class="shell">
<header><div><b>ASSET FORGE</b><small id="subtitle">Start or edit an asset</small></div><span id="status">READY</span></header>
<section id="home" class="home">
<div class="connection" id="connection">Checking the planning connection…</div>
<button class="mode" data-mode="new"><b>NEW ASSET</b><span>Describe it → review a plan → build</span></button>
<button class="mode" data-mode="edit"><b>EDIT EXISTING</b><span>Choose a model or search this PC</span></button>
<button class="mode" data-mode="photos"><b>IMPORT PHOTOS</b><span>Check coverage and plan the reconstruction</span></button>
<div class="batchControls"><button id="autoHome" aria-pressed="false">AUTO BUILD: OFF</button><span>One planning job + one build in parallel. Auto build starts ready plans without another click.</span></div>
<div class="history"><button id="recent">RECENT JOBS</button><div id="jobs"></div></div>
</section>
<main id="viewer" class="hidden"><div id="emptyViewer">Your model will appear here after BUILD.</div></main>
<section id="workspace" class="panel hidden">
<div class="toolbar"><button id="back">HOME</button><button id="fit" disabled>FIT</button><button id="detailView" disabled>DETAIL VIEW</button><button id="wire" disabled>WIRE</button><button id="reload" disabled>RELOAD</button></div>
<div id="assetInfo" class="assetInfo"></div><button id="localSettings" hidden>CHANGE LOCAL SETTINGS</button>
<div class="batchControls"><button id="autoBuild" aria-pressed="false">AUTO BUILD: OFF</button><span id="autoHint">Ready plans wait for your review.</span></div>
<label>Quality target <select id="qualityTarget"><option value="standard">Standard · 250K triangles / 2K textures</option><option value="high">High · 1M triangles / 4K textures</option><option value="hero">Hero · 3M triangles / 8K textures</option></select></label><div class="row"><textarea id="prompt" rows="2" placeholder="Describe what to make or change…"></textarea><button id="send">SEND</button></div>
<pre id="log" role="status" aria-live="polite">Ready.</pre><div class="toolbar"><button id="cancelJob" hidden>CANCEL JOB</button><button id="retryJob" hidden>RETRY / RESUME</button><button id="jobLogs" hidden>VIEW LOGS</button></div><div id="qualityReview"></div>
<section id="planPanel" class="hidden"><div id="planContent"></div><div class="toolbar"><button id="build" disabled>BUILD IN BLENDER</button><div id="downloads"></div></div></section>
</section>
<section id="editPanel" class="panel hidden">
<div class="toolbar"><button id="editBack">HOME</button></div>
<div class="pickerRow"><button id="chooseModel">CHOOSE MODEL FILE</button><input id="modelInput" type="file" accept=".glb,.gltf,.fbx,.obj,.blend" hidden /></div>
<div class="searchRow"><input id="searchBox" placeholder="Search Desktop, Downloads, Documents…" /><button id="searchBtn">SEARCH PC</button></div>
<div id="results" class="results"></div>
</section>
<section id="photoPanel" class="panel hidden">
<div class="toolbar"><button id="photoBack">HOME</button></div>
<input id="photoInput" type="file" accept="image/*" multiple hidden />
<button id="pickPhotos" class="bigAction">SELECT PHOTOS</button>
<div id="photoSummary" class="hint">Choose photos around one object. They will be saved for reference and coverage review.</div>
</section>
</div>`;

const $=s=>document.querySelector(s);
const home=$('#home'),viewer=$('#viewer'),workspace=$('#workspace'),editPanel=$('#editPanel'),photoPanel=$('#photoPanel');
let librarySelections=[];
let current=null,currentAsset=null,currentMode=null,currentJob=null,modelUrl=null,wire=false,lastPreviewRevision=-1;
let scene,camera,renderer,controls,keyLight,skyLight,pollTimer,loadVersion=0,submitting=false;
let autoDefault=localStorage.getItem("asset-forge-auto-build")==="true";
const loader=new GLTFLoader();
const phone=matchMedia('(pointer:coarse)').matches||innerWidth<700;
let modelAbort=null,previewKey=null,previewTimer=null;
function disposeModel(root){if(!root)return;const textures=new Set(),materials=new Set(),geometry=new Set();root.traverse(o=>{if(o.geometry)geometry.add(o.geometry);for(const m of (Array.isArray(o.material)?o.material:[o.material]).filter(Boolean)){materials.add(m);for(const v of Object.values(m))if(v?.isTexture)textures.add(v);}});for(const t of textures){t.dispose();t.source?.data?.close?.();}for(const m of materials)m.dispose();for(const g of geometry)g.dispose();}
function previewMessage(message){$('#emptyViewer').textContent=message;$('#emptyViewer').classList.remove('hidden');}
function applyEnvironmentPreview(){
 if(!renderer||!keyLight)return;
 const o=currentJob?.environmentOptions,p=LIGHTING[o?.lighting]||LIGHTING.daylight;
 const active=!!o&&(currentJob?.mode==='map'||currentJob?.mode==='environment'||currentJob?.sceneBuild);
 scene.background.set(active?p.background:0x0c0e12);renderer.toneMappingExposure=active?Math.pow(2,o.exposure||0):1;
 keyLight.color.set(active?p.color:0xfff3dc);keyLight.intensity=active?p.sunEnergy:3.2;skyLight.intensity=active?Math.max(.12,p.skyStrength*3):1.6;
 if(active&&current){const bounds=new THREE.Box3().setFromObject(current),center=bounds.getCenter(new THREE.Vector3()),radius=Math.max(10,bounds.getSize(new THREE.Vector3()).length());
 const az=(o.sunAzimuth??p.sunAzimuth)*Math.PI/180,el=p.sunElevation*Math.PI/180;
 keyLight.position.set(center.x+radius*Math.cos(el)*Math.cos(az),center.y+radius*Math.sin(el),center.z-radius*Math.cos(el)*Math.sin(az));keyLight.target.position.copy(center);}
}
async function previewJob(j,retry=false){
 const key=j.id+':'+j.state+':'+j.modelUrl+':'+(j.previewRevision??0);if(previewKey===key&&!retry)return;previewKey=key;clearTimeout(previewTimer);
 if(!phone){await loadModel(j.modelUrl);return;}
 if(!['complete','review_required','error'].includes(j.state)){previewMessage('The phone preview will be prepared when this build finishes.');return;}
 previewMessage('Preparing a smaller phone preview…');
 const check=async()=>{try{const {preview}=await post('/api/forge/jobs/'+j.id+'/mobile-preview',{retry});retry=false;if(previewKey!==key)return;
  if(preview.state==='ready'){await loadModel(preview.url);if(previewKey===key)log('Phone preview · '+(preview.bytes/1048576).toFixed(1)+' MB · reduced detail. GLB and Blender downloads keep the original quality.');}
  else if(preview.state==='error'){previewMessage(preview.message+' Use RELOAD to retry.');$('#reload').disabled=false;}
  else{previewMessage(preview.state==='queued'?'Phone preview queued. You can return to this job later.':'Optimizing textures and geometry for your phone…');previewTimer=setTimeout(check,1800);}
 }catch(e){if(previewKey!==key)return;previewMessage('Preview connection interrupted. Retrying…');previewTimer=setTimeout(check,3500);}};await check();
}
const activeStates=new Set(['queued','planning','build_queued','generating','building','validating','cancel_requested']);
function log(message){$('#log').textContent=message}
function error(e){$('#status').textContent='ERROR';log(e.message||String(e))}
async function api(url,options){
 const r=await fetch(url,options);const j=await r.json().catch(()=>{throw Error('The server returned an invalid response. Reopen the widget.')});
 if(!r.ok||!j.ok)throw Error(j.error||'Request failed');return j;
}
const post=(url,data,options={})=>api(url,{...options,method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
function show(el){[home,viewer,workspace,editPanel,photoPanel].forEach(x=>x.classList.add('hidden'));el.classList.remove('hidden')}
function showWorkspace(){show(workspace);viewer.classList.remove('hidden');resize()}
function initViewer(){
 try{
  scene=new THREE.Scene();scene.background=new THREE.Color(0x0c0e12);
  camera=new THREE.PerspectiveCamera(45,1,.01,1000);camera.position.set(4,3,4);
  renderer=new THREE.WebGLRenderer({antialias:!phone});renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.shadowMap.type=THREE.PCFSoftShadowMap;renderer.setPixelRatio(Math.min(devicePixelRatio,phone?1.25:2));viewer.appendChild(renderer.domElement);renderer.domElement.addEventListener('webglcontextlost',e=>{e.preventDefault();modelAbort?.abort();previewMessage('3D memory limit reached. Reload the page to restore the phone preview. Downloads remain available.');});
  controls=new OrbitControls(camera,renderer.domElement);controls.enableDamping=true;
  skyLight=new THREE.HemisphereLight(0xe8f2ff,0x393726,1.6);scene.add(skyLight);
  keyLight=new THREE.DirectionalLight(0xfff3dc,3.2);keyLight.position.set(6,8,10);keyLight.castShadow=true;keyLight.shadow.mapSize.set(2048,2048);keyLight.shadow.bias=-.0002;keyLight.shadow.normalBias=.04;scene.add(keyLight);scene.add(keyLight.target);
  scene.add(new THREE.GridHelper(30,60,0x555555,0x22252b));
  new ResizeObserver(resize).observe(viewer);
  renderer.setAnimationLoop(()=>{if(!viewer.classList.contains('hidden')){controls.update();renderer.render(scene,camera)}});
 }catch(e){$('#emptyViewer').textContent='3D preview unavailable on this device. Planning and file controls still work.';renderer=null}
}
function resize(){if(!renderer)return;const w=Math.max(1,viewer.clientWidth),h=Math.max(1,viewer.clientHeight);renderer.setSize(w,h,false);camera.aspect=w/h;camera.updateProjectionMatrix()}
function clearModel(){loadVersion++;modelAbort?.abort();clearTimeout(previewTimer);previewKey=null;lastPreviewRevision=-1;if(current){scene?.remove(current);disposeModel(current);}current=null;modelUrl=null;wire=false;$('#wire').textContent='WIRE';previewMessage('Select a completed model to preview.');for(const id of ['fit','wire','reload','detailView'])$('#'+id).disabled=true}

function fit(){if(!current||!controls)return;renderer.shadowMap.enabled=false;const b=new THREE.Box3().setFromObject(current),c=b.getCenter(new THREE.Vector3()),s=b.getSize(new THREE.Vector3());const d=Math.max(s.x,s.y,s.z)*1.8||3;controls.target.copy(c);camera.position.set(c.x+d,c.y+d*.65,c.z+d);camera.near=Math.max(.001,d/10000);camera.far=Math.max(100,d*50);camera.updateProjectionMatrix();controls.update();applyEnvironmentPreview()}
async function loadModel(url=modelUrl){
 if(!url)return;if(!renderer)throw Error('This device cannot display WebGL. Use the GLB download.');
 modelAbort?.abort();const abort=new AbortController();modelAbort=abort;const v=++loadVersion;modelUrl=url;
 if(current){scene.remove(current);disposeModel(current);current=null;}
 previewMessage('Downloading model…');
 try{
  const response=await fetch(url,{signal:abort.signal});if(!response.ok)throw Error('Model download failed ('+response.status+')');
  const total=Number(response.headers.get('content-length')),reader=response.body.getReader(),chunks=[];let received=0;
  while(true){const {done,value}=await reader.read();if(done)break;chunks.push(value);received+=value.length;if(v!==loadVersion)return;previewMessage('Downloading model · '+(total?Math.round(received/total*100)+'%':(received/1048576).toFixed(1)+' MB'));}
  const bytes=new Uint8Array(received);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}chunks.length=0;
  previewMessage('Opening 3D preview…');const gltf=await loader.parseAsync(bytes.buffer,new URL('.',new URL(url,location.href)).href);if(v!==loadVersion){disposeModel(gltf.scene);return;}
  current=gltf.scene;current.traverse(o=>{if(o.isMesh){o.receiveShadow=!phone;o.castShadow=!phone&&(!!o.userData.height_source||/roof|tree|gable|window/i.test(o.name));}});scene.add(current);wire=false;$('#wire').textContent='WIRE';fit();$('#emptyViewer').classList.add('hidden');
  for(const id of ['fit','wire','reload','detailView'])$('#'+id).disabled=false;
 }catch(e){if(abort.signal.aborted||v!==loadVersion)return;previewMessage('Preview could not load: '+e.message+' · Use RELOAD to try again.');$('#reload').disabled=false;}
}

function detailView(){
 if(!current||!controls)return;
 const center=new THREE.Box3().setFromObject(current).getCenter(new THREE.Vector3());let chosen=null,best=Infinity;
 current.traverse(o=>{if(!o.isMesh||!o.userData.height_source)return;const b=new THREE.Box3().setFromObject(o),c=b.getCenter(new THREE.Vector3()),s=b.getSize(new THREE.Vector3());if(Math.max(s.x,s.z)>120)return;const score=Math.hypot(c.x-center.x,c.z-center.z);if(score<best){best=score;chosen={c,s}}});
 if(!chosen&&currentJob?.mode==='environment'){let terrain;current.traverse(o=>{if(o.isMesh&&/source.*elevation.*terrain/i.test(o.name))terrain=o;});if(terrain){const box=new THREE.Box3().setFromObject(terrain),c=box.getCenter(new THREE.Vector3());const ray=new THREE.Raycaster(new THREE.Vector3(c.x,box.max.y+100,c.z),new THREE.Vector3(0,-1,0));const hit=ray.intersectObject(terrain,true)[0];if(hit)chosen={c:hit.point,s:new THREE.Vector3(10,10,10)};}}
 if(!chosen){fit();controls.dollyIn?.(3);controls.update();return;}
 const {c,s}=chosen,d=Math.max(25,s.x*2,s.z*2);controls.target.copy(c);camera.position.set(c.x+d,c.y+d*.5,c.z+d);camera.near=.05;camera.updateProjectionMatrix();controls.update();
 renderer.shadowMap.enabled=!phone;keyLight.position.set(c.x+70,c.y+100,c.z+40);keyLight.target.position.copy(c);const sc=keyLight.shadow.camera;sc.left=-90;sc.right=90;sc.top=90;sc.bottom=-90;sc.near=1;sc.far=300;sc.updateProjectionMatrix();
 viewer.style.minHeight='320px';resize();
}
function resetJob(){clearTimeout(pollTimer);currentJob=null;$('#planPanel').classList.add('hidden');$('#planContent').replaceChildren();$('#downloads').replaceChildren();$('#qualityReview').replaceChildren();for(const id of ['cancelJob','retryJob','jobLogs'])$('#'+id).hidden=true;$('#build').disabled=true;$('#send').disabled=false;$('#prompt').value='';$('#prompt').disabled=false;$('#localSettings').hidden=true;updateAutoControls();}
function homeScreen(){clearTimeout(pollTimer);currentMode=null;currentAsset=null;$('#subtitle').textContent='Start or edit an asset';$('#status').textContent='READY';show(home)}
function startMode(mode){
 librarySelections=[];resetJob();clearModel();currentMode=mode;currentAsset=null;$('#status').textContent='READY';
 if(mode==='new'){currentAsset='new_asset';$('#assetInfo').textContent='NEW ASSET';$('#subtitle').textContent='New asset';showWorkspace();$('#prompt').placeholder='e.g. a brass desk fan from 1935, realistic game prop';log('SEND researches and prepares the plan. BUILD starts Blender after you review it.')}
 if(mode==='edit'){show(editPanel);$('#subtitle').textContent='Choose an existing model'}
 if(mode==='photos'){show(photoPanel);$('#subtitle').textContent='Photo reference import'}
}
function heading(parent,title){const h=document.createElement('h3');h.textContent=title;parent.append(h)}
function list(parent,title,items){if(!items?.length)return;heading(parent,title);const ul=document.createElement('ul');for(const text of items){const li=document.createElement('li');li.textContent=text;ul.append(li)}parent.append(ul)}
function link(parent,label,url){const a=document.createElement('a');a.textContent=label;a.href=url;a.target='_blank';a.rel='noopener noreferrer';parent.append(a);return a}
function renderPlan(j){
 const p=j.plan;if(!p){if(j.mode==='map'&&j.state==='error'){$('#planPanel').classList.remove('hidden');$('#planContent').textContent='Geographic import interrupted. Retry to continue fetching the selected area.';$('#downloads').replaceChildren();$('#build').textContent='RETRY DATA IMPORT';$('#build').disabled=false;}return;}$('#planPanel').classList.remove('hidden');
 const root=$('#planContent');root.replaceChildren();const h=document.createElement('h2');h.textContent=taskLabel(j);root.append(h);
 for(const text of [p.summary,p.style]){const el=document.createElement('p');el.textContent=text;root.append(el)}
 if(j.artifacts?.palette){const img=document.createElement('img');img.src=j.artifacts.palette;img.alt='Planned material palette';img.className='palette';root.append(img)}
 list(root,'Assumptions',p.assumptions);list(root,'Components',p.components);list(root,'Build steps',p.build_steps);list(root,'Deliverables',p.deliverables);
 if(p.references?.length){heading(root,'References');for(const ref of p.references){const el=document.createElement('p');let url;try{url=new URL(ref.url)}catch{}if(url&&['https:','http:'].includes(url.protocol))link(el,ref.title,ref.url);else el.textContent=ref.title;el.append(document.createTextNode(' — '+ref.purpose+(ref.verified?'':' (unverified)')));root.append(el)}}
 list(root,'Build notes',j.buildNotes);list(root,'Limitations',p.limitations);list(root,'Questions to resolve',p.questions);
 const dl=$('#downloads');dl.replaceChildren();if(j.artifacts?.plan)link(dl,'BUILD PLAN',j.artifacts.plan);if(j.artifacts?.pack)link(dl,'ART BRIEF',j.artifacts.pack);
 if(j.modelUrl)link(dl,j.exportFiles?.glb||'GLB',j.modelUrl).download=j.exportFiles?.glb||'';if(j.blendUrl)link(dl,j.exportFiles?.blend||'BLENDER FILE',j.blendUrl).download=j.exportFiles?.blend||'';

 renderMapPlan(j,root,dl,{post,openJob});
 if(j.artifacts?.localRecipe)link(dl,'LOCAL RECIPE',j.artifacts.localRecipe);
 if(j.artifacts?.environment)link(dl,'LIGHTING RECIPE',j.artifacts.environment);
 if(j.mode==='environment'&&j.artifacts?.buildReport)link(dl,'DETAIL REPORT',j.artifacts.buildReport);
 if(j.artifacts?.materials){link(dl,'MATERIAL PACK',j.artifacts.materials);const box=document.createElement('details');const summary=document.createElement('summary');summary.textContent='MATERIAL PLAN · '+(j.materialPack?.count||0)+' PBR materials · '+(j.materialPack?.cached||0)+' reused';box.open=true;box.append(summary);root.append(box);fetch(j.artifacts.materials).then(r=>r.json()).then(p=>{if(box.isConnected)materialCards(p,box)}).catch(()=>summary.textContent='Material pack available through download.');}

 if(j.artifacts?.libraryQA)link(dl,'LIBRARY QA',j.artifacts.libraryQA);
 if(j.artifacts?.libraryLock)link(dl,'PINNED RESOURCES',j.artifacts.libraryLock);
 if(j.libraryIngestion)list(root,'Library contribution',[j.libraryIngestion.state==='complete'?(j.libraryIngestion.validated??j.libraryIngestion.approved)+' validated materials recorded with build recipe.':'Ingestion held: '+(j.libraryIngestion.errors||[]).join('; ')]);
 const retry=j.state==='error'&&(j.buildScriptReady||j.plan?.ready_for_build);
 $('#build').textContent=retry?(j.sceneBuild?'RESUME BUILD':j.buildScriptReady?'RETRY BLENDER':'RETRY BUILD'):'BUILD IN BLENDER';
 $('#build').disabled=!(retry||(j.state==='plan_ready'&&p.ready_for_build));
}
function applyJob(j){
 const previous=currentJob;currentJob=j;
 $('#cancelJob').hidden=!activeStates.has(j.state)&&j.state!=='plan_ready';$('#cancelJob').disabled=j.state==='cancel_requested';$('#retryJob').hidden=!['error','cancelled','paused'].includes(j.state);$('#jobLogs').hidden=false;
 renderQuality(j);localStorage.setItem('asset-forge-last-job',j.id);
 const labels={queued:'QUEUED',planning:'PLANNING',plan_ready:'REVIEW PLAN',build_queued:'QUEUED',generating:'PREPARING BUILD',building:'BLENDER',validating:'VALIDATING',review_required:'REVIEW EXPORT',complete:'APPROVED',cancel_requested:'STOPPING',cancelled:'CANCELLED',error:'ERROR'};
 $('#status').textContent=labels[j.state]||j.state.toUpperCase();$('#subtitle').textContent=taskLabel(j);
 if(activeStates.has(j.state)){
  const seconds=Math.max(0,Math.floor((Date.now()-Date.parse(j.updated||j.created))/1000));
  const elapsed=Math.floor(seconds/60)+'m '+String(seconds%60).padStart(2,'0')+'s';
  const detail=j.state==='generating'?'Codex is preparing the script. Blender starts when that finishes.':j.state==='building'?'Blender is running and exporting the model.':j.state==='planning'?(j.mode==='local'?'Preparing the local preset. No AI request.':'Codex is preparing your references and build plan.'):'Waiting for the worker.';
  log(j.message+'\nStage elapsed: '+elapsed+' · '+detail+'\nYou can leave this open or return through RECENT JOBS.');
 }else log(j.message);
 $('#send').disabled=submitting||j.mode==='local';$('#prompt').disabled=j.mode==='local';
 $('#localSettings').hidden=j.mode!=='local';
 if(j.mode==='local')$('#prompt').placeholder='Use CHANGE LOCAL SETTINGS to create a new variation.';
 updateAutoControls();
 if((j.plan&&(!previous?.plan||previous.updated!==j.updated))||(j.mode==='map'&&j.state==='error'&&!j.plan))renderPlan(j);
 if((['complete','review_required'].includes(j.state)||j.previewAvailable)&&j.modelUrl&&(modelUrl!==j.modelUrl||lastPreviewRevision!==j.previewRevision)){lastPreviewRevision=j.previewRevision;previewJob(j).catch(error);}
}
async function poll(id){
 try{const data=await api('/api/forge/jobs/'+id);if(currentJob?.id!==id)return;applyJob(data.job);if(activeStates.has(data.job.state))pollTimer=setTimeout(()=>poll(id),1500)}
 catch(e){if(currentJob?.id!==id)return;log('Connection interrupted. Retrying… '+e.message);pollTimer=setTimeout(()=>poll(id),3000)}
}
async function openJob(j){
 clearTimeout(pollTimer);resetJob();clearModel();librarySelections=j.librarySelections||[];currentMode=j.mode;currentAsset=j.asset;showWorkspace();$('#assetInfo').textContent=j.mode==='local'?'LOCAL BUILDER · NO AI':j.mode==='new'?'NEW ASSET':j.asset;
 applyJob(j);if(activeStates.has(j.state))pollTimer=setTimeout(()=>poll(j.id),1000);
}
async function send(){
 if(submitting)return;
 const prompt=$('#prompt').value.trim();if(!prompt){log('Describe the asset or change first.');$('#prompt').focus();return}
 submitting=true;$('#send').disabled=true;$('#send').textContent='SENDING…';log('Submitting your request…');
 try{
  const data=await post('/api/command',{prompt,asset:currentAsset,mode:currentMode,qualityTarget:{profile:$('#qualityTarget').value},autoBuild:autoDefault,librarySelections,localOptions:currentMode==='local'?currentJob?.localOptions:undefined,environmentOptions:currentJob?.environmentOptions,mapOptions:currentMode==='map'?currentJob?.mapOptions:undefined,previousJob:currentJob?.plan&&!activeStates.has(currentJob.state)?currentJob.id:null});
  clearTimeout(pollTimer);currentJob=null;$('#planPanel').classList.add('hidden');$('#prompt').value='';applyJob(data.job);pollTimer=setTimeout(()=>poll(data.job.id),1000);
 }catch(e){error(e)}finally{submitting=false;$('#send').disabled=false;$('#send').textContent='SEND';}
}
async function build(){
 if(!currentJob||$('#build').disabled)return;$('#build').disabled=true;$('#build').textContent='QUEUEING BUILD…';log('Requesting a place in the build queue…');
 try{const j=await post('/api/forge/jobs/'+currentJob.id+(currentJob.state==='error'?'/retry':'/build'),{});applyJob(j.job);pollTimer=setTimeout(()=>poll(j.job.id),1000)}catch(e){renderPlan(currentJob);error(e);}
}
async function selectAsset(j){
 resetJob();clearModel();currentAsset=j.path;currentMode='edit';$('#assetInfo').textContent=j.name;$('#subtitle').textContent=j.name;$('#status').textContent='READY';showWorkspace();
 $('#prompt').placeholder='Describe the changes you want to make…';log('Model selected. Describe the changes and SEND for a plan.');
 if(j.preview)await loadModel('/generated/model.glb');
}
document.querySelectorAll('.mode').forEach(b=>b.onclick=()=>startMode(b.dataset.mode));
for(const id of ['back','editBack','photoBack'])$('#'+id).onclick=homeScreen;
$('#fit').onclick=fit;$('#detailView').onclick=detailView;$('#wire').onclick=()=>{wire=!wire;current?.traverse(o=>{if(o.isMesh)for(const m of Array.isArray(o.material)?o.material:[o.material])m.wireframe=wire});$('#wire').textContent=wire?'SOLID':'WIRE'};
$('#reload').onclick=()=>currentJob?.modelUrl?previewJob(currentJob,true).catch(error):loadModel().catch(error);
function updateAutoControls(){
 $('#autoHome').textContent='AUTO BUILD: '+(autoDefault?'ON':'OFF');$('#autoHome').setAttribute('aria-pressed',String(autoDefault));
 const enabled=currentJob?!!currentJob.autoBuild:autoDefault;
 $('#autoBuild').textContent='AUTO BUILD: '+(enabled?'ON':'OFF');$('#autoBuild').setAttribute('aria-pressed',String(enabled));
 $('#autoHint').textContent=enabled?'Ready plans build automatically. Plans needing an answer pause.':'Ready plans wait for your review.';
}
$('#autoHome').onclick=()=>{autoDefault=!autoDefault;localStorage.setItem('asset-forge-auto-build',String(autoDefault));updateAutoControls();};
$('#autoBuild').onclick=async()=>{
 const enabled=!(currentJob?currentJob.autoBuild:autoDefault);autoDefault=enabled;localStorage.setItem('asset-forge-auto-build',String(enabled));
 try{if(currentJob){const data=await post('/api/forge/jobs/'+currentJob.id+'/auto-build',{enabled});applyJob(data.job);clearTimeout(pollTimer);if(activeStates.has(data.job.state))pollTimer=setTimeout(()=>poll(data.job.id),1000);}}catch(e){error(e)}finally{updateAutoControls();}
};
$('#send').onclick=send;$('#build').onclick=build;
$('#localSettings').onclick=()=>document.dispatchEvent(new CustomEvent('asset-forge-local-settings',{detail:currentJob}));
$('#prompt').addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();if(!$('#send').disabled)send()}});
$('#chooseModel').onclick=()=>$('#modelInput').click();
$('#modelInput').onchange=async()=>{const f=$('#modelInput').files[0];if(!f)return;try{$('#status').textContent='IMPORTING';const j=await api('/api/upload-model',{method:'POST',headers:{'x-file-name':encodeURIComponent(f.name)},body:f});await selectAsset(j)}catch(e){error(e)}finally{$('#modelInput').value=''}};
$('#searchBtn').onclick=async()=>{
 $('#searchBtn').disabled=true;$('#results').textContent='Searching…';
 try{const j=await api('/api/search-models?q='+encodeURIComponent($('#searchBox').value.trim()));$('#results').replaceChildren();if(!j.results.length)$('#results').textContent='No matching model files found.';
 for(const p of j.results){const b=document.createElement('button');b.className='result';b.textContent=p;b.onclick=async()=>{try{await selectAsset(await post('/api/use-local-model',{path:p}))}catch(e){error(e)}};$('#results').append(b)}}catch(e){$('#results').textContent=e.message}finally{$('#searchBtn').disabled=false}
};
$('#searchBox').addEventListener('keydown',e=>{if(e.key==='Enter')$('#searchBtn').click()});
$('#pickPhotos').onclick=()=>$('#photoInput').click();
$('#photoInput').onchange=async()=>{
 const files=[...$('#photoInput').files];if(!files.length)return;$('#pickPhotos').disabled=true;
 try{
  const batch='scan_'+new Date().toISOString().replace(/[:.]/g,'-'),names=[];
  for(let i=0;i<files.length;i++){const f=files[i];$('#photoSummary').textContent='Uploading '+(i+1)+'/'+files.length+'…';const j=await api('/api/import-photo',{method:'POST',headers:{'x-batch-id':batch,'x-file-name':encodeURIComponent(f.name)},body:f});names.push(j.name)}
  await post('/api/import-finalize',{batch,label:'knickknack',files:names});
  resetJob();clearModel();currentAsset=batch;currentMode='photos';$('#assetInfo').textContent='Photo references: '+files.length+' images';$('#subtitle').textContent='Photo coverage review';showWorkspace();
  $('#prompt').placeholder='What is this object, and do you want a scan or a modeled replica?';log(files.length+' photos saved. Describe the object and SEND for a coverage review and plan.');
 }catch(e){$('#photoSummary').textContent=e.message;error(e)}finally{$('#pickPhotos').disabled=false;$('#photoInput').value=''}
};
$('#recent').onclick=async()=>{
 try{const data=await api('/api/forge/jobs');$('#jobs').replaceChildren();if(!data.jobs.length)$('#jobs').textContent='No jobs yet.';for(const j of data.jobs){const b=document.createElement('button');b.className='result';b.textContent=taskLabel(j)+(j.mode==='map'?' · '+(j.mapOptions?.quality||'preview'):'')+' · '+j.state;b.dataset.jobId=j.id;b.title=j.prompt;b.onclick=()=>openJob(j);$('#jobs').append(b)}}catch(e){$('#jobs').textContent=e.message}
};
homeScreen();installMaterialLibrary();installSetup();
initViewer();

installMapUI({post,openJob,getAutoBuild:()=>autoDefault});
installEnvironmentUI({post,openJob,getAutoBuild:()=>autoDefault});
installLocalBuilders({api,post,openJob});
installOperations({api,post,openJob});
installPhotoMaterials();
updateAutoControls();

api('/api/forge/health').then(j=>{$('#connection').textContent='Connected to '+j.provider+'. Planning and building run in parallel; AUTO BUILD is optional.'}).catch(e=>{$('#connection').textContent='Planner offline: '+e.message});

document.addEventListener('asset-forge-library-use',e=>{startMode('new');librarySelections=[e.detail];$('#assetInfo').textContent='NEW ASSET · pinned '+e.detail.name+' v'+e.detail.version+' as '+e.detail.role;$('#prompt').focus();});

function renderQuality(j){
 const root=$('#qualityReview');root.replaceChildren();if(!j.quality)return;
 const summary=document.createElement('p');summary.textContent='Quality: '+j.quality.status.replaceAll('_',' ')+(j.quality.errors?.length?' — '+j.quality.errors.join('; '):'');root.append(summary);
 if(j.artifacts?.quality)link(root,'QUALITY REPORT',j.artifacts.quality);
 if(j.state==='review_required'&&!j.quality.passed){const b=document.createElement('button');b.textContent='RECHECK EXPORT';b.onclick=async()=>{try{const {job}=await post('/api/forge/jobs/'+j.id+'/validate',{});applyJob(job);pollTimer=setTimeout(()=>poll(job.id),1000);}catch(e){error(e);}};root.append(b);}
 if(j.state==='complete'&&j.visualReview?.approved){const label=document.createElement('label'),rights=document.createElement('input');rights.type='checkbox';label.append(rights,document.createTextNode(' I have rights to reuse this geometry and its included materials.'));const b=document.createElement('button');b.textContent=j.savedResource?'SAVED TO LIBRARY':'SAVE AS REUSABLE ASSET';b.disabled=!!j.savedResource;b.onclick=async()=>{try{if(!rights.checked)throw Error('Confirm reuse rights first.');applyJob((await post('/api/forge/jobs/'+j.id+'/save-resource',{rightsConfirmed:true})).job);}catch(e){error(e);}};root.append(label,b);}
 if(j.state==='review_required'&&j.quality.passed){
  const note=document.createElement('input');note.placeholder='Visual review notes';note.setAttribute('aria-label','Visual review notes');root.append(note);
  for(const [title,approved] of [['APPROVE APPEARANCE',true],['REQUEST CHANGES',false]]){const b=document.createElement('button');b.textContent=title;b.onclick=async()=>{b.disabled=true;try{applyJob((await post('/api/forge/jobs/'+j.id+'/review',{approved,note:note.value})).job);}catch(e){error(e);b.disabled=false;}};root.append(b);}
 }
}
$('#cancelJob').onclick=async()=>{try{const {job}=await post('/api/forge/jobs/'+currentJob.id+'/cancel',{});applyJob(job);clearTimeout(pollTimer);pollTimer=setTimeout(()=>poll(job.id),1000);}catch(e){error(e);}};
$('#retryJob').onclick=async()=>{try{const {job}=await post('/api/forge/jobs/'+currentJob.id+'/retry',{});applyJob(job);clearTimeout(pollTimer);pollTimer=setTimeout(()=>poll(job.id),1000);}catch(e){error(e);}};
$('#jobLogs').onclick=async()=>{try{const data=await api('/api/forge/jobs/'+currentJob.id+'/logs');log(Object.entries(data.logs).map(([name,body])=>name+'\n'+body).join('\n\n')||'No process logs yet.');}catch(e){error(e);}};

document.addEventListener('asset-forge-geometry-use',event=>{const m=event.detail;resetJob();clearModel();currentMode='edit';currentAsset=m.files.blend.path;$('#assetInfo').textContent=m.name+' v'+m.version+' · editing a copy';showWorkspace();loadModel(m.files.glb.url).catch(error);log('Describe your changes. The approved library resource stays intact.');});
const requestedJob=new URLSearchParams(location.search).get('job');
if(requestedJob&&/^[a-f0-9-]{36}$/.test(requestedJob))api('/api/forge/jobs/'+requestedJob).then(({job})=>openJob(job)).catch(error);

installSceneWorkspace();

// Acknowledge job controls immediately and prevent repeated clicks while pending.
for(const [id,label,message] of [
 ['cancelJob','STOPPING…','Requesting cancellation; saved files will be preserved…'],
 ['retryJob','RESUMING…','Requesting a retry from the saved job…'],
 ['jobLogs','LOADING…','Loading the latest process logs…'],
 ['recent','LOADING JOBS…',null],
 ['autoBuild','SAVING…','Saving automatic-build preference…']
]){
 const button=$('#'+id),handler=button.onclick;
 button.onclick=async event=>{
  if(button.dataset.pending)return;
  button.dataset.pending='true';const previous=button.textContent;
  button.disabled=true;button.setAttribute('aria-busy','true');button.textContent=label;
  if(message)log(message);else $('#jobs').textContent='Loading recent jobs…';
  try{await handler(event);}finally{
   delete button.dataset.pending;button.removeAttribute('aria-busy');
   if(button.textContent===label)button.textContent=previous;
   button.disabled=id==='cancelJob'&&currentJob?.state==='cancel_requested';
  }
 };
}
