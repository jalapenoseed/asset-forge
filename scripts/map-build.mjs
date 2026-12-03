import fs from 'node:fs/promises';
import path from 'node:path';
import {inflateSync} from 'node:zlib';
import {exportFiles,taskLabel} from './export-names.mjs';
import {prepareMaterialPack} from './materials.mjs';
import {environmentRecipe} from './environment-options.mjs';
const UA='AssetForge/0.3 (+https://github.com/jalapenoseed)';
export function validateMapOptions(o={}){
 const place=String(o.place||'').trim().slice(0,120),size=Number(o.sizeKm??2);
 if(!place&&!o.bbox)throw Error('Enter a place or geographic bounds.');
 if(!Number.isFinite(size)||size<.2||size>25)throw Error('Choose an area 0.2–25 km across.');
 const bbox=o.bbox?.map(Number);
 if(bbox&&(bbox.length!==4||!bbox.every(Number.isFinite)||bbox[0]>=bbox[2]||bbox[1]>=bbox[3]||bbox[0]<-180||bbox[2]>180||bbox[1]<-80||bbox[3]>80))throw Error('Invalid west, south, east, north bounds.');
 if(bbox&&((bbox[2]-bbox[0])*111.32*Math.cos((bbox[1]+bbox[3])*Math.PI/360)>25||(bbox[3]-bbox[1])*111.32>25))throw Error('Keep each side of the selected area under 25 km.');
 return {place,sizeKm:size,bbox:bbox||null,quality:['preview','detailed','high'].includes(o.quality)?o.quality:'detailed',vegetation:o.vegetation!==false,buildings:o.buildings!==false,roads:o.roads!==false,water:o.water!==false,yards:o.yards===true};
}
async function fetchData(url,options={}){
 const r=await fetch(url,{...options,headers:{'User-Agent':UA,...options.headers},signal:AbortSignal.timeout(100000)});
 if(!r.ok)throw Error(new URL(url).hostname+' returned HTTP '+r.status);
 return r;
}
export function decodeTerrainPNG(b){
 if(b.subarray(0,8).toString('hex')!=='89504e470d0a1a0a')throw Error('Elevation tile is not PNG.');
 let w,h,channels,parts=[];
 for(let p=8;p<b.length;){const n=b.readUInt32BE(p),type=b.toString('ascii',p+4,p+8),d=b.subarray(p+8,p+8+n);if(type==='IHDR'){w=d.readUInt32BE(0);h=d.readUInt32BE(4);channels=d[9]===2?3:d[9]===6?4:0;if(d[8]!==8||!channels||d[12])throw Error('Unsupported terrain PNG format.');}if(type==='IDAT')parts.push(d);p+=n+12;}
 if(w!==256||h!==256)throw Error('Unexpected terrain tile dimensions.');
 const data=inflateSync(Buffer.concat(parts)),stride=w*channels,pixels=Buffer.alloc(stride*h);let pos=0;
 const paeth=(a,b,c)=>{const p=a+b-c,pa=Math.abs(p-a),pb=Math.abs(p-b),pc=Math.abs(p-c);return pa<=pb&&pa<=pc?a:pb<=pc?b:c;};
 for(let y=0;y<h;y++){const f=data[pos++];if(f>4)throw Error('Invalid PNG row filter.');for(let x=0;x<stride;x++){const i=y*stride+x,a=x>=channels?pixels[i-channels]:0,up=y?pixels[i-stride]:0,c=y&&x>=channels?pixels[i-stride-channels]:0;pixels[i]=(data[pos++]+(f===1?a:f===2?up:f===3?Math.floor((a+up)/2):f===4?paeth(a,up,c):0))&255;}}
 return {pixels,channels};
}
const tileXY=(lon,lat,z)=>[(lon+180)/360*2**z,(1-Math.asinh(Math.tan(lat*Math.PI/180))/Math.PI)/2*2**z];
async function elevationGrid(bbox,pub,j,c){
 const [w,s,e,n]=bbox;let z=14,b;
 do{const a=tileXY(w,n,z),d=tileXY(e,s,z);b=[Math.floor(a[0]),Math.floor(a[1]),Math.floor(d[0]),Math.floor(d[1])];if((b[2]-b[0]+1)*(b[3]-b[1]+1)<=16)break;z--;}while(z>5);
 const cache=new Map(),sources=[];await fs.mkdir(path.join(pub,'source-tiles'),{recursive:true});
 for(let y=b[1];y<=b[3];y++)for(let x=b[0];x<=b[2];x++){
  await c.stage(j,'planning','Fetching elevation tile '+(sources.length+1)+' / '+((b[2]-b[0]+1)*(b[3]-b[1]+1))+'…');
  const url='https://s3.amazonaws.com/elevation-tiles-prod/terrarium/'+z+'/'+x+'/'+y+'.png',name='source-tiles/'+z+'-'+x+'-'+y+'.png';
  let bytes;try{bytes=await fs.readFile(path.join(pub,name));}catch(e){if(e.code!=='ENOENT')throw e;bytes=Buffer.from(await(await fetchData(url)).arrayBuffer());await fs.writeFile(path.join(pub,name),bytes);}
  cache.set(x+','+y,decodeTerrainPNG(bytes));sources.push({url,file:name});
 }
 const height=(lon,lat)=>{const t=tileXY(lon,lat,z),x=Math.floor(t[0]),y=Math.floor(t[1]),tile=cache.get(x+','+y);if(!tile)throw Error('Missing elevation tile.');const px=Math.min(255,Math.floor((t[0]-x)*256)),py=Math.min(255,Math.floor((t[1]-y)*256)),i=(py*256+px)*tile.channels;return tile.pixels[i]*256+tile.pixels[i+1]+tile.pixels[i+2]/256-32768;};
 const grid=[],size=129;for(let iy=0;iy<size;iy++)for(let ix=0;ix<size;ix++)grid.push(Math.round(height(w+(e-w)*ix/(size-1),s+(n-s)*iy/(size-1))*100)/100);
 return {size,grid,datum:Math.min(...grid),zoom:z,sources};
}
export function normalizeMap(raw,bbox,options){
 const [w,s,e,n]=bbox,lon=(w+e)/2,lat=(s+n)/2,scale=111320*Math.cos(lat*Math.PI/180);
 const pt=p=>[(p.lon-lon)*scale,(p.lat-lat)*111320],width=(e-w)*scale,depth=(n-s)*111320;
 const inside=p=>Math.abs(p[0])<=width/2&&Math.abs(p[1])<=depth/2;
 const roads=[],buildings=[],waters=[],landcover=[],trees=[],warnings=[];
 const polygon=(points)=>{let p=points.filter(v=>v&&Number.isFinite(v.lon)&&Number.isFinite(v.lat)).map(pt);if(p.length>1&&Math.hypot(p[0][0]-p.at(-1)[0],p[0][1]-p.at(-1)[1])<.01)p.pop();return p;};
 function clipRing(p){for(const [axis,limit,sign] of [[0,-width/2,-1],[0,width/2,1],[1,-depth/2,-1],[1,depth/2,1]]){const result=[];for(let i=0;i<p.length;i++){const a=p[i],b=p[(i+1)%p.length],ia=sign*a[axis]<=sign*limit,ib=sign*b[axis]<=sign*limit;if(ia)result.push(a);if(ia!==ib){const t=(limit-a[axis])/(b[axis]-a[axis]);result.push([a[0]+t*(b[0]-a[0]),a[1]+t*(b[1]-a[1])]);}}p=result;}return p;}
 const consumed=new Set();
 for(const el of raw.elements||[]){const tags=el.tags||{};
  if(options.water&&el.type==='relation'&&(tags.natural==='water'||tags.waterway==='riverbank'||tags.landuse==='reservoir')){
   const members=(el.members||[]).filter(m=>m.type==='way'&&(!m.role||m.role==='outer')&&m.geometry?.length);
   let chains=members.map(m=>m.geometry.filter(Boolean));for(const m of members)consumed.add(m.ref);
   while(chains.length){let chain=chains.shift(),changed=true;while(changed){changed=false;for(let i=0;i<chains.length;i++){const other=chains[i],eq=(a,b)=>a.lon===b.lon&&a.lat===b.lat;if(eq(chain.at(-1),other[0])){chain.push(...other.slice(1));chains.splice(i,1);changed=true;break;}if(eq(chain.at(-1),other.at(-1))){chain.push(...other.slice(0,-1).reverse());chains.splice(i,1);changed=true;break;}}}
    if(chain.length>3&&chain[0].lon===chain.at(-1).lon&&chain[0].lat===chain.at(-1).lat){const p=clipRing(polygon(chain));if(p.length>=3)waters.push({id:'relation/'+el.id,name:tags.name||'Water',p});}else warnings.push('Unclosed water relation '+el.id+' omitted.');
   }
   if((el.members||[]).some(m=>m.role==='inner'))warnings.push('Water relation '+el.id+' has islands; water holes are deferred in this first pass.');
  }
 }
 for(const el of raw.elements||[]){
  if(el.type==='node'&&el.tags?.natural==='tree'&&Number.isFinite(el.lon)&&Number.isFinite(el.lat)){const p=pt(el);if(inside(p))trees.push({id:'node/'+el.id,p,tags:el.tags});}
  if(el.type!=='way'||!el.geometry?.length)continue;const t=el.tags||{},p=polygon(el.geometry);
  if(p.length>=3&&(t.landuse||['wood','scrub','grassland','sand','bare_rock'].includes(t.natural)||['park','garden'].includes(t.leisure))){const ring=clipRing(p);if(ring.length>=3)landcover.push({id:'way/'+el.id,p:ring,kind:t.natural||t.landuse||t.leisure,tags:t});}
  if(options.roads&&t.highway&&p.length>=2){const paths=['footway','path','cycleway','steps','bridleway'].includes(t.highway),major=['motorway','trunk','primary'].includes(t.highway),tagWidth=parseFloat(t.width),width=tagWidth>=.5&&tagWidth<=40?tagWidth:paths?2:major?10:['secondary','tertiary'].includes(t.highway)?7:5;
   const points=el.geometry.filter(Boolean).map(pt),segments=[];for(let i=0;i<points.length-1;i++){let a=points[i],b=points[i+1],lo=0,hi=1;const dx=b[0]-a[0],dy=b[1]-a[1];for(const [v,q] of [[-dx,a[0]+(e-w)*scale/2],[dx,(e-w)*scale/2-a[0]],[-dy,a[1]+depth/2],[dy,depth/2-a[1]]]){if(v===0){if(q<0){lo=2;break;}}else{const u=q/v;if(v<0)lo=Math.max(lo,u);else hi=Math.min(hi,u);}}if(lo<=hi)segments.push([[a[0]+lo*dx,a[1]+lo*dy],[a[0]+hi*dx,a[1]+hi*dy]]);}
   if(segments.length)roads.push({id:'way/'+el.id,name:t.name||t.ref||t.highway,kind:t.highway,width,widthSource:tagWidth>=.5&&tagWidth<=40?'mapped':'inferred',surface:t.surface||'inferred',tags:t,bridge:t.bridge&&t.bridge!=='no'||false,tunnel:t.tunnel&&t.tunnel!=='no'||false,segments});
  }
  if(options.buildings&&t.building&&t.building!=='no'&&p.length>=3){const center=p.reduce((a,v)=>[a[0]+v[0]/p.length,a[1]+v[1]/p.length],[0,0]);if(!inside(center))continue;
   const mapped=parseFloat(t.height),levels=parseFloat(t['building:levels']),h=Number.isFinite(mapped)&&mapped>1&&mapped<150?mapped:Number.isFinite(levels)&&levels>0&&levels<40?levels*3:6;
   buildings.push({id:'way/'+el.id,name:t.name||t['addr:street']||'Building',p:clipRing(p),height:h,heightSource:Number.isFinite(mapped)?'mapped height':Number.isFinite(levels)?'mapped levels × inferred 3 m':'inferred 6 m',kind:t.building,tags:t,roofShape:t['roof:shape']||null});
  }
  if(options.water&&!consumed.has(el.id)&&(t.natural==='water'||t.landuse==='reservoir'||t.waterway==='riverbank')&&p.length>=3){const ring=clipRing(p);if(ring.length>=3)waters.push({id:'way/'+el.id,name:t.name||'Water',p:ring});}
  else if(options.water&&t.waterway&&p.length>=2&&!['riverbank','dam','weir'].includes(t.waterway))roads.push({id:'waterway/'+el.id,name:t.name||t.waterway,kind:'waterway',width:parseFloat(t.width)||(['river','canal'].includes(t.waterway)?8:3),segments:el.geometry.filter(Boolean).map(pt).slice(1).map((b,i)=>[pt(el.geometry.filter(Boolean)[i]),b]).filter(seg=>seg.every(inside))});
 }
 if(buildings.length>5000||roads.length>10000)throw Error('Too many mapped features; select a smaller area.');
 return {width,depth,origin:{lon,lat},coordinates:'Local meters: X east, Y north, Z up; WGS84 source retained',roads,buildings,waters,landcover,trees,warnings:[...new Set(warnings)]};
}
export async function prepareMap(j,c){
 try{
  await c.stage(j,'planning','Resolving the selected geographic area…');let o=j.mapOptions,bbox=o.bbox;
  if(!bbox){const data=await(await fetchData('https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&q='+encodeURIComponent(o.place))).json();if(!data.length)throw Error('Place not found. Try a more specific name or custom bounds.');const lon=Number(data[0].lon),lat=Number(data[0].lat),dy=o.sizeKm/111.32/2,dx=dy/Math.cos(lat*Math.PI/180);bbox=[lon-dx,lat-dy,lon+dx,lat+dy];validateMapOptions({...o,bbox});}
  o.bbox=bbox;const pub=path.join(c.PUBLIC,j.id);await fs.mkdir(pub,{recursive:true});
  const [w,s,e,n]=bbox,b=[s,w,n,e].join(','),queries=[];
  if(o.buildings)queries.push('way["building"]('+b+');');
  if(o.roads)queries.push('way["highway"]('+b+');');
  if(o.water)queries.push('way["waterway"]('+b+');','way["natural"="water"]('+b+');','way["landuse"="reservoir"]('+b+');','relation["natural"="water"]('+b+');');
  queries.push('way["landuse"]('+b+');','way["natural"~"wood|scrub|grassland|sand|bare_rock"]('+b+');','way["leisure"~"park|garden"]('+b+');','node["natural"="tree"]('+b+');');
  let raw={elements:[]};
  try{const cached=JSON.parse(await fs.readFile(path.join(pub,'map-source-osm.json'),'utf8'));if(JSON.stringify(cached.sourceBounds)===JSON.stringify(bbox))raw=cached;}catch(e){if(e.code!=='ENOENT')throw e;}
  if(raw.detailVersion!==2)raw={elements:[]};
  if(queries.length&&!raw.sourceEndpoint&&Math.max((e-w)*111.32*Math.cos((s+n)*Math.PI/360),(n-s)*111.32)<=2){
   await c.stage(j,'planning','Downloading the small source area from OpenStreetMap…');
   try{const endpoint='https://api.openstreetmap.org/api/0.6/map.json?bbox='+bbox.join(',');raw=await(await fetchData(endpoint)).json();
    const nodes=new Map(raw.elements.filter(e=>e.type==='node').map(e=>[e.id,{lon:e.lon,lat:e.lat}]));
    const ways=new Map();for(const el of raw.elements){if(el.type==='way'){el.geometry=(el.nodes||[]).map(id=>nodes.get(id)).filter(Boolean);ways.set(el.id,el);}}
    for(const el of raw.elements)if(el.type==='relation')for(const m of el.members||[])if(m.type==='way')m.geometry=ways.get(m.ref)?.geometry;
    raw.sourceEndpoint=endpoint;
   }catch(e){raw={elements:[],smallAreaWarning:e.message};}
  }
  if(queries.length&&!raw.sourceEndpoint){await c.stage(j,'planning','Downloading current mapped buildings, roads and water…');let last;
   for(const endpoint of ['https://maps.mail.ru/osm/tools/overpass/api/interpreter','https://overpass.private.coffee/api/interpreter']){try{raw=await(await fetchData(endpoint+'?data='+encodeURIComponent('[out:json][timeout:75];('+queries.join('')+');out geom;'))).json();if(raw.remark)throw Error(raw.remark);if(!Array.isArray(raw.elements))throw Error('Map source returned no element list.');raw.sourceEndpoint=endpoint;last=null;break;}catch(e){last=e;}}if(last)throw last;
  }
  raw.detailVersion=2;raw.sourceBounds=bbox;raw.retrieved=new Date().toISOString();
  await fs.writeFile(path.join(pub,'map-source-osm.json'),JSON.stringify(raw));
  const map=normalizeMap(raw,bbox,o);map.elevation=await elevationGrid(bbox,pub,j,c);map.bbox=bbox;map.created=new Date().toISOString();map.place=o.place||'Selected area';map.options=o;
  map.sources={osm:{endpoint:raw.sourceEndpoint,timestamp:raw.osm3s?.timestamp_osm_base,attribution:'© OpenStreetMap contributors, ODbL',license:'https://www.openstreetmap.org/copyright'},terrain:{attribution:'Mapzen / Tilezen Terrain Tiles; source attribution varies by region',license:'https://github.com/tilezen/joerd/blob/master/docs/attribution.md',tiles:map.elevation.sources}};
  await fs.writeFile(path.join(pub,'map-data.json'),JSON.stringify(map));
  const materialPack=o.quality==='preview'?null:await prepareMaterialPack(j,c,map);
  j.mapImport={buildings:map.buildings.length,roads:map.roads.filter(r=>r.kind!=='waterway').length,water:map.waters.length,width:Math.round(map.width),depth:Math.round(map.depth),bounds:bbox};
  j.plan={title:taskLabel(j),summary:'Build a standalone geographic map from downloaded elevation and mapped outlines for '+map.place+'.',style:o.quality==='preview'?'Source-driven blockout preview.':'Detailed geographic environment: sourced PBR textures, mapped land cover and trees, inferred facade and roof detail.',assumptions:['Building heights without source tags use 6 m. Untagged roofs, windows and doors are inferred; they are not surveyed reproductions.','Untagged road widths are inferred; yards are optional inferred envelopes, not parcel boundaries.'],questions:[],references:[{title:'OpenStreetMap data',url:'https://www.openstreetmap.org/copyright',purpose:'Downloaded road, building and water geometry; attribution retained.',verified:false},{title:'Terrain Tiles source',url:'https://registry.opendata.aws/terrain-tiles/',purpose:'Downloaded RGB-encoded elevation tiles; source links retained.',verified:false}],palette:[{name:'Terrain',hex:'#78815A',material:'preview grass'},{name:'Road',hex:'#494D4E',material:'asphalt'},{name:'Building',hex:'#B6A68B',material:'neutral shell'},{name:'Water',hex:'#3D777C',material:'water'}],components:[j.mapImport.width+' × '+j.mapImport.depth+' m terrain',j.mapImport.buildings+' sourced building outlines',j.mapImport.roads+' mapped road ways',j.mapImport.water+' water polygons'],build_steps:['Download and preserve the selected source area.','Build the elevation mesh in local meter coordinates.','Place footprint shells and terrain-following road strips.','Add mapped water and optional inferred yard envelopes.','Save Blender source, standalone GLB, source data and attribution manifest.'],deliverables:['Standalone .blend and .glb map','Source OSM JSON, terrain PNG tiles, normalized geography and manifest'],limitations:['Source coverage and age vary by location.','Building appearance, road widths and water levels can be inferred.','Detailed materials and inferred geometry do not constitute photogrammetry or guarantee a particular game-generation quality. No interiors or runtime navigation. Vegetation density is budgeted; unmapped vegetation may be absent.','Bridge/tunnel ways are retained in data but omitted from preview road geometry pending structural modeling.',...map.warnings],ready_for_build:true};
  if(materialPack){j.plan.references.push({title:'Powered by Poly Haven',url:'https://polyhaven.com/license',purpose:'Downloaded CC0 base-color, normal and roughness texture maps; per-asset URLs and authors in material pack.',verified:true});j.plan.components.push(materialPack.materials.length+' reusable PBR materials ('+j.materialPack.resolution+')',map.landcover.length+' mapped land-cover polygons');j.plan.build_steps.splice(2,2,'Apply UV-mapped PBR materials and mapped land-cover surfaces.','Add inferred roof shapes, window frames, doors and road details.','Populate mapped vegetation within a recorded scene budget.');j.plan.limitations.push(...materialPack.warnings);}
  await c.pack(j);if(materialPack)j.artifacts.materials='/generated/jobs/'+j.id+'/material-pack.json';j.artifacts.mapData='/generated/jobs/'+j.id+'/map-data.json';j.artifacts.source='/generated/jobs/'+j.id+'/map-source-osm.json';
  await c.stage(j,'plan_ready','Geographic data ready. Review the area and source counts, then BUILD IN BLENDER.');
 }catch(e){await c.stage(j,'error',e.message);}
}
export async function buildMap(j,c){
 const names=exportFiles(j),pub=path.join(c.PUBLIC,j.id),recipe=path.join(c.dir(j.id),'map-recipe.json');
 const materialPack=path.join(pub,'material-pack.json');
 await fs.writeFile(recipe,JSON.stringify({source:path.join(pub,'map-data.json'),blend:path.join(pub,names.blend),glb:path.join(pub,names.glb),materials:materialPack,quality:j.mapOptions.quality||'detailed',environment:environmentRecipe(j.environmentOptions)}));
 await c.stage(j,'building','Building source terrain, footprints, roads and water…');
 await c.processRun(j,c.BLENDER,['--background','--factory-startup','--python-exit-code','1','--python',path.join(c.ROOT,'scripts/map-builder.py'),'--',recipe],'','blender-map',10*60*1000);
 const buf=await fs.readFile(path.join(pub,names.glb));if(buf.subarray(0,4).toString()!=='glTF')throw Error('Invalid map export.');
 j.artifacts.environment='/generated/jobs/'+j.id+'/environment-recipe.json';
 const manifest={environment:'environment-recipe.json',schema:'asset-forge-geographic-map-v1',task:j.prompt,place:j.mapOptions.place,bounds:j.mapOptions.bbox,coordinates:'Blender meters X east Y north Z up; glTF Y up',datum:(JSON.parse(await fs.readFile(path.join(pub,'map-data.json')))).elevation.datum,counts:j.mapImport,quality:j.mapOptions.quality||'detailed',materials:j.materialPack,materialPack:'material-pack.json',buildReport:'map-build-report.json',sources:(JSON.parse(await fs.readFile(path.join(pub,'map-data.json')))).sources,exports:names,sourceData:'map-data.json',rawSource:'map-source-osm.json',limitations:j.plan.limitations};
 await fs.writeFile(path.join(pub,'map-manifest.json'),JSON.stringify(manifest,null,2));
 await c.publishExports(j,path.join(pub,names.blend),path.join(pub,names.glb));j.artifacts.manifest='/generated/jobs/'+j.id+'/map-manifest.json';j.buildNotes=['Geographic map with source data and attribution. '+(j.mapOptions.quality==='preview'?'Blockout preview.':'Detailed PBR materials, inferred roof and facade detail, and mapped vegetation. See build report for actual counts and budgets.')];j.artifacts.buildReport='/generated/jobs/'+j.id+'/map-build-report.json';await c.stage(j,'complete','Geographic map exported. Download the Blender scene, GLB and source manifest.');
}
