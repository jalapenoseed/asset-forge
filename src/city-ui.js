import './city.css';
export function installCityUI({api,post,openJob}){
 const home=document.querySelector('#home'),entry=document.createElement('button');entry.className='mode';entry.innerHTML='<b>BUILDINGS / CITY IMPORT</b><span>Pagosa footprints → housing library → map placement</span>';home.insertBefore(entry,home.querySelector('.history'));
 const panel=document.createElement('section');panel.className='city-panel hidden';
 panel.innerHTML=`<div class="city-card"><button id="cityClose">← HOME</button><h1>Pagosa housing workshop</h1><p>Select a map area, import its real building outlines, then build a reusable housing pack.</p>
 <label>Area <select id="cityArea"><option value="downtown">Downtown & nearby homes</option><option value="west">Western neighborhoods</option><option value="custom">Custom bounds</option></select></label>
 <div class="city-bounds"><label>West<input id="cityWest" type="number" step="0.001" value="-107.030"></label><label>South<input id="citySouth" type="number" step="0.001" value="37.250"></label><label>East<input id="cityEast" type="number" step="0.001" value="-106.998"></label><label>North<input id="cityNorth" type="number" step="0.001" value="37.286"></label></div>
 <div class="city-map" id="cityAreaPreview"></div><p class="hint">North ↑ · Coordinates use WGS84. Imported outlines appear in the plan.</p>
 <div class="city-options"><label>Variants per family<select id="cityVariants"><option value="1">1 · 14 models</option><option value="2">2 · 28 models</option><option value="3" selected>3 · 42 models</option><option value="4">4 · 56 models</option></select></label><label>Export detail levels<select id="cityQuality" disabled><option value="Game">Hero + Game + Background</option></select></label></div>
 <label>Optional parcel boundaries (.geojson)<input id="cityParcels" type="file" accept=".geojson,.json"></label>
 <p class="hint">Parcel geometry is used only to associate buildings with a parcel ID. All three model detail levels are exported. Source footprints are dated March 2023; façades and roof styles are inferred.</p>
 <label>Batch specification<textarea id="cityBrief" rows="4" readonly>Build the Pagosa housing library for Skydancer: log cabins, ranch homes, clapboard houses, chalets, manufactured homes, split-level homes, modern timber houses, Southwestern houses, porch cabins, garages, barns, sheds, duplexes and condos. Preserve real footprint locations. Flag landmarks for individual reference work.</textarea></label><p class="hint">For a custom house or façade, use Edit Existing with one of the exported models.</p>
 <button id="cityImport" class="bigAction">IMPORT AREA & PREPARE HOUSING BATCH</button><p id="cityMessage" role="status"></p></div>`;
 document.body.append(panel);const $=id=>panel.querySelector('#'+id);
 function preview(){const v=['West','South','East','North'].map(k=>Number($('city'+k).value));$('cityAreaPreview').textContent=`Selected area: ${((v[2]-v[0])*88.485).toFixed(2)} × ${((v[3]-v[1])*111.32).toFixed(2)} km`;}
 entry.onclick=()=>{panel.classList.remove('hidden');preview();};$('cityClose').onclick=()=>panel.classList.add('hidden');
 $('cityArea').onchange=()=>{const b=$('cityArea').value==='west'?[-107.13,37.25,-107.03,37.31]:[-107.03,37.25,-106.998,37.286];if($('cityArea').value!=='custom')['West','South','East','North'].forEach((k,i)=>$('city'+k).value=b[i]);preview();};
 for(const k of ['West','South','East','North'])$('city'+k).oninput=()=>{$('cityArea').value='custom';preview();};
 $('cityImport').onclick=async()=>{
  $('cityImport').disabled=true;$('cityMessage').textContent='Submitting the mapped housing request…';
  try{
   let parcels=null;const f=$('cityParcels').files[0];if(f){if(f.size>4000000)throw Error('Keep the parcel file under 4 MB.');parcels=JSON.parse(await f.text());}
   const j=await post('/api/forge/jobs',{mode:'buildings',prompt:$('cityBrief').value,cityOptions:{bbox:['West','South','East','North'].map(k=>Number($('city'+k).value)),variants:Number($('cityVariants').value),quality:$('cityQuality').value,parcels}});
   panel.classList.add('hidden');await openJob(j.job);
  }catch(e){$('cityMessage').textContent=e.message;}finally{$('cityImport').disabled=false;}
 };
 const params=new URLSearchParams(location.search);if(params.get('job'))api('/api/forge/jobs/'+encodeURIComponent(params.get('job'))).then(j=>openJob(j.job)).catch(()=>{});
}
export function renderCityPlan(job,root,downloads){
 if(job.mode!=='buildings')return;
 const info=document.createElement('p');info.textContent=job.cityImport?`${job.cityImport.count} footprints · ${job.cityImport.replacements} eligible for housing models · ${job.cityImport.landmarks} landmark candidates retained as source shapes`:'Import in progress';root.append(info);
 const map=document.createElement('div');map.className='city-footprints';root.append(map);
 if(job.artifacts?.placements)fetch(job.artifacts.placements).then(r=>r.json()).then(data=>{
  if(!map.isConnected)return;const pts=data.buildings.flatMap(b=>b.p);const xs=pts.map(p=>p[0]),zs=pts.map(p=>p[1]);let minX=Infinity,minZ=Infinity,maxX=-Infinity,maxZ=-Infinity;for(let i=0;i<xs.length;i++){minX=Math.min(minX,xs[i]);maxX=Math.max(maxX,xs[i]);minZ=Math.min(minZ,zs[i]);maxZ=Math.max(maxZ,zs[i]);}
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');svg.setAttribute('viewBox',`${minX} ${minZ} ${maxX-minX} ${maxZ-minZ}`);svg.setAttribute('aria-label','Imported building footprint map, north up');
  for(const b of data.buildings){const p=document.createElementNS(svg.namespaceURI,'polygon');p.setAttribute('points',b.p.map(p=>p.join(',')).join(' '));p.setAttribute('fill',b.landmark?'#e0a866':b.replaceable?'#80ba99':'#8197ad');const t=document.createElementNS(svg.namespaceURI,'title');t.textContent=`${b.id} · ${b.o} · ${b.asset} · ${b.roof} roof (inferred)`;p.append(t);svg.append(p);}map.append(svg);
  const legend=document.createElement('p');legend.textContent='North ↑ · Green: housing model · Amber: landmark candidate · Blue: source footprint';map.append(legend);
 }).catch(e=>{map.textContent='Footprint preview unavailable: '+e.message;});
 for(const [key,label] of [['manifest','ASSET MANIFEST'],['placements','MAP PLACEMENTS']])if(job.artifacts?.[key]){const a=document.createElement('a');a.href=job.artifacts[key];a.textContent=label;a.target='_blank';downloads.append(a);}
 if(job.state==='complete'){
  const a=document.createElement('a');a.href=`/generated/jobs/${job.id}/Pagosa_Housing_Contact_Sheet.png`;a.textContent='CONTACT SHEET';a.target='_blank';downloads.append(a);
  const install=document.createElement('button'),message=document.createElement('p');install.id='cityInstall';message.id='cityInstallStatus';message.setAttribute('role','status');downloads.append(install);root.append(message);
  const play=document.createElement('a');play.textContent='OPEN SKYDANCER';const gameUrl=new URL(location.href);gameUrl.port='8089';gameUrl.pathname='/';gameUrl.search='';gameUrl.hash='';play.href=gameUrl.href;play.target='_blank';play.rel='noopener';downloads.append(play);
  function display(state){const running=['queued','installing'].includes(state?.state);install.disabled=running;install.textContent=running?'INSTALLING…':state?.state==='complete'?'REINSTALL IN SKYDANCER':'INSTALL IN SKYDANCER';message.textContent=state?.state==='complete'?`Installed: ${state.models} housing models · ${state.totalFootprints} mapped buildings. Refresh Skydancer to load this batch.`:state?.state==='error'?'Install failed: '+state.error:running?'Validating the models, backing up the map and rebuilding Skydancer…':'Ready to install this batch in your Skydancer map.';}
  async function pollInstall(){try{const r=await fetch('/api/forge/jobs/'+job.id);const data=await r.json();if(!r.ok||!data.ok)throw Error(data.error||'Could not read install status.');job.install=data.job.install;display(job.install);if(['queued','installing'].includes(job.install?.state)&&message.isConnected)setTimeout(pollInstall,1200);}catch(e){install.disabled=false;message.textContent=e.message+' Reopen this job to check whether installation finished.';}}
  install.onclick=async()=>{install.disabled=true;message.textContent='Starting installation…';try{const r=await fetch('/api/forge/jobs/'+job.id+'/install',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});const data=await r.json();if(!r.ok||!data.ok)throw Error(data.error||'Installation request failed.');display(data.job.install);await pollInstall();}catch(e){install.disabled=false;message.textContent=e.message;}};
  display(job.install);if(['queued','installing'].includes(job.install?.state))pollInstall();
 }
}
