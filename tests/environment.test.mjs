import test from 'node:test';
import assert from 'node:assert/strict';
import {validateEnvironment,validateProcedural,makeProceduralMap,environmentRecipe} from '../scripts/environment-options.mjs';
test('invalid controls cannot create unbounded work',()=>{
 for(const value of [NaN,Infinity,-1,3,null,''])assert.throws(()=>validateEnvironment({density:value}));
 assert.throws(()=>validateEnvironment({seed:1.5}));assert.throws(()=>validateEnvironment({lighting:'missing'}));assert.throws(()=>validateProcedural({sizeMeters:10000}));
 assert.equal(validateEnvironment({density:0}).density,0);
});
test('repeatable terrain and trails; seeds materially change geometry',()=>{
 const a=makeProceduralMap({seed:42}),b=makeProceduralMap({seed:42}),c=makeProceduralMap({seed:43});
 assert.deepEqual(a,b);assert.notDeepEqual(a.elevation.grid,c.elevation.grid);assert.equal(a.elevation.grid.length,65*65);
 assert.equal(a.bbox,null);assert.equal(a.sources.generator.geographic,false);
 assert.equal(makeProceduralMap({relief:0,trail:false}).elevation.grid.every(x=>x===0),true);
 assert.equal(makeProceduralMap({trail:false}).roads.length,0);
});
test('lighting and scenery budgets survive recipe serialization',()=>{
 for(const lighting of ['daylight','golden','overcast','moonlight']){
  const r=JSON.parse(JSON.stringify(environmentRecipe({lighting,seed:99,exposure:1.25,sunAzimuth:17})));
  assert.equal(r.lighting,lighting);assert.equal(r.sunAzimuth,17);assert.equal(r.exposure,1.25);assert.equal(r.budgets.triangles,100000);
 }
});
