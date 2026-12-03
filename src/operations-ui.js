import './operations.css';
export function installOperations({api,post,openJob}){
 const entry=document.createElement('button');entry.className='mode';entry.innerHTML='<b>LOCAL PRODUCTION</b><span>Batch builders, budgets, cloud kill switch and job controls</span>';
 document.querySelector('#home').insertBefore(entry,document.querySelector('.history'));
 const panel=document.createElement('dialog');panel.className='operations';
 panel.innerHTML=`<header><h1>Local production</h1><button data-close>Close</button></header>
 <p data-message role="status"></p><button data-cloud>Loading cloud policy…</button>
 <p class="hint">The cloud kill switch blocks new model launches from this worker. Local builders continue. Paused cloud work requires an explicit resume.</p>
 <div data-stats></div>
 <form><h2>Repeat an existing builder</h2><label>Preset <select name="kind"><option value="foliage">Foliage</option><option value="material">Material swatches</option><option value="building">Simple building</option></select></label>
 <label>Jobs <input name="count" type="number" min="1" max="24" value="3" required></label>
 <label>Starting seed <input name="seed" type="number" min="0" max="2147483624" value="1935" required></label>
 <button type="submit">Generate local batch</button><p class="hint">Uses the existing preset quality and export checks. Each foliage job contains six trees. Material and building presets currently repeat the same design across seeds. Appearance approval remains manual.</p></form>
 <div data-jobs></div><p class="hint">Counts cover this worker only. Token values require provider reports; missing values are unknown. Account usage, dollar costs and CPU/GPU utilization are unavailable.</p>`;
 document.body.append(panel);let timer=null,policy=null,loading=false,mutating=false;
 const find=s=>panel.querySelector(s),message=text=>find('[data-message]').textContent=text;
 async function action(route,body={}){if(mutating)return;mutating=true;try{await post('/api/forge'+route,body);await refresh();}catch(e){message(e.message);}finally{mutating=false;}}
 async function refresh(){
  if(loading||!panel.open)return;loading=true;
  try{
   const data=await api('/api/forge/operations');policy=data.policy;
   find('[data-cloud]').textContent=policy.cloudEnabled?'TURN ON CLOUD AI KILL SWITCH':'CLOUD AI KILL SWITCH: ON — allow cloud';
   const m=data.measured;
   find('[data-stats]').textContent='Measured: '+m.cloudCalls+' model launches · '+m.processes+' local subprocess launches (includes model CLI) · '+m.retries+' retries · '+Math.round(m.executionMs/1000)+' execution seconds. '+(m.tokenReports?m.inputTokens+' input / '+m.outputTokens+' output tokens in '+m.tokenReports+' reports.':'No token reports.')+' '+data.unmeteredHistoricalJobs+' older jobs unmetered.';
   const list=find('[data-jobs]');list.replaceChildren();
   for(const job of [...data.jobs].reverse().slice(0,40)){
    const row=document.createElement('section');row.className='operation-job';
    const title=document.createElement('strong');title.textContent=job.prompt;row.append(title);
    const detail=document.createElement('p');detail.textContent=job.state+' · '+(job.execution?.executor||'historical')+' · '+(job.usage?job.usage.cloudCalls+' model launches / '+job.usage.retries+' retries':'usage unknown')+(job.quality?' · QA '+(job.quality.passed?'passed':'failed'):'');row.append(detail);
    const button=(label,fn)=>{const b=document.createElement('button');b.textContent=label;b.onclick=fn;row.append(b);};
    button('Open preview',async()=>{try{const {job:full}=await api('/api/forge/jobs/'+job.id);panel.close();await openJob(full);}catch(e){message(e.message);}});
    if(['queued','planning','building','generating','validating','build_queued','plan_ready'].includes(job.state)){button('Pause',()=>action('/jobs/'+job.id+'/pause'));button('Cancel',()=>action('/jobs/'+job.id+'/cancel'));}
    if(['paused','error','cancelled'].includes(job.state))button('Resume explicitly',()=>action('/jobs/'+job.id+'/resume'));
    if(job.batchId)button('Cancel pending batch jobs',()=>action('/local-batches/'+job.batchId+'/cancel'));
    list.append(row);
   }
  }catch(e){message(e.message);}finally{loading=false;}
 }
 entry.onclick=()=>{panel.showModal();refresh();timer=setInterval(refresh,3000);};
 panel.addEventListener('close',()=>{clearInterval(timer);timer=null;});
 find('[data-close]').onclick=()=>panel.close();
 find('[data-cloud]').onclick=()=>{if(policy)action('/operations/policy',{cloudEnabled:!policy.cloudEnabled});};
 find('form').onsubmit=async event=>{
  event.preventDefault();if(mutating)return;mutating=true;const b=event.submitter;b.disabled=true;
  const values=new FormData(event.target);
  try{const result=await post('/api/forge/local-batches',{count:Number(values.get('count')),localOptions:{kind:values.get('kind'),seed:Number(values.get('seed'))}});message('Queued '+result.jobs.length+' local jobs. Batch '+result.batchId);await refresh();}
  catch(e){message(e.message+' Check the job list before submitting again.');}finally{b.disabled=false;mutating=false;}
 };
}
