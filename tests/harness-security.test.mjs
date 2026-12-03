import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {spawn} from 'node:child_process';
import sharp from 'sharp';
import {fileURLToPath} from 'node:url';
import {detectBlender} from '../scripts/runtime.mjs';
import {guardedBlenderArgs,securityResult} from '../scripts/harness/security.mjs';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const python=process.platform==='win32'?'python':'python3';
function run(exe,args,options={}) {return new Promise((resolve,reject)=>{
 const child=spawn(exe,args,{...options,windowsHide:true,stdio:['pipe','pipe','pipe']});let out='';
 child.stdout.on('data',b=>out+=b);child.stderr.on('data',b=>out+=b);child.on('error',reject);
 child.on('exit',code=>resolve({code,out}));child.stdin.end();
});}
async function fixture(t){const jobDir=await fs.mkdtemp(path.join(os.tmpdir(),'forge-gate-'));
 t.after(()=>fs.rm(jobDir,{recursive:true,force:true}));const outputDir=path.join(jobDir,'outputs'),libraryDir=path.join(jobDir,'library');
 await fs.mkdir(outputDir);await fs.mkdir(libraryDir);return {root,jobDir,outputDir,libraryDir};}

test('AST gate blocks shell, networking, deletion, imports, dynamic code and path escapes',async t=>{
 const f=await fixture(t),script=path.join(f.jobDir,'build.py');
 const cases=[['import subprocess\nsubprocess.run(["whoami"])','import'],
 ['import socket','import'],['import os as o\no.system("echo x")','execution'],
 ['from os import system as s\ns("x")','execution'],['import shutil\nshutil.rmtree("x")','import'],
 ['eval("1")','dynamic-code'],['getattr(object,"x")','dynamic-code'],['import ctypes','import'],
 ['import sys\nsys.modules.clear()','sys-access'],['import bpy\nbpy.ops.script.python_file_run(filepath="x")','blender-code'],
 ['import bpy\nbpy.data.texts.new("code")','blender-code'],['import pathlib\npathlib.Path("x").unlink()','dangerous-attribute'],
 ['open("../outside", "w")','path-boundary'],['open(dynamic_name)','unresolved-path'],
 ['import bpy\nbpy.ops.export_scene.gltf(filepath="../outside.glb")','path-boundary'],
 ['import bpy\nbpy.context.scene.render.filepath="../outside.png"','path-boundary'],
 ['import bpy\nsave=bpy.ops.wm.save_as_mainfile\nsave(filepath="../outside.blend")','capability-alias'],
 ['import bpy\nb=bpy\nb.ops.wm.save_as_mainfile(filepath="../outside.blend")','capability-alias'],
 ['import bpy\np="../outside.blend"\nbpy.ops.wm.save_as_mainfile(filepath=p)\np="safe.blend"','unresolved-path'],
 ['import bpy\np="safe.blend"\ndef save(p):\n bpy.ops.wm.save_as_mainfile(filepath=p)\nsave("../outside.blend")','unresolved-path'],
 ['import bpy\nbpy.data.sounds.load("../outside.wav")','path-boundary'],
 ['from os import getenv\nprint(getenv("SECRET"))','os-access'],
 ['import bpy\np="safe.blend"\np,x=("../outside.blend",1)\nbpy.ops.wm.save_as_mainfile(filepath=p)','unresolved-path'],
 ['import bpy\nimages=bpy.data.images\nimages.load("../outside.png")','capability-alias'],
 ['from bpy import data\nd=data\nd.images.load("../outside.png")','capability-alias']];
 const request=path.join(f.jobDir,'cases.json');await fs.writeFile(request,JSON.stringify(cases));
 const code=`import sys,json,os;sys.path.insert(0,sys.argv[1]);from blender_policy import inspect_source;os.chdir(sys.argv[2]);cases=json.load(open(sys.argv[3]));results=[inspect_source(s,read_roots=[sys.argv[2]],write_roots=[sys.argv[2]]) for s,r in cases];print(json.dumps(results))`;
 const result=await run(python,['-I','-c',code,path.join(root,'scripts/harness'),f.jobDir,request]);assert.equal(result.code,0,result.out);
 const reports=JSON.parse(result.out);cases.forEach(([source,rule],i)=>{assert.equal(reports[i].allowed,false,source);assert.ok(reports[i].findings.some(x=>x.rule===rule),source);});
 await fs.writeFile(script,'import bpy\nprint("ok")');
 const gate=await guardedBlenderArgs(['--python',script],f);assert.ok(gate.args.includes('--disable-autoexec'));
 assert.equal((await securityResult(gate)).allowed,false,'Missing reports fail closed');
 await fs.writeFile(gate.report,'null');assert.equal((await securityResult(gate)).allowed,false);
 await fs.writeFile(gate.report,JSON.stringify({schema:'forge-blender-policy-v1',sha256:gate.sha256,attemptId:'old',allowed:true,findings:[],visualApproved:false}));
 assert.equal((await securityResult(gate)).allowed,false,'Stale reports fail closed');
 await assert.rejects(guardedBlenderArgs(['--python-expr','print(1)'],f),/explicit script/);
});

test('real Blender gate exports a cube, blocks changed code, and enforces runtime file boundaries', {timeout:120000},async t=>{
 const blender=await detectBlender();if(!blender){t.skip('Blender unavailable; run on build host');return;}
 const f=await fixture(t),script=path.join(f.jobDir,'build.py');
 const glb=path.join(f.outputDir,'cube.glb'),blend=path.join(f.outputDir,'cube.blend');
 const texture=path.join(f.libraryDir,'color.png');await sharp({create:{width:2,height:2,channels:4,background:{r:90,g:160,b:90,alpha:1}}}).png().toFile(texture);
 const material={id:'fixture',name:'Fixture',version:1,physical_width_m:1,physical_height_m:1,maps:{baseColor:{path:texture}}};
 await fs.writeFile(path.join(f.outputDir,'material-pack.json'),JSON.stringify({materials:[material]}));
 const source=`import bpy, json\nfrom library_blender import build_material, apply_physical_uv\nbpy.ops.wm.read_factory_settings(use_empty=True)\nbpy.ops.mesh.primitive_cube_add(size=1)\nentry=json.loads(${JSON.stringify(JSON.stringify(material))})\nbpy.context.object.data.materials.append(build_material(entry))\napply_physical_uv(bpy.context.object)\nbpy.ops.wm.save_as_mainfile(filepath=${JSON.stringify(blend)})\nbpy.ops.export_scene.gltf(filepath=${JSON.stringify(glb)},export_format="GLB")\n`;
 await fs.writeFile(script,source.replaceAll('\n','\r\n'));let gate=await guardedBlenderArgs(['--python',script],f);
 let result=await run(blender,gate.args,{cwd:f.jobDir});assert.equal(result.code,0,result.out);
 assert.equal((await securityResult(gate)).allowed,true);assert.equal((await fs.readFile(glb)).subarray(0,4).toString(),'glTF');
 assert.equal((await securityResult(gate)).visualApproved,false);
 const copied=path.join(f.jobDir,'source.glb');await fs.copyFile(glb,copied);
 await fs.writeFile(script,`import bpy\nbpy.ops.wm.read_factory_settings(use_empty=True)\nbpy.ops.import_scene.gltf(filepath=${JSON.stringify(copied)})\nbpy.ops.wm.save_as_mainfile(filepath=${JSON.stringify(blend)})\nbpy.ops.export_scene.gltf(filepath=${JSON.stringify(glb)},export_format="GLB")\n`);
 gate=await guardedBlenderArgs(['--python',script],f);result=await run(blender,gate.args,{cwd:f.jobDir});assert.equal(result.code,0,result.out);
 gate=await guardedBlenderArgs(['--python',script],f);await fs.appendFile(script,'\nprint("changed")');
 result=await run(blender,gate.args,{cwd:f.jobDir});assert.notEqual(result.code,0);
 assert.equal((await securityResult(gate)).allowed,false);
 // Indirect calls illustrate the runtime layer's role beyond static screening.
 await fs.writeFile(script,'f = open\nf("../forge-outside-sentinel", "w").write("forbidden")');
 gate=await guardedBlenderArgs(['--python',script],f);result=await run(blender,gate.args,{cwd:f.jobDir});
 assert.notEqual(result.code,0);assert.match(result.out,/outside approved roots/);
 await assert.rejects(fs.access(path.resolve(f.jobDir,'../forge-outside-sentinel')));
});
