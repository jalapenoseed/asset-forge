// Shared by UI and worker. Only structured parameters reach the trusted builder.
export const LOCAL_PRESETS=Object.freeze({
 material:{label:'Material samples',description:'Three PBR swatches: matte, satin and metallic. Portable solid colors; no texture baking.',defaults:{color:'#8b7355',size:1,count:3}},
 foliage:{label:'Foliage pack',description:'Seeded low-poly conifers, spaced as reusable individual trees.',defaults:{color:'#48764a',size:4,count:6}},
 building:{label:'Simple building',description:'A gabled shed with a door, windows and trim. Exterior only.',defaults:{color:'#a17c54',size:6,count:1}}
});
export function validateLocalOptions(input={}){
 if(!input||typeof input!=='object'||Array.isArray(input))throw Error('Local builder options must be an object.');
 if(!Object.hasOwn(LOCAL_PRESETS,input.kind))throw Error('Choose material, foliage or building.');
 if(Object.keys(input).some(k=>!['kind','color','size','count','seed'].includes(k)))throw Error('Unknown local builder option.');
 const preset=LOCAL_PRESETS[input.kind],o={kind:input.kind,...preset.defaults,seed:1935,...input};
 if(typeof o.color!=='string'||!/^#[0-9a-f]{6}$/i.test(o.color))throw Error('Choose a six-digit hex color.');
 const bounds=o.kind==='material'?[.25,4]:o.kind==='foliage'?[.5,12]:[2,20];
 if(typeof o.size!=='number'||!Number.isFinite(o.size)||o.size<bounds[0]||o.size>bounds[1])throw Error('Size must be '+bounds.join('–')+' meters.');
 if(!Number.isInteger(o.count)||o.count<1||o.count>24||(o.kind!=='foliage'&&o.count!==preset.defaults.count))throw Error('Foliage allows 1–24 trees; other presets use their fixed sample count.');
 if(!Number.isInteger(o.seed)||o.seed<0||o.seed>2147483647)throw Error('Seed must be an integer from 0 to 2147483647.');
 return o;
}
