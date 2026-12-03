import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
export function gameRoot(){
 const target=process.env.ASSET_FORGE_SKYDANCER_WEB;
 if(!target)throw Error('Set ASSET_FORGE_SKYDANCER_WEB to the target game checkout.');
 return path.resolve(target);
}
const hash=b=>createHash('sha256').update(b).digest('hex');
export function validateSurfaceOptions(o={}){return {refreshTags:o.refreshTags!==false,yards:o.yards!==false};}
const area=p=>Math.abs(p.reduce((s,a,i)=>{const b=p[(i+1)%p.length];return s+a[0]*b[1]-b[0]*a[1];},0))/2;
export function clipRoad(r){
 const paths=[];let current=[];
 for(let i=1;i<r.p.length;i++){
  const a=r.p[i-1],b=r.p[i],dx=b[0]-a[0],dz=b[1]-a[1];let lo=0,hi=1,valid=true;
  const p=[-dx,dx,-dz,dz],q=[a[0],24576-a[0],a[1],24576-a[1]];
  for(let k=0;k<4;k++){if(p[k]===0){if(q[k]<0)valid=false;}else{const t=q[k]/p[k];if(p[k]<0)lo=Math.max(lo,t);else hi=Math.min(hi,t);}}
  if(!valid||lo>hi){if(current.length>1)paths.push(current);current=[];continue;}
  const start=[a[0]+lo*dx,a[1]+lo*dz],end=[a[0]+hi*dx,a[1]+hi*dz];if(Math.hypot(end[0]-start[0],end[1]-start[1])<.01)continue;
  if(current.length&&Math.hypot(current.at(-1)[0]-start[0],current.at(-1)[1]-start[1])>.01){paths.push(current);current=[];}
  if(!current.length)current.push(start);current.push(end);if(hi<1){paths.push(current);current=[];}
 }
 if(current.length>1)paths.push(current);return paths.map((p,i)=>({...r,sourceId:r.sourceId||r.id,id:paths.length>1?String(r.id)+'-'+i:r.id,p}));
}
export async function prepareSurfaces(j,c){
 try{
  await c.stage(j,'planning','Reading Pagosa road, water and housing geometry…');
  const game=gameRoot(),world=await fs.readFile(path.join(game,'src/pagosa-world.js'),'utf8');
  const match=world.match(/^const MAPDATA=(.+);$/m);if(!match)throw Error('Pagosa geographic source not found.');
  const source=JSON.parse(match[1]);
  const buildings=JSON.parse((await fs.readFile(path.join(game,'src/pagosa-buildings.js'),'utf8')).replace(/^\s*window.PAGOSA_BUILDINGS\s*=\s*/,'').replace(/;\s*$/,''));
  let tags=new Map(),tagWarning=null,tagSource=null;
  if(j.surfaceOptions.refreshTags){
   await c.stage(j,'planning','Checking source road tags for route numbers, lanes and surfaces…');
   try{
    const query='[out:json][timeout:45];(way(id:'+source.roads.map(r=>r.id).join(',')+');way[highway~"^(trunk|motorway|primary|trunk_link|primary_link)$"](37.2466,-107.1589,37.4674,-106.8811););out geom;';
    const endpoint='https://overpass.kumi.systems/api/interpreter';
    const response=await fetch(endpoint+'?data='+encodeURIComponent(query),{signal:AbortSignal.timeout(60000)});
    if(!response.ok)throw Error('HTTP '+response.status);const data=await response.json();if(!Array.isArray(data.elements))throw Error('No road tags returned');
    tags=new Map(data.elements.map(e=>[e.id,e.tags||{}]));tagSource={endpoint,retrieved:new Date().toISOString(),matched:tags.size};
    const mapped=new Map(source.roads.map(r=>[r.id,r]));for(const e of data.elements)if(e.geometry?.length>=2&&['trunk','motorway','primary','trunk_link','primary_link'].includes(e.tags?.highway))mapped.set(e.id,{id:e.id,kind:e.tags.highway,name:e.tags.name||'',p:e.geometry.map(p=>[(p.lon+107.1588710677572)*88484.95369448139,(37.4673844771829-p.lat)*111320])});source.roads=[...mapped.values()];
   }catch(e){tagWarning='Local-road tag refresh unavailable: '+e.message+'. Existing local-road classes retained; missing widths and materials inferred.';}
  }
  await c.stage(j,'planning','Importing US 160 and US 84 from the Colorado highway layer…');
  const highwaySource='https://gis.colorado.gov/public/rest/services/OIT/Colorado_State_Basemap/MapServer/39';
  const params=new URLSearchParams({where:'1=1',geometry:'-107.1589,37.2466,-106.8811,37.4674',geometryType:'esriGeometryEnvelope',inSR:'4326',outSR:'4326',spatialRel:'esriSpatialRelIntersects',outFields:'*',returnGeometry:'true',f:'geojson',resultRecordCount:'2000'});
  const hr=await fetch(highwaySource+'/query?'+params,{signal:AbortSignal.timeout(60000)});if(!hr.ok)throw Error('Highway import failed: '+hr.status);const highwayData=await hr.json();if(!highwayData.features?.length||highwayData.exceededTransferLimit)throw Error('Highway source returned incomplete geometry.');
  source.roads=source.roads.filter(r=>!['primary','trunk','motorway','trunk_link','primary_link'].includes(r.kind));
  for(const f of highwayData.features){const a=f.properties;if(!/^0?(84|160)[A-Z]?$/.test(a.ROUTE))continue;const paths=f.geometry.type==='LineString'?[f.geometry.coordinates]:f.geometry.type==='MultiLineString'?f.geometry.coordinates:[];
   for(let i=0;i<paths.length;i++)source.roads.push({id:'cdot-'+a.OBJECTID+'-'+i,kind:'trunk',name:a.ALIAS||a.ROUTE,ref:'US '+parseInt(a.ROUTE),cdot:a,p:paths[i].map(p=>[(p[0]+107.1588710677572)*88484.95369448139,(37.4673844771829-p[1])*111320])});
  }
  const roads=source.roads.flatMap(clipRoad).filter(r=>r.p.length>=2).map(r=>{
   const t=tags.get(r.sourceId||r.id)||{},kind=t.highway||r.kind,highway=['motorway','trunk','primary','trunk_link','primary_link'].includes(kind),major=highway||['secondary','tertiary'].includes(kind);
   const laneValue=Number(r.cdot?.THRULNQTY??t.lanes),lanes=laneValue>0&&laneValue<=8?laneValue:2;
   const gravel=['gravel','unpaved','dirt','ground','compacted','fine_gravel'].includes(t.surface)||(!t.surface&&kind==='track');
   const measured=Number(t.width),width=measured>=2&&measured<=35?measured:kind==='track'?3.5:major?lanes*3.5:5.5;
   return {...r,name:t.name||r.name,ref:r.ref||t.ref||null,kind,highway,lanes,width,widthSource:measured>=2&&measured<=35?'OSM width':'inferred class default',surface:gravel?'gravel':'asphalt',surfaceSource:r.cdot?.PRISURF?'CDOT PRISURF':t.surface?'OSM surface':'inferred class default',shoulder:highway?1.8:major?1:.55,markings:major&&!gravel,bridge:t.bridge&&t.bridge!=='no'||false,tunnel:t.tunnel&&t.tunnel!=='no'||false,tags:t};
  });
  const dem=Buffer.from(world.match(/^const DEM64="([^"]+)"/m)?.[1]||'','base64');if(dem.length!==1025*1025*2)throw Error('Unsupported Pagosa elevation grid.');
  const elevation=(x,z)=>{const u=Math.max(0,Math.min(1023.999,x/24)),v=Math.max(0,Math.min(1023.999,z/24)),i=Math.floor(u),k=Math.floor(v),fx=u-i,fz=v-k;const h=(a,b)=>dem.readUInt16LE((b*1025+a)*2)*.1-2000;return h(i,k)*(1-fx)*(1-fz)+h(i+1,k)*fx*(1-fz)+h(i,k+1)*(1-fx)*fz+h(i+1,k+1)*fx*fz;};
  const lakes=source.lakes.filter(l=>l.p.length>=4&&area(l.p)>=1250&&l.p.every(p=>p.every(Number.isFinite)&&p[0]>=0&&p[1]>=0&&p[0]<=24576&&p[1]<=24576)).map(l=>{
   const heights=l.p.map(p=>elevation(...p)).sort((a,b)=>a-b),level=heights[Math.floor(heights.length*.5)];
   return {...l,area:area(l.p),level:Math.round(level*100)/100,levelSource:'inferred median shoreline DEM, meters above game datum',bounds:[Math.min(...l.p.map(p=>p[0])),Math.min(...l.p.map(p=>p[1])),Math.max(...l.p.map(p=>p[0])),Math.max(...l.p.map(p=>p[1]))]};
  });
  const yards=j.surfaceOptions.yards?buildings.buildings.filter(b=>b.replaceable&&b.frame&&b.area<650).map(b=>({id:'yard-'+b.id,building:b.id,frame:b.frame,margin:5+(Number(String(b.id).replace(/\D/g,'').slice(-3))%4),source:'inferred garden envelope; not a parcel boundary'})):[];
  const payload={schema:'pagosa-surfaces-v1',created:new Date().toISOString(),coordinates:'Pagosa local X east / Z south, meters',world:24576,attribution:'Highways: CDOT - Colorado Department of Transportation; local roads and water: © OpenStreetMap contributors, ODbL; elevations: Mapzen / Tilezen terrain, USGS sources',geometrySource:'Existing Pagosa MAPDATA snapshot plus CDOT detailed US-highway geometry',highwaySource,tagSource,tagWarning,roads,lakes,rivers:source.rivers,yards,buildings:buildings.buildings.map(b=>({id:b.id,p:b.p})),inference:['Untagged widths, materials and lane markings use archetype defaults.','Yards and driveways are inferred and clipped around mapped roads, water and buildings.','Lake levels and shallow basin shaping are inferred from the existing DEM.','Not a civil engineering or cadastral survey.']};
  const pub=path.join(c.PUBLIC,j.id);await fs.mkdir(pub,{recursive:true});await fs.writeFile(path.join(pub,'pagosa_surfaces.json'),JSON.stringify(payload));
  const km=roads.reduce((sum,r)=>sum+r.p.slice(1).reduce((s,b,i)=>s+Math.hypot(b[0]-r.p[i][0],b[1]-r.p[i][1]),0),0)/1000;
  j.surfaceImport={roads:roads.length,highways:roads.filter(r=>r.highway).length,roadKm:Math.round(km*10)/10,lakes:lakes.length,yards:yards.length,tagged:tags.size};
  j.plan={title:'Pagosa Roads, Yards & Water',summary:`${roads.length} road sections, ${lakes.length} water polygons and ${yards.length} candidate residential yards, with an 18-piece reusable landscape kit.`,style:'Present-day Colorado mountain town: worn asphalt, gravel shoulders, dry grass, subdued blue-green water and natural shorelines.',assumptions:payload.inference,questions:[],references:[{title:'Existing Pagosa geographic map',url:'https://www.openstreetmap.org/copyright',purpose:'Road centerlines and lake outlines from the existing map snapshot; ODbL attribution.',verified:true}],palette:[{name:'Asphalt',hex:'#494D4E',material:'rough asphalt'},{name:'Shoulder',hex:'#9C8B70',material:'gravel'},{name:'Dry lawn',hex:'#84925A',material:'grass'},{name:'Water',hex:'#3D777C',material:'water'}],components:['Two-lane road','Two-lane highway','Four-lane highway template','T intersection','Road bend','Gravel track','Gravel shoulder','Sidewalk','Curb','Driveway','Grass yard','Dry yard','Fence','Water tile','Shore bank','Guardrail','Culvert','Path'],build_steps:['Normalize mapped paths and refresh available OSM road tags.','Build 18 modular assets at Hero, Game and Background detail.','Validate geometry, export hashes and geo-data.','Install terrain-conforming roads, clipped yards and level lake surfaces.'],deliverables:['54 standalone GLB exports','Blender source library and preview','Geographic surface manifest','Terrain and rendering adapter','Validation and installation receipt'],limitations:[...payload.inference,...(tagWarning?[tagWarning]:[]),'Reusable four-lane, bridge-related and sidewalk pieces do not imply those features exist at every mapped road.'],ready_for_build:true};
  j.plan.references.push({title:'CDOT detailed highways',url:highwaySource,purpose:'US 160 / US 84 geometry, lane counts and surface attributes.',verified:true});
  await c.pack(j);j.artifacts.surfaces='/generated/jobs/'+j.id+'/pagosa_surfaces.json';await fs.writeFile(path.join(pub,'highways_cdot.geojson'),JSON.stringify(highwayData));await c.stage(j,'plan_ready',`${j.surfaceImport.roadKm} km of road centerlines ready; ${lakes.length} lakes and ${yards.length} candidate yards.`);
 }catch(e){await c.stage(j,'error',e.message);}
}
export async function buildSurfaces(j,c){
 const pub=path.join(c.PUBLIC,j.id),recipe=path.join(c.dir(j.id),'surface-recipe.json');await fs.writeFile(recipe,JSON.stringify({output:pub}));
 await c.stage(j,'building','Building the road, yard and shoreline asset library…');
 await c.processRun(j,c.BLENDER,['--background','--factory-startup','--python-exit-code','1','--python',path.join(c.ROOT,'scripts/surface-builder.py'),'--',recipe],'','blender-surfaces',15*60*1000);
 const manifest=JSON.parse(await fs.readFile(path.join(pub,'surface_manifest.json'),'utf8'));
 if(manifest.assets?.length!==18||manifest.validation?.failed!==0)throw Error('Surface kit validation failed.');
 for(const a of manifest.assets){a.hashes={};for(const level of ['Hero','Game','Background']){
  const b=await fs.readFile(path.join(pub,a.lods[level]));if(b.length<20||b.toString('ascii',0,4)!=='glTF'||b.readUInt32LE(4)!==2||b.readUInt32LE(8)!==b.length)throw Error('Invalid surface GLB');
  const g=JSON.parse(b.toString('utf8',20,20+b.readUInt32LE(12)));if(!g.meshes?.length||g.buffers.some(v=>v.uri))throw Error('Non standalone surface GLB');a.hashes[level]=hash(b);
 }}
 manifest.dataHash=hash(await fs.readFile(path.join(pub,'pagosa_surfaces.json')));manifest.geography=j.surfaceImport;
 await fs.writeFile(path.join(pub,'surface_manifest.json'),JSON.stringify(manifest,null,2));
 j.modelUrl='/generated/jobs/'+j.id+'/Pagosa_Landscape_Preview.glb';j.blendUrl='/generated/jobs/'+j.id+'/Pagosa_Landscape_Library.blend';j.exportFiles={glb:'Pagosa_Landscape_Preview.glb',blend:'Pagosa_Landscape_Library.blend'};j.artifacts.manifest='/generated/jobs/'+j.id+'/surface_manifest.json';
 j.buildNotes=['18 modular assets, 54 validated GLBs. Geographic surfaces are built from the matching material/profile recipe at runtime to follow the real paths and terrain.','Road placement uses source polylines. Yards, surface widths and water elevations include explicit inferred defaults.'];await c.stage(j,'complete','Landscape kit and geographic placement manifest are ready to install.');
}
