import {LOCAL_PRESETS,validateLocalOptions} from '../scripts/local-options.mjs';
import './local-builders.css';
export function installLocalBuilders({api,post,openJob}){
 const home=document.querySelector('#home'),entry=document.createElement('button');
 entry.className='mode';entry.id='localBuilders';
 entry.innerHTML='<b>LOCAL BUILDERS <small>NO AI</small></b><span>Material samples · foliage packs · simple buildings</span>';
 home.insertBefore(entry,home.querySelector('.history'));
 const dialog=document.createElement('dialog');dialog.id='localBuildersPanel';
 dialog.innerHTML=`<div class="local-card">
 <button type="button" id="localClose">← HOME</button>
 <p class="local-eyebrow">RUNS ON THIS PC · NO AI OR DOWNLOADS</p>
 <h1>Local builders</h1><p>Choose a preset, adjust its settings, and build in Blender.</p>
 <form id="localForm">
 <label>Builder<select id="localKind">${Object.entries(LOCAL_PRESETS).map(([k,p])=>'<option value="'+k+'">'+p.label+'</option>').join('')}</select></label>
 <p id="localDescription" class="hint"></p>
 <label>Job name<input id="localName" maxlength="120" required></label>
 <div class="local-grid">
 <label><span id="localSizeLabel">Size (meters)</span><input id="localSize" type="number" step="0.05" required></label>
 <label>Primary color<input id="localColor" type="color"></label>
 <label id="localCountLabel">Number of trees<input id="localCount" type="number" min="1" max="24" step="1" required></label>
 <label id="localSeedLabel">Repeatable seed<input id="localSeed" type="number" min="0" max="2147483647" step="1" value="1935" required></label>
 </div>
 <label class="local-check"><input id="localAuto" type="checkbox" checked> Build immediately after preparing the plan</label>
 <p class="hint">Exports: GLB + Blender source + repeatable recipe. Technical checks run automatically. You approve the appearance yourself.</p>
 <button id="localSubmit" type="submit" class="bigAction">BUILD LOCALLY</button>
 </form>
 <p id="localMessage" role="status" aria-live="polite" aria-atomic="true"></p>
 <button id="localReconnect" type="button" hidden>CHECK CONNECTION AGAIN</button>
 </div>`;
 document.body.append(dialog);
 const $=id=>dialog.querySelector('#'+id),form=$('localForm'),button=$('localSubmit'),message=$('localMessage');
 let busy=false,accepted=null,checking=false,available=false;
 function label(){button.textContent=accepted?'OPEN CREATED JOB':$('localAuto').checked?'BUILD LOCALLY':'PREPARE LOCAL PLAN';}
 function preset(){
  const kind=$('localKind').value,p=LOCAL_PRESETS[kind],bounds=kind==='material'?[.25,4]:kind==='foliage'?[.5,12]:[2,20];
  $('localName').value=p.label;$('localDescription').textContent=p.description;
  $('localSize').value=p.defaults.size;$('localSize').min=bounds[0];$('localSize').max=bounds[1];
  $('localSizeLabel').textContent=kind==='building'?'Building width (meters)':kind==='foliage'?'Tree height limit (meters)':'Swatch diameter (meters)';
  $('localColor').value=p.defaults.color;$('localCount').value=p.defaults.count;$('localSeed').value=1935;
  $('localCountLabel').hidden=kind!=='foliage';$('localSeedLabel').hidden=kind!=='foliage';
  accepted=null;label();
 }
 async function check(){
  if(checking||busy)return;checking=true;available=false;button.disabled=true;
  $('localReconnect').hidden=true;message.dataset.tone='working';message.textContent='Checking the local worker…';
  try{const health=await api('/api/forge/health',{signal:AbortSignal.timeout(8000)});
   if(!health.capabilities?.localBuilders)throw Error('The worker needs a restart to load Local Builders. Finish active jobs, restart the Asset Forge worker, then check again.');
   available=true;message.dataset.tone='ready';message.textContent='Ready. Choose your settings, then build locally.';
  }catch(e){message.dataset.tone='error';message.textContent=e.name==='TimeoutError'?'The worker did not respond. Check that Asset Forge is running, then check again.':e.message;$('localReconnect').hidden=false;}
  finally{checking=false;button.disabled=!available;}
 }
 entry.onclick=()=>{if(!busy){accepted=null;label();}dialog.showModal();check();};
 document.addEventListener('asset-forge-local-settings',event=>{
  if(busy)return;const j=event.detail;$('localKind').value=j.localOptions.kind;preset();
  for(const key of ['size','color','count','seed'])$('local'+key[0].toUpperCase()+key.slice(1)).value=j.localOptions[key];
  $('localName').value=j.prompt;dialog.showModal();check();
 });
 $('localClose').onclick=()=>dialog.close();$('localReconnect').onclick=check;
 $('localKind').onchange=preset;$('localAuto').onchange=label;preset();
 form.onsubmit=async event=>{
  event.preventDefault();if(busy||!available)return;
  if(accepted){
   busy=true;button.disabled=true;button.textContent='OPENING JOB…';
   try{await openJob(accepted);dialog.close();}catch(e){message.dataset.tone='error';message.textContent='The job is saved. Could not open its view: '+e.message+'. Try Recent Jobs.';}
   finally{busy=false;button.disabled=false;label();}return;
  }
  let localOptions;try{localOptions=validateLocalOptions({kind:$('localKind').value,color:$('localColor').value,size:Number($('localSize').value),count:Number($('localCount').value),seed:Number($('localSeed').value)});}
  catch(e){message.dataset.tone='error';message.textContent=e.message;return;}
  busy=true;form.setAttribute('aria-busy','true');for(const el of form.elements)el.disabled=true;
  button.textContent='SUBMITTING…';message.dataset.tone='working';message.textContent='Sending your settings to the local queue…';
  const slow=setTimeout(()=>{message.textContent='Still waiting for confirmation. Your request may already be queued. Keep this open; avoid submitting it again.';},6000);
  try{
   const {job}=await post('/api/forge/jobs',{mode:'local',prompt:$('localName').value.trim(),localOptions,autoBuild:$('localAuto').checked},{signal:AbortSignal.timeout(30000)});
   accepted=job;message.dataset.tone='ready';message.textContent='Job created. Opening progress…';
   dialog.close();await openJob(job);
  }catch(e){
   if(!dialog.open)dialog.showModal();message.dataset.tone='error';
   message.textContent=accepted?'Your job was created, but its view could not open. Use OPEN CREATED JOB or Recent Jobs.':
    e.message+' If the connection was interrupted, check Recent Jobs before submitting again.';
  }finally{
   clearTimeout(slow);busy=false;form.setAttribute('aria-busy','false');for(const el of form.elements)el.disabled=false;label();
  }
 };
}
