const te=new TextEncoder();
const u16=(v)=>new Uint8Array([v&255,(v>>>8)&255]);
const u32=(v)=>new Uint8Array([v&255,(v>>>8)&255,(v>>>16)&255,(v>>>24)&255]);
let table;
function crcTable(){if(table)return table;table=new Uint32Array(256);for(let n=0;n<256;n++){let c=n;for(let k=0;k<8;k++)c=(c&1)?0xedb88320^(c>>>1):c>>>1;table[n]=c>>>0;}return table;}
export function crc32(bytes){let c=0xffffffff,t=crcTable();for(const b of bytes)c=t[(c^b)&255]^(c>>>8);return (c^0xffffffff)>>>0;}
const concat=parts=>{const n=parts.reduce((a,b)=>a+b.length,0),out=new Uint8Array(n);let o=0;for(const p of parts){out.set(p,o);o+=p.length;}return out;};
export function zipStore(files){
 const locals=[],central=[];let offset=0;
 for(const f of files){
  const name=te.encode(f.name.replace(/\\/g,'/')),data=f.data instanceof Uint8Array?f.data:te.encode(String(f.data)),crc=crc32(data);
  const local=concat([u32(0x04034b50),u16(20),u16(0),u16(0),u16(0),u16(0),u32(crc),u32(data.length),u32(data.length),u16(name.length),u16(0),name,data]);
  locals.push(local);
  central.push(concat([u32(0x02014b50),u16(20),u16(20),u16(0),u16(0),u16(0),u16(0),u32(crc),u32(data.length),u32(data.length),u16(name.length),u16(0),u16(0),u16(0),u16(0),u32(0),u32(offset),name]));
  offset+=local.length;
 }
 const cd=concat(central),end=concat([u32(0x06054b50),u16(0),u16(0),u16(files.length),u16(files.length),u32(cd.length),u32(offset),u16(0)]);
 return concat([...locals,cd,end]);
}
export function safeMapName(name){return String(name||'Asset_Forge_Map').trim().replace(/[^a-z0-9_-]+/gi,'_').replace(/^_+|_+$/g,'').slice(0,80)||'Asset_Forge_Map';}
export function chunkKey(x,z,size){return Math.floor(x/size)+'_'+Math.floor(z/size);}
export function chunkOrigin(key,size){const [x,z]=key.split('_').map(Number);return {x:x*size,z:z*size};}
