export function exportStem(value){
 let name=String(value||'').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-zA-Z0-9]+/g,'_').replace(/^_+|_+$/g,'').slice(0,80).replace(/_+$/g,'');
 if(!name)name='Asset';
 if(/^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])$/i.test(name))name='Asset_'+name;
 return name;
}
export function taskLabel(job){
 if(job.mapOptions?.place)return job.mapOptions.place.trim().slice(0,55)+' Map';
 if(job.taskName)return job.taskName;
 if(job.plan?.task_name)return job.plan.task_name;
 const prompt=String(job.prompt||'');
 if(/\b(farm|barnstormers?)\b/i.test(prompt)&&/\b(airfield|farm)\b/i.test(prompt))return (/\b1930s?\b/.test(prompt)?'1930s ':'')+'Farm'+(/\bairfield\b/i.test(prompt)?' Airfield':'');
 const stop=new Set('a an the this that these those i me my our you your please can could would will want need make create build generate model export render add use using with and or of for from to into it its is be as in on just basically detailed realistic game prop asset pack plan brief reference guided'.split(' '));
 const text=String(job.prompt||'').replace(/<[^>]*>/g,'').replace(/https?:\/\/\S+/g,'').replace(/[^\p{L}\p{N}' -]/gu,' ');
 const words=text.split(/\s+/).filter(w=>w&&!stop.has(w.toLowerCase())).slice(0,7);
 return words.length?words.map(w=>w.charAt(0).toUpperCase()+w.slice(1)).join(' '):'Asset';
}
export function exportFiles(job){
 const stem=exportStem(taskLabel(job));
 return {stem,blend:stem+'.blend',glb:stem+'.glb'};
}
