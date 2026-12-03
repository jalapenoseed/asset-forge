"""Inspect the exported GLB, not just the authoring scene. Never alters source files."""
import bpy, sys, json, math
from mathutils import Vector
req=json.load(open(sys.argv[sys.argv.index('--')+1],encoding='utf-8'))
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=req['glb'])
errors=[]; warnings=[]; points=[]; triangles=0; max_texture=0; missing_uv=[]
for obj in bpy.context.scene.objects:
    if obj.type!='MESH': continue
    mesh=obj.data
    mesh.calc_loop_triangles(); triangles+=len(mesh.loop_triangles)
    for v in mesh.vertices:
        p=obj.matrix_world @ v.co
        if not all(math.isfinite(x) for x in p): errors.append('Non-finite vertex: '+obj.name); break
        points.append(p)
    textured=any(m and m.use_nodes and any(n.type=='TEX_IMAGE' for n in m.node_tree.nodes) for m in mesh.materials)
    if textured and not mesh.uv_layers: missing_uv.append(obj.name)
for im in bpy.data.images:
    if im.type=='RENDER_RESULT': continue
    if min(im.size)<=0: errors.append('Undecodable image: '+im.name)
    max_texture=max(max_texture,max(im.size))
if not points: errors.append('No vertices in exported geometry')
if missing_uv: warnings.append('Textured meshes without UVs: '+', '.join(missing_uv[:10]))
dimensions=[max(p[i] for p in points)-min(p[i] for p in points) for i in range(3)] if points else [0,0,0]
if max(dimensions)<=0: errors.append('Zero-size geometry')
if triangles>req['target']['maxTriangles']: errors.append('Scene triangle budget exceeded (including instances)')
if max_texture>req['target']['maxTextureSize']: errors.append('Texture resolution exceeds target')
expected=req['target'].get('dimensionsMeters')
if expected and any(abs(a-b)>max(0.005,b*0.05) for a,b in zip(dimensions,expected)): errors.append('Dimensions differ from target by more than 5 percent (5 mm minimum tolerance)')
report={'passed':not errors,'errors':errors,'warnings':warnings,'dimensionsMeters':dimensions,'triangles':triangles,'maxTextureSize':max_texture,'scope':'GLB import, finite transformed vertices, bounds, texture decoding, UV warnings, dimensions and scene triangle budget. Visual approval remains manual.'}
with open(req['report'],'w',encoding='utf-8') as f: json.dump(report,f,indent=2)
print('ASSET_FORGE_PROGRESS Export geometry QA finished')
