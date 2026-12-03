// Structural addresses inside a model, never filesystem paths.
export function partEdits(value=[]){
 if(!Array.isArray(value)||value.length>512)throw Error('At most 512 part overrides are supported');
 const seen=new Set();
 return value.map(edit=>{
  if(!edit||typeof edit!=='object'||Array.isArray(edit)||Object.keys(edit).some(k=>!['path','removed','position','rotation','scale'].includes(k)))throw Error('Invalid part override');
  if(typeof edit.path!=='string'||edit.path.length>512||!/^0(?:\/(?:0|[1-9][0-9]{0,5})){0,63}$/.test(edit.path)||seen.has(edit.path))throw Error('Invalid or duplicate part address');
  seen.add(edit.path);const out={path:edit.path};
  if(edit.removed!==undefined){if(typeof edit.removed!=='boolean')throw Error('Expected removed boolean');out.removed=edit.removed;}
  for(const key of ['position','rotation','scale'])if(edit[key]!==undefined){
   const v=edit[key];if(!Array.isArray(v)||v.length!==3||v.some(n=>typeof n!=='number'||!Number.isFinite(n)||n<(key==='scale'?.001:-100000)||n>(key==='scale'?10000:100000)))throw Error('Invalid part '+key);
   out[key]=[...v];
  }
  return out;
 });
}
