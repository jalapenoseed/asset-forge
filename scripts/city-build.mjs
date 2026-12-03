import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';

export const CITY_SOURCE='https://gis.colorado.gov/public/rest/services/OIT/Colorado_State_Basemap/MapServer/0';
export const CITY_BBOX=[-107.030,37.250,-106.998,37.286];
export const CITY_STYLES=['log_cabin','wood_ranch','clapboard','chalet','manufactured','split_level','modern_timber','southwestern','porch_cabin','garage','barn','shed','duplex','condo'];
const GEO={west:-107.1588710677572,north:37.4673844771829,dx:88484.95369448139,dy:111320};
export function cityConfig(){return {bbox:CITY_BBOX,styles:CITY_STYLES,source:CITY_SOURCE,sourceDate:'2023-03-20 (service metadata)',attribution:'© OpenStreetMap contributors, ODbL',quality:['Hero','Game','Background']};}
export function validateCityOptions(input={}){
 const bbox=input.bbox||CITY_BBOX;
 if(!Array.isArray(bbox)||bbox.length!==4||!bbox.every(Number.isFinite))throw Error('Area needs west, south, east, north coordinates.');
 const [w,s,e,n]=bbox;
 if(w>=e||s>=n||w< -107.159||e> -106.881||s<37.246||n>37.468||(e-w)*(n-s)>.025)throw Error('Choose an area inside the Pagosa map, at most about 250 square kilometres.');
 const variants=Number(input.variants??3);
 if(!Number.isInteger(variants)||variants<1||variants>4)throw Error('Choose 1–4 variants per family (14–56 assets).');
 if(input.parcels&&(input.parcels.type!=='FeatureCollection'||!Array.isArray(input.parcels.features)||input.parcels.features.length>5000))throw Error('Parcels must be a GeoJSON FeatureCollection with at most 5,000 features.');
 return {bbox,variants,quality:['Hero','Game','Background'].includes(input.quality)?input.quality:'Game',parcels:input.parcels||null};
}
export function frameForRing(points){
 let best=null;
 for(let i=0;i<points.length;i++){
  const p=points[i],q=points[(i+1)%points.length],dx=q[0]-p[0],dz=q[1]-p[1],len=Math.hypot(dx,dz);if(len<.01)continue;
  const ux=dx/len,uz=dz/len,vx=-uz,vz=ux;
  const us=points.map(v=>v[0]*ux+v[1]*uz),vs=points.map(v=>v[0]*vx+v[1]*vz);
  const a=Math.min(...us),b=Math.max(...us),c=Math.min(...vs),d=Math.max(...vs),area=(b-a)*(d-c);
  if(!best||area<best.area)best={x:(a+b)/2*ux+(c+d)/2*vx,z:(a+b)/2*uz+(c+d)/2*vz,width:b-a,depth:d-c,rotation:-Math.atan2(uz,ux),area};
 }
 return best;
}
const pt=(lon,lat)=>[(lon-GEO.west)*GEO.dx,(GEO.north-lat)*GEO.dy];
function inRing(p,ring){let inside=false;for(let i=0,j=ring.length-1;i<ring.length;j=i++){const a=ring[i],b=ring[j];if((a[1]>p[1])!==(b[1]>p[1])&&p[0]<(b[0]-a[0])*(p[1]-a[1])/(b[1]-a[1])+a[0])inside=!inside;}return inside;}
function parcelFor(lonlat,parcels){
 for(const f of parcels?.features||[]){const g=f.geometry,polys=g?.type==='Polygon'?[g.coordinates]:g?.type==='MultiPolygon'?g.coordinates:[];if(polys.some(p=>inRing(lonlat,p[0])&&!p.slice(1).some(h=>inRing(lonlat,h))))return String(f.id??f.properties?.id??f.properties?.OBJECTID??'matched');}return null;
}
export function normalizeBuildings(fc,options){
 const buildings=[],seen=new Set();let rejected=0;
 for(const f of fc.features){const props=f.properties||{},g=f.geometry,polys=g?.type==='Polygon'?[g.coordinates]:g?.type==='MultiPolygon'?g.coordinates:[];
  for(let k=0;k<polys.length;k++){
   const rings=polys[k];if(!rings?.[0]||rings.flat().some(p=>p.length<2||!p.slice(0,2).every(Number.isFinite))){rejected++;continue;}
   const clean=r=>r.map(p=>pt(...p)).filter((p,i,a)=>i===0||Math.hypot(p[0]-a[i-1][0],p[1]-a[i-1][1])>.01);
   const p=clean(rings[0]);if(p.length>1&&Math.hypot(p[0][0]-p.at(-1)[0],p[0][1]-p.at(-1)[1])<.01)p.pop();
   if(p.length<3||p.length>1000){rejected++;continue;}
   const frame=frameForRing(p);if(!frame||frame.width<1||frame.depth<1){rejected++;continue;}
   const id=String(props.BUILD_ID??props.OBJECTID??f.id)+'-'+k;if(seen.has(id))continue;seen.add(id);
   const occ=String(props.PRIM_OCC||props.OCC_CLS||'Unclassified');let h=Number(props.height);const measured=Number.isFinite(h)&&h>=2.4&&h<=80;if(!measured)h=/family|manufactured/i.test(occ)?5.2:7;
   let area=0;for(let i=0;i<p.length;i++){const a=p[i],b=p[(i+1)%p.length];area+=a[0]*b[1]-b[0]*a[1];}area=Math.abs(area)/2;
   let hash=2166136261;for(const c of id)hash=Math.imul(hash^c.charCodeAt(0),16777619)>>>0;
   let style=/manufactured/i.test(occ)?'manufactured':/multi.*family/i.test(occ)?(area>500?'condo':'duplex'):/agricultur/i.test(occ)?'barn':area<40?'shed':CITY_STYLES[hash%9];
   const residential=/family|manufactured/i.test(occ),landmark=/school|church|government|hospital|museum|hotel/i.test(occ);
   const variant=1+hash%options.variants;
   const lonlat=[GEO.west+frame.x/GEO.dx,GEO.north-frame.z/GEO.dy];
   buildings.push({id,p,holes:rings.slice(1).map(clean),h,heightSource:measured?'source attribute':'inferred',o:occ,frame,area,style,variant,asset:`${style}_${String(variant).padStart(2,'0')}`,roof:style==='southwestern'?'flat':style==='modern_timber'?'shed':'gable',roofSource:'inferred archetype',landmark,parcel:parcelFor(lonlat,options.parcels),replaceable:residential&&!landmark&&area/frame.area>.86&&area<650&&Math.max(frame.width,frame.depth)<48&&rings.length===1,confidence:'footprint sourced; appearance inferred'});
  }
 }
 if(!buildings.length)throw Error('No valid building footprints were found in this area.');
 return {source:CITY_SOURCE,attribution:'© OpenStreetMap contributors, ODbL',sourceDate:'2023-03-20 per service metadata; not a 2026 survey',bbox:options.bbox,count:buildings.length,rejected,buildings};
}
async function fetchBuildings(bbox){
 const features=[];let offset=0;
 for(let page=0;page<30;page++){
  const params=new URLSearchParams({where:'1=1',geometry:bbox.join(','),geometryType:'esriGeometryEnvelope',inSR:'4326',outSR:'4326',spatialRel:'esriSpatialRelIntersects',outFields:'OBJECTID,BUILD_ID,height,OCC_CLS,PRIM_OCC,SQMETERS',returnGeometry:'true',f:'geojson',resultRecordCount:'1000',resultOffset:String(offset),orderByFields:'OBJECTID ASC'});
  const r=await fetch(CITY_SOURCE+'/query?'+params,{signal:AbortSignal.timeout(90000)});if(!r.ok)throw Error('Footprint service returned '+r.status);
  const data=await r.json();if(data.error)throw Error(data.error.message);if(!Array.isArray(data.features))throw Error('Footprint service returned no feature collection.');
  features.push(...data.features);offset+=data.features.length;
  if(!data.features.length||(!data.exceededTransferLimit&&data.features.length<1000))return {type:'FeatureCollection',features};
 }
 throw Error('Area exceeded the 30,000 footprint import limit; select a smaller area.');
}
export async function prepareCity(j,c){
 try{
  await c.stage(j,'planning','Importing mapped footprints and assigning housing families…');
  const options=j.cityOptions,fc=await fetchBuildings(options.bbox),payload=normalizeBuildings(fc,options),pub=path.join(c.PUBLIC,j.id);
  await fs.mkdir(pub,{recursive:true});await fs.writeFile(path.join(pub,'pagosa_buildings.geojson'),JSON.stringify(fc));
  await fs.writeFile(path.join(pub,'pagosa_placements.json'),JSON.stringify(payload));
  if(options.parcels)await fs.writeFile(path.join(pub,'pagosa_parcels.geojson'),JSON.stringify(options.parcels));
  // Geometry is stored separately from the small job record.
  delete j.cityOptions.parcels;
  const count=CITY_STYLES.length*options.variants;
  j.cityImport={count:payload.count,rejected:payload.rejected,landmarks:payload.buildings.filter(b=>b.landmark).length,replacements:payload.buildings.filter(b=>b.replaceable).length};
  j.plan={title:`Pagosa Housing — ${count} reusable variants`,summary:`${payload.count} mapped building polygons; ${count} authored procedural assets in 14 families, each with Hero, Game and Background exports.`,style:'Present-day mountain-town housing, weathered timber, clapboard, metal roofs and modest detached homes.',assumptions:['Building outlines are sourced; façades, roof classes and unmeasured heights are inferred.','Landmarks and irregular footprints keep their original geometry pending reference-based modeling.','Local Blender generation; no paid generation provider.'],questions:[],references:[{title:'Colorado State Basemap building layer',url:CITY_SOURCE,purpose:'Building geometry and occupancy attributes; metadata dates this layer to March 2023.',verified:true}],palette:[{name:'Timber',hex:'#806043',material:'weathered siding'},{name:'Sage',hex:'#7C8570',material:'painted clapboard'},{name:'Metal roof',hex:'#48545A',material:'standing seam'},{name:'Cream trim',hex:'#D8CCB4',material:'painted wood'}],components:CITY_STYLES,build_steps:['Import footprints with stable source IDs, holes and provenance.','Build 14 housing families with dimensional and structural variants.','Export three detail levels and collision bounds per asset.','Validate GLB structure, triangle budgets, finite bounds and ground contact.','Publish a placement manifest for terrain-aware map integration.'],deliverables:['Separate GLB files (three detail levels per asset)','Blender source library and preview contact sheet','pagosa_buildings.geojson','pagosa_manifest.json and placement data','Validation results and provenance'],limitations:['Archetypes are not exact replicas of individual houses.','Roof classification is inferred, not extracted from aerial photographs.','Interiors and reference-built downtown landmarks are a later modeling pass.','Footprint source is a dated dataset; import date does not establish present-day completeness.'],ready_for_build:true};
  await c.pack(j);j.artifacts.placements='/generated/jobs/'+j.id+'/pagosa_placements.json';
  await c.stage(j,'plan_ready',`${count} assets planned from ${payload.count} building polygons. Ready to build.`);
 }catch(e){await c.stage(j,'error',e.message);}
}
export async function buildCity(j,c){
 const pub=path.join(c.PUBLIC,j.id),recipePath=path.join(c.dir(j.id),'city-recipe.json');
 const recipe={output:pub,variants:j.cityOptions.variants,quality:j.cityOptions.quality,styles:CITY_STYLES};
 await fs.writeFile(recipePath,JSON.stringify(recipe));j.cityBuild=true;
 await c.stage(j,'building',`Building ${CITY_STYLES.length*recipe.variants} housing variants and three detail levels…`);
 await c.processRun(j,c.BLENDER,['--background','--factory-startup','--python-exit-code','1','--python',path.join(c.ROOT,'scripts/city-builder.py'),'--',recipePath],'','blender-city',15*60*1000);
 const manifest=JSON.parse(await fs.readFile(path.join(pub,'pagosa_manifest.json'),'utf8'));
 if(manifest.assets.length!==CITY_STYLES.length*recipe.variants)throw Error('Asset count does not match the request.');
 for(const a of manifest.assets)for(const level of ['Hero','Game','Background']){
  const file=a.lods[level],data=await fs.readFile(path.join(pub,file));
  if(data.length<20||data.toString('utf8',0,4)!=='glTF'||data.readUInt32LE(4)!==2||data.readUInt32LE(8)!==data.length)throw Error('Invalid GLB: '+file);
  const length=data.readUInt32LE(12),gltf=JSON.parse(data.toString('utf8',20,20+length));
  if(!gltf.meshes?.length||gltf.buffers?.some(b=>b.uri))throw Error('Empty or externally linked GLB: '+file);
  a.hashes??={};a.hashes[level]=createHash('sha256').update(data).digest('hex');
 }
 if(manifest.validation.failed)throw Error('Building geometry validation failed.');
 await fs.writeFile(path.join(pub,'pagosa_manifest.json'),JSON.stringify(manifest,null,2));
 j.modelUrl='/generated/jobs/'+j.id+'/Pagosa_Housing_Preview.glb';j.blendUrl='/generated/jobs/'+j.id+'/Pagosa_Housing_Library.blend';
 j.exportFiles={glb:'Pagosa_Housing_Preview.glb',blend:'Pagosa_Housing_Library.blend'};
 j.artifacts.manifest='/generated/jobs/'+j.id+'/pagosa_manifest.json';
 j.buildNotes=[`${manifest.assets.length} assets; ${manifest.assets.length*3} validated standalone GLB exports.`, 'Hero/Game/Background levels use explicit component reduction, with exact triangle counts recorded per file.','Ground-level collision boxes are included in metadata. Individual façade resemblance has not been verified.'];
 await c.stage(j,'complete',`${manifest.assets.length} housing variants exported and validated. Ready for Skydancer placement.`);
}
