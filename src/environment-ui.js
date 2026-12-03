import './environment.css';
import {LIGHTING} from '../scripts/environment-options.mjs';
const options=items=>Object.entries(items).map(([key,value])=>`<option value="${key}">${value.label||value}</option>`).join('');
export function environmentControls(prefix='env',defaults={}){
 const box=document.createElement('fieldset');box.className='environment-controls';box.innerHTML=`<legend>Lighting & scenery</legend>
 <label>Lighting<select data-env="lighting" id="${prefix}Lighting">${options(LIGHTING)}</select></label>
 <label>Scenery budget<select data-env="profile"><option value="mobile">Light · phone friendly</option><option value="balanced">Balanced · desktop</option><option value="high">High · larger export</option></select></label>
 <label>Scenery density (0–2)<input data-env="density" type="number" min="0" max="2" step="0.1" value="1"></label>
 <label>Repeatable seed<input data-env="seed" type="number" min="0" max="2147483647" step="1" value="1935"></label>
 <label>Maximum foliage slope (degrees)<input data-env="maxSlope" type="number" min="0" max="60" value="30"></label>
 <label>Exposure<input data-env="exposure" type="number" min="-3" max="3" step="0.25" value="0"></label>
 <p class="hint">Density is bounded by the selected budget. Existing approved materials and scenery are reused; procedural grass and rocks fill out the ground. Lighting is saved in Blender and a portable recipe.</p>`;
 for(const el of box.querySelectorAll('[data-env]'))if(defaults[el.dataset.env]!==undefined)el.value=defaults[el.dataset.env];
 return {element:box,read:()=>Object.fromEntries([...box.querySelectorAll('[data-env]')].map(el=>[el.dataset.env,el.tagName==='SELECT'?el.value:Number(el.value)]))};
}
export function installEnvironmentUI({post,openJob,getAutoBuild}){
 const home=document.querySelector('#home'),entry=document.createElement('button');entry.className='mode';entry.id='proceduralEnvironment';entry.innerHTML='<b>PROCEDURAL ENVIRONMENT</b><span>Seeded terrain · reusable scenery · lighting presets</span>';home.insertBefore(entry,home.querySelector('.history'));
 const panel=document.createElement('section');panel.className='city-panel hidden';panel.id='environmentPanel';panel.innerHTML=`<div class="city-card"><button id="environmentClose">← HOME</button><h1>Procedural environment</h1><p>Create a repeatable landscape from controls. Use Real-world map for surveyed geography.</p>
 <label>Job label<input id="environmentName" value="Meadow environment" maxlength="120"></label>
 <label>Landscape<select id="environmentBiome"><option value="meadow">Meadow with a small woodland</option><option value="woodland">Woodland</option><option value="rocky">Rocky hills</option></select></label>
 <label>Scene width (meters)<input id="environmentSize" type="number" min="50" max="1000" value="200"></label>
 <label>Terrain relief (meters)<input id="environmentRelief" type="number" min="0" max="100" value="12"></label>
 <label><input id="environmentTrail" type="checkbox" checked> Add a walking trail</label>
 <button id="environmentPrepare" class="bigAction">PREPARE ENVIRONMENT PLAN</button><p id="environmentMessage" role="status"></p></div>`;
 const controls=environmentControls();panel.querySelector('#environmentPrepare').before(controls.element);document.body.append(panel);
 entry.onclick=()=>panel.classList.remove('hidden');panel.querySelector('#environmentClose').onclick=()=>panel.classList.add('hidden');
 const $=id=>panel.querySelector('#'+id);
 $('environmentPrepare').onclick=async()=>{const button=$('environmentPrepare');button.disabled=true;$('environmentMessage').textContent='Preparing your environment…';try{
  const environmentOptions={...controls.read(),biome:$('environmentBiome').value,sizeMeters:Number($('environmentSize').value),relief:Number($('environmentRelief').value),trail:$('environmentTrail').checked};
  const {job}=await post('/api/forge/jobs',{mode:'environment',prompt:$('environmentName').value.trim()||environmentOptions.biome+' environment',environmentOptions,autoBuild:getAutoBuild()});panel.classList.add('hidden');await openJob(job);
 }catch(e){$('environmentMessage').textContent=e.message;}finally{button.disabled=false;}};
}
