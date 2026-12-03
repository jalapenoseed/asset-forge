import test from 'node:test';
import assert from 'node:assert/strict';
import {zipStore,crc32,safeMapName,chunkKey,chunkOrigin} from '../src/map-export.js';
test('map export helpers produce deterministic chunk addressing and valid zip signatures',()=>{assert.equal(chunkKey(300,-1,256),'1_-1');assert.deepEqual(chunkOrigin('1_-1',256),{x:256,z:-256});assert.equal(safeMapName(' Pagosa / World! '),'Pagosa_World');assert.equal(crc32(new TextEncoder().encode('123456789')),0xcbf43926);const z=zipStore([{name:'world.json',data:'{}'},{name:'chunks/a.glb',data:new Uint8Array([1,2,3])}]);assert.equal(new DataView(z.buffer,z.byteOffset,z.byteLength).getUint32(0,true),0x04034b50);assert.ok(new TextDecoder().decode(z).includes('world.json'));});
