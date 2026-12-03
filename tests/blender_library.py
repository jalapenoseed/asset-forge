"""Real Blender regression: real downloaded five-map material, scale, export, renders."""
import sys,json,math,struct
from pathlib import Path
import bpy
from mathutils import Vector
root=Path(__file__).resolve().parents[1];sys.path.insert(0,str(root/'scripts'))
from library_blender import build_material,apply_physical_uv,validate_scene
job_id=sys.argv[sys.argv.index('--')+1]
pack=json.loads((root/'public/generated/jobs'/job_id/'material-pack.json').read_text(encoding='utf-8'))
out=root/'library-verification';out.mkdir(exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
scene=bpy.context.scene;scene.unit_settings.system='METRIC';scene.unit_settings.scale_length=1
bpy.ops.mesh.primitive_cube_add(size=1,location=(0,0,1.2));wall=bpy.context.object;wall.name='Eight meter physical scale sample';wall.dimensions=(8,.15,2.4)
bpy.ops.object.transform_apply(location=False,rotation=False,scale=True)
bevel=wall.modifiers.new('2 millimeter edge bevel','BEVEL');bevel.width=.002;bevel.segments=3;bpy.ops.object.modifier_apply(modifier=bevel.name)
m=build_material(pack['materials'][0]);wall.data.materials.append(m);apply_physical_uv(wall)
qa=validate_scene(pack);assert qa['passed'],qa
rough=next(n for n in m.node_tree.nodes if n.get('asset_forge_channel')=='roughness')
bs=m.node_tree.nodes.get('Principled BSDF');links=m.node_tree.links
link=next(iter(rough.outputs['Color'].links));links.remove(link);links.new(rough.outputs['Color'],bs.inputs['Metallic'])
miswired=validate_scene(pack);assert not miswired['passed'],miswired
link=next(iter(rough.outputs['Color'].links));links.remove(link);links.new(rough.outputs['Color'],bs.inputs['Roughness'])
for datum in wall.data.uv_layers.active.data:datum.uv*=5
bad=validate_scene(pack);assert not bad['passed'] and any('scale mismatch' in x for x in bad['errors']),bad
apply_physical_uv(wall)
# A deliberately non-square coverage contract must also map correctly.
original=pack['materials'][0];original_w=original['physical_width_m'];original_h=original['physical_height_m']
original['physical_width_m']=2.;original['physical_height_m']=3.;m['physical_width_m']=2.;m['physical_height_m']=3.
apply_physical_uv(wall);rect=validate_scene(pack);assert rect['passed'],rect
original['physical_width_m']=original_w;original['physical_height_m']=original_h;m['physical_width_m']=original_w;m['physical_height_m']=original_h;apply_physical_uv(wall)
# Keep original height map packed but disable displacement on the dimension-controlled sample.
for link in list(m.node_tree.links):
    if link.to_node.type=='OUTPUT_MATERIAL' and link.to_socket.name=='Displacement':m.node_tree.links.remove(link)
# Store a render-independent source/export first.
bpy.ops.wm.save_as_mainfile(filepath=str(out/'library-wall.blend'))
bpy.ops.export_scene.gltf(filepath=str(out/'library-wall.glb'),export_format='GLB',export_apply=True)
b=(out/'library-wall.glb').read_bytes();n=struct.unpack_from('<I',b,12)[0];g=json.loads(b[20:20+n]);gm=g['materials'][0]
assert 'normalTexture' in gm,gm
assert 'metallicRoughnessTexture' in gm['pbrMetallicRoughness'],gm
if 'ao' in original['maps']:assert 'occlusionTexture' in gm,gm
assert all('bufferView' in im for im in g.get('images',[])),g.get('images')
report={'physical_scale':qa,'wrong_scale_rejected':not bad['passed'],'miswired_roughness_rejected':not miswired['passed'],'non_square_coverage_passed':rect['passed'],'glb_embedded_images':len(g.get('images',[])),'glb_ao':'occlusionTexture' in gm,'dimensions_m':list(wall.dimensions),'resource':m['asset_forge_resource']}
(out/'blender-regression.json').write_text(json.dumps(report,indent=2),encoding='utf-8')
if '--no-render' in sys.argv:
    print('LIBRARY_BLENDER_REGRESSION_OK',flush=True)
    sys.exit(0)
# Consistent neutral test studio, no changes to the production job's outputs.
bpy.ops.mesh.primitive_plane_add(size=200,location=(0,0,-.003));ground=bpy.context.object
mat=bpy.data.materials.new('Studio gray');mat.diffuse_color=(.18,.18,.18,1);ground.data.materials.append(mat)
scene.world=bpy.data.worlds.new('Neutral studio');scene.world.use_nodes=True;scene.world.node_tree.nodes['Background'].inputs[0].default_value=(.3,.3,.3,1);scene.world.node_tree.nodes['Background'].inputs[1].default_value=.5
for name,loc,power,size in [('Key',(0,-6,8),2000,7),('Fill',(-6,-3,4),900,6),('Rim',(4,3,6),1500,4)]:
    d=bpy.data.lights.new(name,'AREA');d.energy=power;d.shape='DISK';d.size=size;o=bpy.data.objects.new(name,d);scene.collection.objects.link(o);o.location=loc;o.rotation_euler=(Vector((0,0,1))-o.location).to_track_quat('-Z','Y').to_euler()
cam=bpy.data.cameras.new('Standard QA camera');ob=bpy.data.objects.new('Standard QA camera',cam);scene.collection.objects.link(ob);scene.camera=ob;cam.type='ORTHO'
scene.render.engine='CYCLES';scene.cycles.samples=24;scene.cycles.device='CPU';scene.render.resolution_x=960;scene.render.resolution_y=640;scene.render.resolution_percentage=100;scene.view_settings.view_transform='AgX'
for name,loc,target,scale in [('wall-studio',(8,-12,6),(0,0,1.2),10.8),('material-closeup',(1.8,-5,2.2),(0,0,1.2),3.0)]:
    ob.location=loc;ob.rotation_euler=(Vector(target)-ob.location).to_track_quat('-Z','Y').to_euler();cam.ortho_scale=scale;scene.render.filepath=str(out/(name+'.png'));bpy.ops.render.render(write_still=True)
print('LIBRARY_BLENDER_REGRESSION_OK',flush=True)
