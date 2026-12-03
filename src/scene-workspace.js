import * as THREE from 'three';
import {OrbitControls} from 'three/examples/jsm/controls/OrbitControls.js';
import {TransformControls} from 'three/examples/jsm/controls/TransformControls.js';
import {GLTFLoader} from 'three/examples/jsm/loaders/GLTFLoader.js';
import {GLTFExporter} from 'three/examples/jsm/exporters/GLTFExporter.js';
import {clone as cloneSkeleton} from 'three/examples/jsm/utils/SkeletonUtils.js';
import './scene-workspace.css';
import {catalogParts,applyPartEdits,effectivelyVisible} from './model-parts.js';
import {scatterOptions} from '../scripts/workspace/scatter.mjs';
import {createScatter,disposeScatter,portableScatter,scatterControls} from './scatter-layer.js';
import {zipStore,safeMapName,chunkKey,chunkOrigin} from './map-export.js';
const E=(tag,text,className)=>{const el=document.createElement(tag);if(text!==undefined)el.textContent=text;if(className)el.className=className;return el;};
const rad=THREE.MathUtils.degToRad,deg=THREE.MathUtils.radToDeg;
const presets={daylight:{sky:0x9bafb0,sun:0xfff0d5,power:3,ambient:1.6,pos:[25,40,15]},sunset:{sky:0xa48173,sun:0xffae63,power:3.3,ambient:.9,pos:[-35,8,20]},night:{sky:0x17252f,sun:0x97bfee,power:1.1,ambient:.35,pos:[20,30,-25]},studio:{sky:0x313d38,sun:0xffffff,power:3,ambient:2,pos:[10,18,14]}};
function download(bytes,name,type){const url=URL.createObjectURL(new Blob([bytes],{type})),a=E('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),10000);}
function dispose(root){const geometries=new Set(),materials=new Set(),textures=new Set();root.traverse(o=>{if(o.geometry)geometries.add(o.geometry);for(const m of(Array.isArray(o.material)?o.material:[o.material]).filter(Boolean)){materials.add(m);for(const v of Object.values(m))if(v?.isTexture)textures.add(v);}});geometries.forEach(g=>g.dispose());materials.forEach(m=>m.dispose());textures.forEach(t=>{t.dispose();t.source?.data?.close?.();});}
function primitive(o){const group=new THREE.Group(),material=color=>new THREE.MeshStandardMaterial({color,roughness:.85});const mesh=(geometry,color,x=0,y=0,z=0)=>{const m=new THREE.Mesh(geometry,material(color));m.position.set(x,y,z);m.castShadow=true;m.receiveShadow=true;group.add(m);};
 if(o.kind==='box')mesh(new THREE.BoxGeometry(2,2,2),o.color,0,1);
 if(o.kind==='sphere')mesh(new THREE.SphereGeometry(1,20,12),o.color,0,1);
 if(o.kind==='cylinder')mesh(new THREE.CylinderGeometry(1,1,2,18),o.color,0,1);
 if(o.kind==='tree'){mesh(new THREE.CylinderGeometry(.16,.24,2.5,8),0x73533b,0,1.25);mesh(new THREE.ConeGeometry(1.3,3,9),o.color,0,2.9);mesh(new THREE.ConeGeometry(.9,2.3,9),o.color,0,4.1);}
 return group;
}
export function installSceneWorkspace(){
 const entry=E('button',undefined,'mode ws-entry');entry.id='sceneWorkspace';entry.innerHTML='<b>WORKSPACE</b><span>Arrange a scene · search assets · edit together with your agent</span>';document.querySelector('#home').insertBefore(entry,document.querySelector('#home .history'));
 const panel=E('section');panel.id='forgeWorkspace';panel.className='hidden';panel.dataset.tab='view';panel.innerHTML=`
 <div class="ws-head"><button id="wsClose" title="Back to Asset Forge">← Forge</button><div class="ws-brand">WORKSPACE<small>ASSET FORGE / SCENE EDITOR</small></div><select id="wsScenes" aria-label="Saved scene"></select><button id="wsNew">New scene</button><span class="ws-spacer"></span><span class="ws-save" id="wsSaved">Opening…</span><button id="wsExportImage">Snapshot</button><button id="wsExportMap">Export Map ZIP</button><button id="wsExport" class="ws-primary">Export GLB</button></div>
 <div class="ws-tools"><button id="wsUndo" disabled>↶ Undo</button><button id="wsRedo" disabled>↷ Redo</button><span class="ws-divider"></span><button id="wsMove" class="active">Move</button><button id="wsRotate">Rotate</button><button id="wsScale">Scale</button><button id="wsFit">Frame scene</button><span class="ws-divider"></span><button id="wsAddBox">＋ Box</button><button id="wsAddTree">＋ Tree</button><button id="wsAddSphere">＋ Sphere</button><span class="ws-divider"></span><button id="wsAddGrass">＋ Grass layer</button><button id="wsAddRocks">＋ Rock layer</button></div>
 <div class="ws-body"><aside class="ws-sidebar ws-left"><h2>Asset shelf</h2><div class="ws-tabs"><button id="wsLocal" class="active">My assets</button><button id="wsSearchTab">Find assets</button><button id="wsJobsTab">Forge jobs</button></div><div id="wsAssetActions"><button id="wsUpload">Import GLB</button><input id="wsFile" type="file" accept=".glb" hidden><p class="ws-note">Reuse imported models across scenes. GLB imports up to 64 MB and 500K triangles.</p></div><div id="wsSearchControls" hidden><form id="wsSearchForm" class="ws-search"><input id="wsQuery" placeholder="Pine tree, hangar, fence…" aria-label="Search assets"><button>Search</button></form><label>Asset type<select id="wsType"><option value="model">3D models</option><option value="material">Materials</option><option value="hdri">HDRI lighting</option><option value="pack">Asset packs</option></select></label><p class="ws-note">Free results from 3D Asset Server. Models can enter this scene; other resources open at their source.</p></div><p class="ws-note" id="wsSources"></p><div id="wsResults" class="ws-results"></div></aside>
 <main class="ws-stage" id="wsStage"><div class="ws-viewport-label">PERSPECTIVE / METERS</div><div class="ws-empty" id="wsEmpty"><span>Start with a tree or import a model.<br>Everything you place is saved automatically.</span></div><div class="ws-viewport-help">Drag to orbit · pinch / wheel to zoom · tap an object to select</div></main>
 <aside class="ws-sidebar ws-right"><h2>Scene</h2><label>Scene name<input id="wsName" maxlength="120"></label><div class="ws-object-list" id="wsObjects"></div><div class="ws-details" id="wsInspector"></div><h3>Environment</h3><label>Lighting<select id="wsLighting"><option value="daylight">Daylight</option><option value="sunset">Golden hour</option><option value="night">Moonlight</option><option value="studio">Studio</option></select></label><label>Exposure<input id="wsExposure" type="range" min="0.1" max="3" step="0.1"></label><div class="ws-row"><label>Ground<input type="color" id="wsGroundColor"></label><label>Width / m<input type="number" id="wsGroundSize" min="1" max="10000"></label></div><label><input type="checkbox" id="wsGround"> Show ground</label><label><input type="checkbox" id="wsGrid"> Show grid</label><h3>Map export</h3><label>Target<select id="wsMapTarget"><option value="generic">Generic glTF</option><option value="godot">Godot 4</option><option value="unity">Unity</option><option value="unreal">Unreal</option></select></label><label>Chunk size<select id="wsChunkSize"><option value="128">128 m</option><option value="256" selected>256 m</option><option value="512">512 m</option><option value="1024">1024 m</option></select></label><p class="ws-note">Map ZIP writes chunked GLBs with GPU-instanced foliage, world.json, provenance.json and an editable scene.json.</p><h3>Scene files</h3><div class="ws-row"><button id="wsSaveJson">Save JSON</button><button id="wsLoadJson">Load JSON</button></div><input id="wsJsonFile" type="file" accept=".json" hidden><p class="ws-note">JSON keeps editable object references on this host. GLB exports the visible geometry and materials.</p><details><summary>Agent connection</summary><p class="ws-note">Your agent edits this scene through Asset Forge’s MCP tools. Start the existing MCP adapter with <code>npm run mcp</code>.</p><div class="ws-code" id="wsAgent"></div><p class="ws-note">Read the scene first, then send commands with its current revision. Agent changes appear here automatically.</p></details></aside></div>
 <div class="ws-mobile-tabs"><button data-ws-tab="assets">Assets</button><button data-ws-tab="view" class="active">Scene</button><button data-ws-tab="inspect">Edit</button></div><div class="ws-status"><span role="status" aria-live="polite" id="wsMessage">Ready</span><span id="wsCount">0 objects</span></div>`;
 document.body.append(panel);const $=s=>panel.querySelector(s),phone=matchMedia('(pointer:coarse)').matches||innerWidth<700;
 let doc=null,selected=null,assets=[],assetMode='local',busy=0,open=false,poll=null,scene,camera,renderer,orbit,gizmo,world,ground,grid,sun,sky,resizeObserver,boxHelper,epoch=0;
 let selectedPart=null,partMode=false,partSaving=false;
 let layerDraft=null,failedLayer=null,layerSaving=false,layerAdding=false,painting=null,brushRadius=2,stroke=false,lastStamp=null,brushMesh=null;
 installToolPanel();
 const roots=new Map(),templates=new Map(),loadErrors=new Map();let work=Promise.resolve(),pendingModels=0;
 const message=(text,error=false)=>{$('#wsMessage').textContent=text;panel.querySelector('.ws-status').classList.toggle('error',error);};
 async function request(route,data){const r=await fetch('/api/workspace'+route,{signal:AbortSignal.timeout(30000),method:data===undefined?'GET':'POST',headers:data===undefined?{}:{'Content-Type':'application/json'},body:data===undefined?undefined:JSON.stringify(data)});const result=await r.json();if(!r.ok||!result.ok)throw Error(result.error||'Workspace request failed');return result;}
 const safe=fn=>async(...args)=>{try{return await fn(...args);}catch(e){message(e.message,true);}};
 function enqueue(fn){busy++;const next=work.then(fn);work=next.catch(()=>{}).finally(()=>busy--);return next;}
 async function refreshScenes(){const {scenes}=await request('/scenes');$('#wsScenes').replaceChildren(...scenes.map(s=>{const o=E('option',s.name);o.value=s.id;return o;}));if(doc)$('#wsScenes').value=doc.id;}
 async function accept(d){doc=d;if(failedLayer&&!d.scene.objects.some(o=>o.id===failedLayer.id))failedLayer=null;localStorage.setItem('forge-workspace-scene',d.id);$('#wsSaved').textContent='Saved · revision '+d.revision;$('#wsUndo').disabled=!d.canUndo;$('#wsRedo').disabled=!d.canRedo;$('#wsName').value=d.scene.name;$('#wsCount').textContent=d.scene.objects.length+' / 500 objects';$('#wsAgent').textContent='Scene: '+d.id+'\nforge_workspace_get\nforge_workspace_edit\nforge_asset_search';$('#wsEmpty').style.display=d.scene.objects.length?'none':'';
  for(const [key,id]of Object.entries({lighting:'wsLighting',exposure:'wsExposure',groundColor:'wsGroundColor',groundSize:'wsGroundSize'}))$('#'+id).value=d.scene.environment[key];$('#wsGrid').checked=d.scene.environment.grid;$('#wsGround').checked=d.scene.environment.ground;
  if(!d.scene.objects.some(o=>o.id===selected)){selected=null;selectedPart=null;setPainting(null);}await syncWorld();renderObjects();renderInspector();
 }
 function command(cmd,revision){return enqueue(async()=>{if(!doc)throw Error('Open a scene first');$('#wsSaved').textContent='Saving…';try{const result=await request('/scenes/'+doc.id+'/commands',{revision:revision??doc.revision,command:cmd});await accept(result.document);message('Saved to your PC');if(cmd.op==='rename')await refreshScenes();return result.document;}catch(e){$('#wsSaved').textContent='Edit not saved';const latest=await request('/scenes/'+doc.id).catch(()=>null);if(latest)await accept(latest.document);throw e;}});}
 function setTab(tab){if(tab==='tools'||tab==='assets')showLeft(tab);panel.dataset.tab=tab;panel.querySelectorAll('[data-ws-tab]').forEach(b=>b.classList.toggle('active',b.dataset.wsTab===tab));resize();if(tab==='inspect'&&matchMedia('(max-width:700px)').matches&&selected)$('#wsInspector').scrollIntoView({block:'start'});}
 panel.querySelectorAll('[data-ws-tab]').forEach(b=>b.onclick=()=>setTab(b.dataset.wsTab));
 function init(){
  scene=new THREE.Scene();camera=new THREE.PerspectiveCamera(45,1,.1,20000);camera.position.set(18,14,20);renderer=new THREE.WebGLRenderer({antialias:!phone,preserveDrawingBuffer:true});renderer.setPixelRatio(Math.min(devicePixelRatio,phone?1.25:2));renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.shadowMap.enabled=!phone;renderer.shadowMap.type=THREE.PCFSoftShadowMap;$('#wsStage').append(renderer.domElement);
  renderer.domElement.addEventListener('webglcontextlost',e=>{e.preventDefault();message('3D memory limit reached. Reopen Workspace to restore the view.',true);});
  orbit=new OrbitControls(camera,renderer.domElement);orbit.target.set(0,1,0);orbit.enableDamping=true;orbit.maxDistance=15000;
  world=new THREE.Group();scene.add(world);ground=new THREE.Mesh(new THREE.PlaneGeometry(1,1),new THREE.MeshStandardMaterial({color:0x52664a,roughness:1}));ground.rotation.x=-Math.PI/2;ground.position.y=-.02;ground.receiveShadow=true;scene.add(ground);grid=new THREE.GridHelper(100,100,0x798574,0x63715c);grid.position.y=.002;scene.add(grid);
  sky=new THREE.HemisphereLight(0xd9e6de,0x3b422d,1.5);sun=new THREE.DirectionalLight(0xfff1dc,3);sun.castShadow=!phone;sun.shadow.mapSize.set(1024,1024);Object.assign(sun.shadow.camera,{left:-40,right:40,top:40,bottom:-40,near:.1,far:180});sun.shadow.normalBias=.06;scene.add(sky,sun,sun.target);
  gizmo=new TransformControls(camera,renderer.domElement);gizmo.setSize(phone?.8:1);scene.add(gizmo.getHelper());gizmo.addEventListener('dragging-changed',e=>{orbit.enabled=!e.value;});gizmo.addEventListener('mouseUp',safe(async()=>{const root=roots.get(selected);if(partMode){const row=currentPart();if(row&&!row.locked)await savePart({position:row.node.position.toArray(),rotation:[row.node.rotation.x,row.node.rotation.y,row.node.rotation.z],scale:row.node.scale.toArray()});}else if(root)await command({op:'update',objectId:selected,changes:{position:root.position.toArray(),rotation:[root.rotation.x,root.rotation.y,root.rotation.z],scale:root.scale.toArray()}});}));
  installPainting();
  let down;renderer.domElement.addEventListener('pointerdown',e=>{if(painting)return;down={x:e.clientX,y:e.clientY,gizmo:!!gizmo.axis};});renderer.domElement.addEventListener('pointerup',e=>{if(painting||!down||down.gizmo||gizmo.axis||Math.hypot(e.clientX-down.x,e.clientY-down.y)>6)return;const rect=renderer.domElement.getBoundingClientRect(),ray=new THREE.Raycaster();ray.setFromCamera(new THREE.Vector2((e.clientX-rect.left)/rect.width*2-1,-(e.clientY-rect.top)/rect.height*2+1),camera);const hit=ray.intersectObjects([...roots.values()],true).find(h=>effectivelyVisible(h.object));let o=hit?.object;while(o&&!o.userData.workspaceId)o=o.parent;select(o?.userData.workspaceId||null,partMode&&o?.userData.kind==='model'?hit?.object.userData.forgePartPath:null);});
  resizeObserver=new ResizeObserver(resize);resizeObserver.observe($('#wsStage'));resize();renderer.setAnimationLoop(()=>{if(!open)return;orbit.update();boxHelper?.update();renderer.render(scene,camera);});
 }
 function resize(){if(!renderer)return;const host=$('#wsStage'),w=host.clientWidth,h=host.clientHeight;if(!w||!h)return;renderer.setSize(w,h,false);camera.aspect=w/h;camera.updateProjectionMatrix();}
 function selectionVisual(){gizmo?.detach();if(boxHelper){scene.remove(boxHelper);boxHelper.dispose();boxHelper=null;}const row=partMode?currentPart():null,root=partMode?row?.node:roots.get(selected);if(root&&effectivelyVisible(root)){if(!painting&&!partSaving&&(!partMode||!row.locked))gizmo.attach(root);boxHelper=new THREE.BoxHelper(root,0xe0ed9b);scene.add(boxHelper);}updateToolSelection();}
 function select(id,part=null){if(partSaving){message('Saving part; please wait');return;}if(failedLayer&&id!==failedLayer.id){message('Retry or discard the unsaved layer changes in Edit first',true);return;}if(layerSaving){message('Saving layer; selection will be available in a moment');return;}if(layerDraft&&!layerSaving){message('Release the slider or finish the brush stroke before changing selection',true);return;}if(painting?.id!==id)setPainting(null);selected=id;selectedPart=part;selectionVisual();renderObjects();renderInspector();if(id&&phone)setTab('inspect');}
 async function modelTemplate(asset){if(!templates.has(asset.id)){const promise=new GLTFLoader().loadAsync(asset.url).then(g=>g.scene);templates.set(asset.id,promise);promise.catch(()=>templates.delete(asset.id));}return templates.get(asset.id);}
 async function syncWorld(){if(!renderer)return;const currentEpoch=epoch,wanted=new Set(doc.scene.objects.map(o=>o.id));for(const [id,root]of roots)if(!wanted.has(id)){world.remove(root);releaseRoot(root);roots.delete(id);loadErrors.delete(id);}
  const env=doc.scene.environment,p=presets[env.lighting];scene.background=new THREE.Color(p.sky);scene.fog=new THREE.Fog(p.sky,150,600);sun.color.set(p.sun);sun.intensity=p.power;sun.position.fromArray(p.pos);sky.intensity=p.ambient;renderer.toneMappingExposure=env.exposure;ground.material.color.set(env.groundColor);ground.scale.set(env.groundSize,env.groundSize,1);ground.visible=env.ground;grid.visible=env.grid;grid.scale.setScalar(env.groundSize/100);
  for(const o of doc.scene.objects){let root=roots.get(o.id);const signature=o.kind+':'+(o.assetId||'');if(root&&root.userData.signature!==signature){world.remove(root);releaseRoot(root);roots.delete(o.id);root=null;}if(!root){root=new THREE.Group();root.userData.workspaceId=o.id;root.userData.kind=o.kind;root.userData.signature=signature;root.userData.primitive=!['model','scatter'].includes(o.kind);roots.set(o.id,root);world.add(root);
    if(o.kind==='model'){const asset=assets.find(a=>a.id===o.assetId);if(!asset){loadErrors.set(o.id,'Model missing from this host');message('Model missing: '+o.name,true);}else{pendingModels++;modelTemplate(asset).then(template=>{if(epoch!==currentEpoch||roots.get(o.id)!==root)return;const model=cloneSkeleton(template);model.traverse(m=>{if(m.isMesh){m.castShadow=!phone;m.receiveShadow=!phone;}});root.add(model);applyPartEdits(model,doc.scene.objects.find(x=>x.id===o.id)?.partEdits||[]);if(selected===o.id)renderInspector();root.userData.provenance={source:asset.source,license:asset.license,author:asset.author};selectionVisual();}).catch(e=>{if(epoch===currentEpoch){loadErrors.set(o.id,e.message);message('Could not load '+o.name+': '+e.message,true);}}).finally(()=>{pendingModels--;});}}
    else if(o.kind!=='scatter')root.add(primitive(o));
   }
   if(o.kind==='scatter')updateScatter(o,root);
   if(o.kind==='model'&&root.children[0]){try{applyPartEdits(root.children[0],o.partEdits||[]);loadErrors.delete(o.id);}catch(e){loadErrors.set(o.id,e.message);message(e.message,true);}}
   root.name=o.name;root.position.fromArray(o.position);root.rotation.set(...o.rotation);root.scale.fromArray(o.scale);root.visible=o.visible;if(root.userData.primitive)root.traverse(m=>{if(m.isMesh&&!(o.kind==='tree'&&m.geometry.type==='CylinderGeometry'))m.material.color.set(o.color);});
  }selectionVisual();
 }
 function frame(id,part=null){const root=roots.get(id),target=part&&root?.children[0]?catalogParts(root.children[0]).byPath.get(part)?.node:id?root:world;if(!target)return;const b=new THREE.Box3().setFromObject(target);if(b.isEmpty()){orbit.target.set(0,1,0);camera.position.set(18,14,20);return;}const c=b.getCenter(new THREE.Vector3()),size=b.getSize(new THREE.Vector3()).length(),distance=Math.max(5,size*.95);orbit.target.copy(c);camera.position.copy(c).add(new THREE.Vector3(distance,distance*.65,distance));orbit.update();}
 function renderObjects(){$('#wsObjects').replaceChildren(...doc.scene.objects.map(o=>{const b=E('button',o.name+(o.visible?'':' · hidden'));b.classList.toggle('active',o.id===selected);b.dataset.objectId=o.id;b.onclick=()=>select(o.id);return b;}));}
 function field(label,value,type='text',change){const l=E('label',label),input=E('input');input.type=type;input.value=value;input.onchange=safe(()=>change(input.value));l.append(input);return l;}
 function renderInspector(){const box=$('#wsInspector');box.replaceChildren();const o=doc?.scene.objects.find(o=>o.id===selected);if(!o){box.append(E('p','Select an object to change its position, size, and appearance.','ws-note'));return;}
  if(o.kind==='model'){if(partMode&&selectedPart){renderPartInspector(box,o);renderParts(box,o);return;}renderParts(box,o);}
  if(o.kind==='scatter'){
   box.append(E('h3',o.assetId?'Model scatter':'Live '+o.scatter.type+' layer'));
   box.append(scatterControls(o,{preview:recipe=>previewScatter(o.id,recipe),commit:recipe=>commitScatter(o.id,recipe),paint:mode=>setPainting(mode),painting:painting?.mode,brush:brushRadius,setBrush:value=>brushRadius=value}));
   const stats=E('p',scatterSummary(roots.get(o.id)),'ws-note');stats.id='wsLayerStats';box.append(stats);
   if(failedLayer?.id===o.id){const warning=E('p','Save was not confirmed. Showing the last known saved layer.','ws-note');box.append(warning);for(const [label,fn]of [['Retry changes',()=>commitScatter(o.id,failedLayer.recipe)],['Discard changes',()=>{failedLayer=null;$('#wsSaved').textContent='Saved · revision '+doc.revision;renderInspector();message('Unsaved changes discarded');}]]){const b=E('button',label);b.onclick=fn;box.append(b);}}
  }
  box.append(E('h3','Selected object'),field('Name',o.name,'text',name=>command({op:'update',objectId:o.id,changes:{name}})));
  for(const key of ['position','rotation','scale']){box.append(E('label',key==='rotation'?'Rotation / degrees':key==='position'?'Position / meters':'Scale'));const row=E('div',undefined,'ws-vector');['X','Y','Z'].forEach((axis,i)=>{const wrap=E('div'),input=E('input');input.type='number';input.step=key==='scale'?'.1':key==='rotation'?'5':'.25';input.value=Number((key==='rotation'?deg(o[key][i]):o[key][i]).toFixed(3));input.setAttribute('aria-label',key+' '+axis);if(key==='scale')input.min='.001';input.onchange=safe(()=>{const vec=[...doc.scene.objects.find(x=>x.id===o.id)[key]];vec[i]=key==='rotation'?rad(Number(input.value)):Number(input.value);return command({op:'update',objectId:o.id,changes:{[key]:vec}});});wrap.append(E('span',axis),input);row.append(wrap);});box.append(row);}
  if(o.kind!=='model'&&!o.assetId)box.append(field('Color',o.color,'color',color=>command({op:'update',objectId:o.id,changes:{color}})));
  const row=E('div',undefined,'ws-row');for(const [label,action]of [['Frame',()=>frame(o.id)],['Duplicate',()=>command({op:'duplicate',objectId:o.id})],['Delete',()=>command({op:'delete',objectId:o.id})]]){const b=E('button',label);b.onclick=safe(action);row.append(b);}box.append(row);const visibility=E('button',o.visible?'Hide object':'Show object');visibility.onclick=safe(()=>command({op:'update',objectId:o.id,changes:{visible:!o.visible}}));box.append(visibility);if(loadErrors.has(o.id))box.append(E('p',loadErrors.get(o.id),'ws-note'));
 }
 async function add(kind,asset){const before=new Set(doc.scene.objects.map(o=>o.id));await command({op:'add',object:{kind,name:asset?.name||({tree:'Pine tree',box:'Box',sphere:'Sphere'}[kind]||kind),assetId:asset?.id,color:kind==='tree'?'#5b7748':'#c5a476',position:[Math.round(orbit.target.x),0,Math.round(orbit.target.z)]}});const item=doc.scene.objects.find(o=>!before.has(o.id));if(item)select(item.id);}

 function releaseRoot(root){if(root.userData.kind==='scatter')disposeScatter(root);else if(root.userData.primitive)dispose(root);}
 function scatterSummary(root){const s=root?.userData.scatterStats;return s?s.count+' instances · '+s.triangles.toLocaleString()+' triangles'+(s.capped?' · density capped for this model':''):'Preparing layer…';}
 function ensureLayerSaved(){if(partSaving)throw Error('Wait for the part edit to save');if(layerDraft||failedLayer||layerSaving)throw Error('Save or discard layer changes before exporting or closing');}
 async function updateScatter(o,root){
  const key=JSON.stringify([o.scatter,o.assetId,o.color]);if(root.userData.scatterKey===key)return;
  root.userData.scatterKey=key;const ticket=(root.userData.scatterTicket||0)+1;root.userData.scatterTicket=ticket;pendingModels++;
  try{
   let template,asset;if(o.assetId){asset=assets.find(a=>a.id===o.assetId);if(!asset)throw Error('Scatter model missing from this host');template=await modelTemplate(asset);}
   if(roots.get(o.id)!==root||root.userData.scatterTicket!==ticket)return;
   const content=createScatter(o,template);disposeScatter(root);root.clear();root.add(content);
   root.userData.scatterStats=content.userData.scatterStats;root.userData.scatterRecipe=o.scatter;
   root.userData.provenance=asset?{source:asset.source,license:asset.license,author:asset.author}: {source:'Asset Forge procedural starter',license:'Original procedural geometry'};
   loadErrors.delete(o.id);
   if(selected===o.id){const el=$('#wsLayerStats');if(el)el.textContent=scatterSummary(root);selectionVisual();}
  }catch(e){if(roots.get(o.id)!==root||root.userData.scatterTicket!==ticket)return;loadErrors.set(o.id,e.message);message('Layer preview failed: '+e.message,true);}
  finally{pendingModels--;}
 }
 function previewScatter(id,recipe){
  if(layerSaving)return;const o=doc.scene.objects.find(x=>x.id===id),root=roots.get(id);if(!o||!root)return;
  layerDraft??={id,sceneId:doc.id,revision:doc.revision,recipe};layerDraft.recipe=recipe;failedLayer=null;
  $('#wsSaved').textContent='Preview · not saved';message('Live preview · release the control to save');
  updateScatter({...o,scatter:recipe},root);
 }
 async function commitScatter(id,recipe){
  if(layerSaving)return;layerSaving=true;const revision=layerDraft?.revision??doc.revision;
  layerDraft=null;failedLayer=null;$('#wsInspector').inert=true;$('#wsSaved').textContent='Saving layer…';message('Saving layer settings…');
  try{await command({op:'update',objectId:id,changes:{scatter:recipe}},revision);message('Layer saved · '+scatterSummary(roots.get(id)));}
  catch(e){const saved=doc.scene.objects.find(o=>o.id===id);if(saved&&roots.has(id))updateScatter(saved,roots.get(id));failedLayer=saved?{id,recipe}:null;renderInspector();$('#wsSaved').textContent=saved?'Save not confirmed':'Saved · revision '+doc.revision;message('Layer save not confirmed: '+e.message+' Retry or discard the changes in Edit.',true);}
  finally{layerSaving=false;$('#wsInspector').inert=false;}
 }
 async function addScatter(type,asset){
  if(layerAdding)return;layerAdding=true;
  try{ensureLayerSaved();message('Creating '+(asset?'model scatter':type+' layer')+'…');
  const state=await request('/status');if(!state.capabilities?.scatterLayers)throw Error('Restart the Asset Forge widget to enable live layers, then reopen Workspace.');
  const spec={kind:'scatter',name:asset?asset.name+' scatter':type==='grass'?'Grass layer':'Rock layer',assetId:asset?.id,color:type==='grass'?'#73944b':'#8f9189',scatter:scatterOptions({type}),position:[Math.round(orbit.target.x),0,Math.round(orbit.target.z)]};
  if(asset){const check=createScatter(spec,await modelTemplate(asset));disposeScatter(check);}
  const before=new Set(doc.scene.objects.map(o=>o.id));await command({op:'add',object:spec});
  const added=doc.scene.objects.find(o=>!before.has(o.id));if(added){select(added.id);frame(added.id);}message('Layer saved. Drag a slider to preview; release to save.');
  }finally{layerAdding=false;}
 }
 function setPainting(mode){
  const o=doc?.scene.objects.find(x=>x.id===selected);
  if(mode){partMode=false;selectedPart=null;}
  if(mode&&(!o||o.kind!=='scatter'||layerSaving)){message('Select a saved grass or rock layer first',true);return;}
  painting=mode?{id:selected,mode}:null;stroke=false;lastStamp=null;
  if(orbit)orbit.enabled=!painting;if(gizmo){gizmo.enabled=!painting;gizmo.detach();}
  if(brushMesh)brushMesh.visible=false;
  if(renderer)renderer.domElement.style.cursor=painting?'crosshair':'';
  panel.querySelectorAll('[data-paint]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.paint===mode)));
  if(mode)message(mode==='add'?'Paint mode: drag inside the patch to draw an area. Release to save.':'Erase mode: drag over the layer. Release to save.');
  else if(selected)selectionVisual();
 }
 function installPainting(){
  brushMesh=new THREE.Mesh(new THREE.RingGeometry(.97,1,48),new THREE.MeshBasicMaterial({color:0xe1f6a2,side:THREE.DoubleSide,depthTest:false,transparent:true,opacity:.85}));
  brushMesh.visible=false;brushMesh.renderOrder=10;scene.add(brushMesh);
  const canvas=renderer.domElement,ray=new THREE.Raycaster(),plane=new THREE.Plane();
  function point(event){
   const root=roots.get(painting?.id);if(!root)return null;
   const rect=canvas.getBoundingClientRect();ray.setFromCamera(new THREE.Vector2((event.clientX-rect.left)/rect.width*2-1,-(event.clientY-rect.top)/rect.height*2+1),camera);
   root.updateMatrixWorld(true);const normal=new THREE.Vector3(0,1,0).transformDirection(root.matrixWorld);
   plane.setFromNormalAndCoplanarPoint(normal,root.getWorldPosition(new THREE.Vector3()));const hit=ray.ray.intersectPlane(plane,new THREE.Vector3());if(!hit)return null;
   brushMesh.visible=true;brushMesh.position.copy(hit).addScaledVector(normal,.02);brushMesh.quaternion.setFromUnitVectors(new THREE.Vector3(0,0,1),normal);brushMesh.scale.setScalar(brushRadius*Math.max(...root.scale.toArray()));
   return root.worldToLocal(hit);
  }
  function stamp(event){
   const p=point(event),o=doc.scene.objects.find(x=>x.id===painting?.id);if(!p||!o)return;
   const recipe=structuredClone(layerDraft?.recipe||o.scatter);
   if(Math.abs(p.x)>recipe.width/2||Math.abs(p.z)>recipe.depth/2){message('Paint inside the layer patch. Increase its width or depth for more room.');return;}
   if(lastStamp&&Math.hypot(p.x-lastStamp.x,p.z-lastStamp.z)<brushRadius*.35)return;
   if(recipe.stamps.length>=128){message('Brush limit reached. Undo a stroke or fill the rectangle to start again.',true);return;}
   if(painting.mode==='add'&&recipe.region==='rectangle'){recipe.region='paint';recipe.stamps=[];}
   recipe.stamps.push({x:p.x,z:p.z,radius:brushRadius,erase:painting.mode==='erase'});lastStamp=p;previewScatter(o.id,scatterOptions(recipe));
  }
  canvas.addEventListener('pointerdown',event=>{
   if(!painting||layerSaving||event.button!==0)return;event.preventDefault();event.stopImmediatePropagation();canvas.setPointerCapture(event.pointerId);stroke=true;lastStamp=null;stamp(event);
  },true);
  canvas.addEventListener('pointermove',event=>{if(!painting)return;point(event);if(stroke){event.preventDefault();event.stopImmediatePropagation();stamp(event);}},true);
  const end=event=>{if(!painting||!stroke)return;event.preventDefault();event.stopImmediatePropagation();stroke=false;lastStamp=null;if(canvas.hasPointerCapture(event.pointerId))canvas.releasePointerCapture(event.pointerId);if(layerDraft)commitScatter(layerDraft.id,layerDraft.recipe);};
  canvas.addEventListener('pointerup',end,true);canvas.addEventListener('pointercancel',end,true);
 }
 $('#wsAddGrass').onclick=safe(()=>addScatter('grass'));$('#wsAddRocks').onclick=safe(()=>addScatter('rocks'));


 function installToolPanel(){
  const left=$('.ws-left'),shelf=E('section');shelf.id='wsAssetShelf';while(left.firstChild)shelf.append(left.firstChild);
  const tabs=E('div',undefined,'ws-tabs ws-panel-tabs');for(const [id,label,tab]of [['wsToolsTab','Tools','tools'],['wsAssetsTab','Assets','assets']]){const b=E('button',label);b.id=id;b.onclick=()=>{showLeft(tab);if(matchMedia('(max-width:700px)').matches)setTab(tab);};tabs.append(b);}
  const tools=E('section');tools.id='wsToolPanel';const toolbar=$('.ws-tools');toolbar.remove();left.append(tabs,tools,shelf);
  const group=(title,ids)=>{const section=E('section',undefined,'ws-tool-group');section.append(E('h3',title));const grid=E('div',undefined,'ws-tool-grid');for(const id of ids){const b=toolbar.querySelector('#'+id)||$('#'+id);if(b)grid.append(b);}section.append(grid);tools.append(section);return grid;};
  const modes=group('Select',[]);for(const [id,label,mode]of [['wsObjectMode','Objects',false],['wsPartMode','Parts',true]]){const b=E('button',label);b.id=id;b.onclick=()=>{try{ensureLayerSaved();setPainting(null);partMode=mode;selectedPart=null;selectionVisual();renderInspector();message(mode?'Parts mode: click a mesh or choose a group in the parts list.':'Objects mode: select and edit a whole scene object.');}catch(e){message(e.message,true);}};modes.append(b);}
  const info=E('p','Nothing selected','ws-note');info.id='wsSelectionLabel';tools.append(info);
  group('Transform',['wsMove','wsRotate','wsScale']);const edit=group('Edit',[]);
  for(const [id,label,fn]of [['wsRemoveSelection','Delete object',async()=>{ensureLayerSaved();if(!selected)return;if(partMode)await savePart({removed:true});else await command({op:'delete',objectId:selected});}],['wsFrameSelection','Frame selection',()=>frame(selected,selectedPart)]]){const b=E('button',label);b.id=id;b.onclick=async()=>{try{await fn();}catch(e){message(e.message,true);}};edit.append(b);}
  group('History',['wsUndo','wsRedo']);group('Add to scene',['wsAddBox','wsAddSphere','wsAddTree','wsAddGrass','wsAddRocks']);group('View',['wsFit']);group('Files',['wsUpload','wsSaveJson','wsLoadJson','wsExportImage','wsExportMap','wsExport']);
  tools.append(E('p','Select Objects for whole packs, or Parts for meshes and groups inside an imported model. Changes autosave; Undo restores removals.','ws-note'));
  const mobile=E('button','Tools');mobile.dataset.wsTab='tools';panel.querySelector('.ws-mobile-tabs').prepend(mobile);
  showLeft('tools');
 }
 function showLeft(tab){$('#wsToolPanel').hidden=tab!=='tools';$('#wsAssetShelf').hidden=tab==='tools';$('#wsToolsTab').classList.toggle('active',tab==='tools');$('#wsAssetsTab').classList.toggle('active',tab!=='tools');}
 function currentPart(){const model=roots.get(selected)?.children[0];return model&&selectedPart?catalogParts(model).byPath.get(selectedPart):null;}
 function updateToolSelection(){
  const o=doc?.scene.objects.find(x=>x.id===selected),row=partMode?currentPart():null;
  $('#wsObjectMode').classList.toggle('active',!partMode);$('#wsPartMode').classList.toggle('active',partMode);$('#wsObjectMode').setAttribute('aria-pressed',String(!partMode));$('#wsPartMode').setAttribute('aria-pressed',String(partMode));
  $('#wsSelectionLabel').textContent=row?'Part: '+row.name+' · '+row.path:o?'Object: '+o.name:'Nothing selected';
  $('#wsRemoveSelection').textContent=partMode?'Remove part':'Delete object';$('#wsRemoveSelection').disabled=partSaving||!o||(partMode&&(!row||row.locked||!effectivelyVisible(row.node)));
  $('#wsFrameSelection').disabled=!o||(partMode&&!row);for(const id of ['wsMove','wsRotate','wsScale'])$('#'+id).disabled=partSaving||!o||(partMode&&(!row||row.locked||!effectivelyVisible(row.node)));
 }
 function renderParts(box,o){
  const model=roots.get(o.id)?.children[0];box.append(E('h3','Pack parts'));
  if(!model){box.append(E('p','Loading model parts…','ws-note'));return;}
  const reset=E('button','Restore all parts');reset.disabled=partSaving||!o.partEdits?.length;reset.onclick=safe(async()=>{ensureLayerSaved();await command({op:'update',objectId:o.id,changes:{partEdits:[]}},doc.revision);message('All part edits reset to the original model');});box.append(reset);
  const catalog=catalogParts(model);if(catalog.reason){box.append(E('p',catalog.reason,'ws-note'));return;}
  const {rows}=catalog,search=E('input'),list=E('div',undefined,'ws-part-list');search.type='search';search.placeholder='Find a mesh or group';search.setAttribute('aria-label','Find model part');box.append(search,list);
  function render(){list.replaceChildren();const matches=rows.filter(r=>r.name.toLowerCase().includes(search.value.toLowerCase())||r.path===search.value);
   for(const r of matches.slice(0,150)){const b=E('button',r.name+' · '+(r.node.isMesh?'mesh':'group')+(!effectivelyVisible(r.node)?' · removed/hidden':''));b.dataset.partPath=r.path;b.title=r.name+' ['+r.path+']';b.style.paddingLeft=(8+Math.min(r.depth,5)*10)+'px';b.classList.toggle('active',selectedPart===r.path);b.onclick=()=>{if(partSaving)return;try{ensureLayerSaved();partMode=true;select(o.id,r.path);}catch(e){message(e.message,true);}};list.append(b);}
   if(matches.length>150)list.append(E('p','Showing 150 matches. Refine the search.','ws-note'));
  }search.oninput=render;render();box.append(E('p','Select a mesh or group here, or use Parts mode and click in the scene. A fused mesh is one part. Original shelf files stay intact.','ws-note'));
 }
 function renderPartInspector(box,o){
  const r=currentPart();if(!r){selectedPart=null;box.append(E('p','Part unavailable. Select another part.','ws-note'));return;}
  box.append(E('h3',r.name),E('p','Part '+r.path+' · transforms are relative to its parent','ws-note'));
  if(r.locked){box.append(E('p','This part uses a rig, mirrored scale or an unsupported transform. Edit it in Blender; whole-object controls remain available.','ws-note'));return;}
  const edit=(label,fn)=>{const b=E('button',label);b.onclick=safe(fn);box.append(b);return b;};
  edit('Remove part',()=>savePart({removed:true})).disabled=!effectivelyVisible(r.node)||partSaving;
  edit('Restore / reset part',()=>savePart(null));edit('Frame part',()=>frame(o.id,r.path));
  if(r.path.includes('/'))edit('Select parent group',()=>select(o.id,r.path.slice(0,r.path.lastIndexOf('/'))));
  if(!effectivelyVisible(r.node)){box.append(E('p','This part or its parent is removed/hidden. Restore the removed parent to see its children.','ws-note'));return;}
  for(const key of ['position','rotation','scale']){box.append(E('label',key==='rotation'?'Part rotation / degrees':key==='position'?'Part position / meters':'Part scale'));const row=E('div',undefined,'ws-vector');['X','Y','Z'].forEach((axis,i)=>{const input=E('input');input.type='number';input.step=key==='rotation'?5:.1;input.setAttribute('aria-label','Part '+key+' '+axis);const values=key==='rotation'?[r.node.rotation.x,r.node.rotation.y,r.node.rotation.z]:r.node[key].toArray();input.value=Number((key==='rotation'?deg(values[i]):values[i]).toFixed(4));if(key==='scale')input.min=.001;input.onchange=safe(()=>{const next=[...values];next[i]=key==='rotation'?rad(Number(input.value)):Number(input.value);return savePart({[key]:next});});row.append(input);});box.append(row);}
 }
 async function savePart(changes){
  if(partSaving)return;ensureLayerSaved();const o=doc.scene.objects.find(x=>x.id===selected),r=currentPart();if(!o||o.kind!=='model'||!r)throw Error('Choose an imported model part first');if(r.locked)throw Error('This part requires editing in Blender');
  const edits=structuredClone(o.partEdits||[]),i=edits.findIndex(e=>e.path===r.path);
  if(changes===null){if(i>=0)edits.splice(i,1);}else{const edit={...(i>=0?edits[i]:{path:r.path}),...changes};if(i>=0)edits[i]=edit;else edits.push(edit);}
  partSaving=true;$('#wsInspector').inert=true;selectionVisual();message('Saving part edit…');
  try{await command({op:'update',objectId:o.id,changes:{partEdits:edits}},doc.revision);message(changes?.removed?'Part removed from this copy · Undo or Restore brings it back':changes===null?'Part restored to its original settings':'Part edit saved');}
  catch(e){await syncWorld();const recovered=doc.scene.objects.find(x=>x.id===o.id);if(recovered?.partEdits?.length===edits.length&&edits.every(e=>{const saved=recovered.partEdits.find(x=>x.path===e.path);return saved&&Object.keys(saved).length===Object.keys(e).length&&Object.entries(e).every(([key,value])=>JSON.stringify(saved[key])===JSON.stringify(value));})){$('#wsSaved').textContent='Saved · revision '+doc.revision;message('Part edit saved · confirmed after reconnecting');}else{$('#wsSaved').textContent='Part save not confirmed';message('Part save not confirmed: '+e.message+'. Showing the last known saved version; retry the edit.',true);}}
  finally{partSaving=false;$('#wsInspector').inert=false;renderInspector();selectionVisual();}
 }

 function sourceLink(url,label='Open source'){try{const u=new URL(url);if(!['https:','http:'].includes(u.protocol))return E('span','Source unavailable');const a=E('a',label);a.href=u.href;a.target='_blank';a.rel='noopener noreferrer';return a;}catch{return E('span','Local file');}}
 function card(asset,external=false){const c=E('div',undefined,'ws-card');if(external&&asset.thumbnailUrl?.startsWith('https://')){const image=E('img');image.loading='lazy';image.referrerPolicy='no-referrer';image.src=asset.thumbnailUrl;image.alt='';image.onerror=()=>image.remove();c.append(image);}c.append(E('strong',asset.title||asset.name),E('small',(asset.provider||'Saved model')+' · '+(asset.license?.name||'License unspecified')));
  if(asset.source||asset.url&&external)c.append(sourceLink(asset.source||asset.url));
  if(external){if(asset.polyCount)c.append(E('small',Number(asset.polyCount).toLocaleString()+' source polygons'));if(asset.author)c.append(E('small','By '+asset.author));if(asset.license?.attributionRequired)c.append(E('small','Credit required'));if(asset.license?.url)c.append(sourceLink(asset.license.url,'License terms'));
   if(asset.type==='model'&&asset.downloadable&&asset.price?.free===true){const label=E('label'),reviewed=E('input');reviewed.type='checkbox';label.append(reviewed,document.createTextNode(' I reviewed the source license'));c.append(label);const button=E('button','Import & place');button.disabled=true;reviewed.onchange=()=>button.disabled=!reviewed.checked;button.onclick=safe(async()=>{button.disabled=true;button.textContent='Importing…';try{message('Downloading model and textures…');const result=await request('/acquire',{assetId:asset.id,licenseReviewed:reviewed.checked});await refreshAssets(false);await add('model',result.asset);message('Imported, placed, and saved for reuse');}finally{button.disabled=!reviewed.checked;button.textContent='Import & place';}});c.append(button);}else c.append(E('small','Use the source site for this resource.'));}
  else {const scatter=E('button','Scatter this model');scatter.onclick=safe(()=>addScatter('rocks',asset));c.append(scatter);const b=E('button','＋ Place in scene');b.onclick=safe(()=>add('model',asset));c.append(b);}return c;
 }
 async function refreshAssets(render=true){assets=(await request('/assets')).assets;if(render&&assetMode==='local'){$('#wsResults').replaceChildren(...assets.map(a=>card(a)));if(!assets.length)$('#wsResults').append(E('p','Your imported models will appear here. Add a tree above, import a GLB, or find an asset.','ws-note'));}}
 function assetTab(mode){assetMode=mode;for(const [id,key]of [['wsLocal','local'],['wsSearchTab','search'],['wsJobsTab','jobs']])$('#'+id).classList.toggle('active',key===mode);$('#wsSearchControls').hidden=mode!=='search';$('#wsAssetActions').hidden=mode!=='local';$('#wsSources').textContent='';$('#wsResults').replaceChildren();}
 $('#wsLocal').onclick=safe(async()=>{assetTab('local');await refreshAssets();});$('#wsSearchTab').onclick=()=>assetTab('search');
 $('#wsJobsTab').onclick=safe(async()=>{assetTab('jobs');message('Reading completed Forge jobs…');const r=await fetch('/api/forge/jobs'),j=await r.json();if(!r.ok||!j.ok)throw Error(j.error||'Forge worker unavailable');const jobs=(j.jobs||[]).filter(x=>x.modelUrl);for(const job of jobs){const c=E('div',undefined,'ws-card');c.append(E('strong',job.taskLabel||job.prompt?.slice(0,70)||job.id),E('small',job.state));const b=E('button','Import export');b.onclick=safe(async()=>{b.disabled=true;try{const {asset}=await request('/import-generated',{url:job.modelUrl,name:job.taskLabel||job.prompt?.slice(0,70)});await refreshAssets(false);await add('model',asset);}finally{b.disabled=false;}});c.append(b);$('#wsResults').append(c);}if(!jobs.length)$('#wsResults').append(E('p','No exported Forge jobs yet.','ws-note'));message('Choose an export to add to this scene');});
 $('#wsSearchForm').onsubmit=safe(async e=>{e.preventDefault();const query=$('#wsQuery').value.trim();if(!query)return;const button=e.target.querySelector('button');button.disabled=true;message('Searching asset sources…');try{const result=await request('/search',{query,type:$('#wsType').value});if(assetMode!=='search')return;$('#wsResults').replaceChildren(...(result.results||[]).map(a=>card(a,true)));const providers=result.providers||[];$('#wsSources').textContent=providers.map(p=>p.provider+': '+p.status+(p.count?' ('+p.count+')':'')).join(' · ');for(const p of providers)if(p.searchUrl&&p.status!=='ok')$('#wsResults').append(sourceLink(p.searchUrl,'Search '+p.provider));if(!result.results?.length)$('#wsResults').prepend(E('p','No matching assets returned. Try a broader search or a source link.','ws-note'));message((result.results?.length||0)+' results · review source licenses before importing');}finally{button.disabled=false;}});
 $('#wsUpload').onclick=()=>$('#wsFile').click();$('#wsFile').onchange=safe(async()=>{const f=$('#wsFile').files[0];if(!f)return;try{if(f.size>64*1024*1024)throw Error('Choose a GLB under 64 MB');message('Importing '+f.name+'…');const r=await fetch('/api/workspace/upload',{method:'POST',headers:{'X-File-Name':encodeURIComponent(f.name)},body:f});const result=await r.json();if(!r.ok||!result.ok)throw Error(result.error);await refreshAssets();await add('model',result.asset);}finally{$('#wsFile').value='';}});
 for(const [id,kind]of [['wsAddTree','tree'],['wsAddBox','box'],['wsAddSphere','sphere']])$('#'+id).onclick=safe(()=>add(kind));
 $('#wsUndo').onclick=safe(()=>command({op:'undo'}));$('#wsRedo').onclick=safe(()=>command({op:'redo'}));$('#wsFit').onclick=()=>frame();
 for(const [id,mode]of [['wsMove','translate'],['wsRotate','rotate'],['wsScale','scale']])$('#'+id).onclick=()=>{gizmo.setMode(mode);['wsMove','wsRotate','wsScale'].forEach(x=>$('#'+x).classList.toggle('active',x===id));};
 $('#wsName').onchange=safe(()=>command({op:'rename',name:$('#wsName').value}));
 for(const [id,key]of [['wsLighting','lighting'],['wsExposure','exposure'],['wsGroundColor','groundColor'],['wsGroundSize','groundSize'],['wsGrid','grid'],['wsGround','ground']])$('#'+id).onchange=safe(()=>{const input=$('#'+id),value=input.type==='checkbox'?input.checked:['exposure','groundSize'].includes(key)?Number(input.value):input.value;return command({op:'environment',changes:{[key]:value}});});
 async function load(id){if(partSaving)throw Error('Wait for the part edit to save');selectedPart=null;if(layerDraft||failedLayer||layerSaving)throw Error('Save or discard layer changes before switching scenes');setPainting(null);epoch++;selected=null;gizmo?.detach();for(const root of roots.values()){world.remove(root);releaseRoot(root);}roots.clear();loadErrors.clear();await refreshAssets(false);await accept((await request('/scenes/'+id)).document);await refreshScenes();frame();message('Scene loaded · edits save automatically');}
 $('#wsScenes').onchange=safe(()=>enqueue(()=>load($('#wsScenes').value)));$('#wsNew').onclick=safe(()=>enqueue(async()=>{const result=await request('/scenes',{name:'Untitled scene'});await load(result.document.id);}));
 $('#wsSaveJson').onclick=safe(()=>{ensureLayerSaved();download(JSON.stringify({format:'asset-forge-scene',...doc.scene},null,2),'scene.json','application/json');});$('#wsLoadJson').onclick=()=>$('#wsJsonFile').click();$('#wsJsonFile').onchange=safe(async()=>{try{const file=$('#wsJsonFile').files[0];if(!file)return;if(file.size>5e6)throw Error('Scene JSON is too large');const scene=JSON.parse(await file.text());await enqueue(async()=>{const result=await request('/scenes',{name:scene.name,scene});await load(result.document.id);});}finally{$('#wsJsonFile').value='';}});
 $('#wsExport').onclick=safe(async()=>{await work;ensureLayerSaved();if(pendingModels)throw Error('Wait for models to finish loading before export');if(loadErrors.size)throw Error('Resolve missing models before exporting');const exportScene=new THREE.Scene();for(const root of roots.values())exportScene.add(root.userData.kind==='scatter'?portableScatter(root):root.userData.kind==='model'?cloneSkeleton(root):root.clone(true));if(ground.visible)exportScene.add(ground.clone());exportScene.userData={assetForge:{schemaVersion:1,sceneId:doc.id,environment:doc.scene.environment,units:'meters'}};message('Preparing GLB export…');$('#wsExport').disabled=true;try{const bytes=await new GLTFExporter().parseAsync(exportScene,{binary:true,onlyVisible:true});download(bytes,doc.scene.name.replace(/[^a-z0-9_-]/gi,'_')+'.glb','model/gltf-binary');message('GLB exported · lighting recipe included as metadata');}finally{$('#wsExport').disabled=false;for(const root of exportScene.children)if(root.userData.scatterLayer)root.traverse(o=>{if(o.isMesh)for(const material of(Array.isArray(o.material)?o.material:[o.material]))material.dispose();});}});
 $('#wsExportMap').onclick=safe(async()=>{
  await work;ensureLayerSaved();if(pendingModels)throw Error('Wait for models to finish loading before map export');if(loadErrors.size)throw Error('Resolve missing models before map export');
  const button=$('#wsExportMap'),chunkSize=Number($('#wsChunkSize').value),target=$('#wsMapTarget').value,name=safeMapName(doc.scene.name),groups=new Map(),visible=doc.scene.objects.filter(o=>o.visible&&roots.has(o.id));
  for(const o of visible){const root=roots.get(o.id),p=root.getWorldPosition(new THREE.Vector3()),key=chunkKey(p.x,p.z,chunkSize);if(!groups.has(key))groups.set(key,[]);groups.get(key).push({o,root});}
  button.disabled=true;message('Packaging '+groups.size+' map chunks…');
  try{
   const exporter=new GLTFExporter(),files=[],chunks=[],provenance=[];
   for(const [key,items] of groups){
    const origin=chunkOrigin(key,chunkSize),chunk=new THREE.Scene();chunk.name='chunk_'+key;
    for(const {o,root} of items){
     const copy=o.kind==='model'?cloneSkeleton(root):root.clone(true);
     copy.position.x-=origin.x;copy.position.z-=origin.z;chunk.add(copy);
     provenance.push({objectId:o.id,name:o.name,kind:o.kind,assetId:o.assetId||null,chunk:key,source:root.userData.provenance||null,scatter:o.scatter||null});
    }
    if(ground.visible){const g=new THREE.Mesh(new THREE.PlaneGeometry(chunkSize,chunkSize),ground.material.clone());g.rotation.x=-Math.PI/2;g.position.set(chunkSize/2,ground.position.y,chunkSize/2);g.name='Ground';chunk.add(g);}
    chunk.userData={assetForge:{schemaVersion:1,sceneId:doc.id,chunk:key,origin:[origin.x,0,origin.z],chunkSize,units:'meters',target}};
    const bytes=await exporter.parseAsync(chunk,{binary:true,onlyVisible:true});
    const file='chunks/chunk_'+key+'.glb';files.push({name:file,data:new Uint8Array(bytes)});chunks.push({key,file,origin:[origin.x,0,origin.z],objectIds:items.map(x=>x.o.id)});
   }
   const importNotes={
    generic:'Import world.json, then place each chunks/*.glb at its recorded origin. glTF units are meters.',
    godot:'Godot 4: import each chunk GLB, create one Node3D per world.json chunk, and set its position to the recorded origin. EXT_mesh_gpu_instancing foliage should remain instanced where supported.',
    unity:'Unity: import chunk GLBs, create a root GameObject per chunk, and place it at the recorded origin from world.json. Preserve GPU instancing on foliage materials.',
    unreal:'Unreal: import chunk GLBs, create one actor/root per chunk at the recorded origin, and convert repeated foliage to ISM/HISM or foliage actors if your importer expands instances.'
   };
   const world={schema:'asset-forge-map-v1',name:doc.scene.name,sceneId:doc.id,revision:doc.revision,target,units:'meters',chunkSize,environment:doc.scene.environment,chunks,exportedAt:new Date().toISOString(),notes:['Chunk coordinates are local to each chunk origin.','Scatter layers remain GPU-instanced through EXT_mesh_gpu_instancing when supported by the target importer.']};
   const prov={schema:'asset-forge-map-provenance-v1',sceneId:doc.id,exportedAt:world.exportedAt,resources:provenance};
   files.push({name:'world.json',data:JSON.stringify(world,null,2)},{name:'provenance.json',data:JSON.stringify(prov,null,2)},{name:'scene.json',data:JSON.stringify({format:'asset-forge-scene',...doc.scene},null,2)},{name:'IMPORT_README.txt',data:'Asset Forge map package\n\n'+importNotes[target]+'\n\nworld.json is the runtime chunk manifest. provenance.json records source/license metadata. scene.json is the editable Asset Forge scene description.\n'});
   download(zipStore(files),name+'_Map.zip','application/zip');message('Map ZIP exported · '+chunks.length+' chunks · provenance included');
  }finally{button.disabled=false;}
 });
 $('#wsExportImage').onclick=safe(()=>{renderer.render(scene,camera);renderer.domElement.toBlob(blob=>{if(blob)download(blob,'workspace.png','image/png');});});
 function shutdown(){setPainting(null);for(const root of roots.values())if(root.userData.kind==='scatter'){world.remove(root);disposeScatter(root);}open=false;clearTimeout(poll);epoch++;panel.classList.add('hidden');resizeObserver?.disconnect();gizmo?.dispose();orbit?.dispose();renderer?.setAnimationLoop(null);if(scene)dispose(scene);for(const template of templates.values())template.then(dispose).catch(()=>{});templates.clear();roots.clear();loadErrors.clear();renderer?.dispose();renderer?.domElement.remove();renderer=null;scene=null;world=null;boxHelper=null;}
 $('#wsClose').onclick=safe(async()=>{await work;ensureLayerSaved();shutdown();});
 async function tick(){try{if(open&&doc&&!busy&&!layerDraft&&!failedLayer&&!gizmo?.dragging&&!panel.contains(document.activeElement?.closest('input,select'))){const latest=(await request('/scenes/'+doc.id)).document;if(latest.revision!==doc.revision){await refreshAssets(false);await accept(latest);message('Scene updated by another editor or agent');}}}catch(e){message('Sync interrupted: '+e.message,true);}finally{if(open)poll=setTimeout(tick,2000);}}
 entry.onclick=safe(async()=>{if(open)return;panel.classList.remove('hidden');open=true;try{init();await refreshAssets();const {scenes}=await request('/scenes'),last=new URLSearchParams(location.search).get('workspace')||localStorage.getItem('forge-workspace-scene'),chosen=scenes.find(s=>s.id===last)||scenes[0];if(chosen)await load(chosen.id);else{const result=await request('/scenes',{name:'My first scene'});await load(result.document.id);}poll=setTimeout(tick,2000);}catch(e){message(e.message,true);}});
 if(new URLSearchParams(location.search).has('workspace'))entry.click();
 window.addEventListener('keydown',safe(async e=>{if(!open||/INPUT|TEXTAREA|SELECT/.test(e.target.tagName))return;if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'){e.preventDefault();await command({op:e.shiftKey?'redo':'undo'});}if(e.key==='Escape'){setPainting(null);select(null);}if(e.key==='Delete'&&selected&&!e.repeat){e.preventDefault();if(partMode){if(currentPart())await savePart({removed:true});}else{ensureLayerSaved();await command({op:'delete',objectId:selected});}}}));
}
