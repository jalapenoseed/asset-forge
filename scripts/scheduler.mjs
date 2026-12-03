export function createScheduler(limits={plan:1,build:1}){
 const lanes=Object.fromEntries(Object.entries(limits).map(([name,limit])=>{if(!Number.isInteger(limit)||limit<1)throw Error('Invalid concurrency');return [name,{limit,queue:[],active:new Set()}];}));
 const keys=new Set();
 function drain(name){const lane=lanes[name];while(lane.active.size<lane.limit&&lane.queue.length){const task=lane.queue.shift();lane.active.add(task.key);Promise.resolve().then(task.run).catch(e=>console.error('Queued task failed:',e.message)).finally(()=>{lane.active.delete(task.key);keys.delete(task.key);drain(name);});}}
 return {
  enqueue(name,key,run){const lane=lanes[name];if(!lane)throw Error('Unknown queue '+name);if(keys.has(key))return false;keys.add(key);lane.queue.push({key,run});drain(name);return true;},
  has(key){return keys.has(key);},
  cancel(name,key){const lane=lanes[name],i=lane.queue.findIndex(t=>t.key===key);if(i<0)return false;lane.queue.splice(i,1);keys.delete(key);return true;},
  stats(){return Object.fromEntries(Object.entries(lanes).map(([name,l])=>[name,{limit:l.limit,active:[...l.active],queued:l.queue.map(t=>t.key)}]));}
 };
}
