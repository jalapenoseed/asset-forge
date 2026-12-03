"""Shared Blender 4.4 PBR construction and physical UV mapping (meters)."""
import json, math
from pathlib import Path
import bpy
from mathutils import Vector


def build_material(entry):
    key=entry.get('library_id',entry['id'])+'@'+str(entry.get('version',1))
    existing=next((m for m in bpy.data.materials if m.get('asset_forge_resource')==key),None)
    if existing:return existing
    m=bpy.data.materials.new(entry.get('name',key));m.use_nodes=True
    m['asset_forge_resource']=key;m['source_url']=entry.get('source_url',entry.get('source',''))
    m['license']=entry.get('license','unknown')
    w=entry.get('physical_width_m',entry.get('tileMeters'));h=entry.get('physical_height_m',w)
    if not w or not h or w<=0 or h<=0:raise ValueError('Material physical scale missing: '+key)
    m['tile_meters']=w;m['physical_width_m']=w;m['physical_height_m']=h
    nodes=m.node_tree.nodes;links=m.node_tree.links;bs=nodes.get('Principled BSDF')
    bs.inputs['Metallic'].default_value=0;bs.inputs['Roughness'].default_value=.6
    for n,(channel,info) in enumerate(entry['maps'].items()):
        im=bpy.data.images.load(info['path'],check_existing=True)
        if min(im.size)<=0:raise ValueError('Image decode failed: '+info['path'])
        im.colorspace_settings.name='sRGB' if channel=='baseColor' else 'Non-Color';im.pack()
        tex=nodes.new('ShaderNodeTexImage');tex.image=im;tex.extension='REPEAT';tex.label=channel
        tex['asset_forge_channel']=channel;tex.location=(-700,300-n*230)
        if channel in ('baseColor','roughness','metallic','alpha'):
            links.new(tex.outputs['Color'],bs.inputs[{'baseColor':'Base Color','roughness':'Roughness','metallic':'Metallic','alpha':'Alpha'}[channel]])
        elif channel=='normal':
            normal=nodes.new('ShaderNodeNormalMap');normal.space='TANGENT';normal.location=(-360,-100)
            links.new(tex.outputs['Color'],normal.inputs['Color']);links.new(normal.outputs['Normal'],bs.inputs['Normal'])
        elif channel=='ao':
            group=bpy.data.node_groups.get('glTF Material Output')
            if not group:
                group=bpy.data.node_groups.new('glTF Material Output','ShaderNodeTree')
                group.interface.new_socket(name='Occlusion',in_out='INPUT',socket_type='NodeSocketFloat')
            node=nodes.new('ShaderNodeGroup');node.node_tree=group;node.location=(-330,-430)
            links.new(tex.outputs['Color'],node.inputs['Occlusion'])
        elif channel=='height':
            # Height retained in .blend, not silently converted to millions of polygons.
            disp=nodes.new('ShaderNodeDisplacement');disp.inputs['Scale'].default_value=entry.get('height_scale_m',.01)
            disp.label='Height: Blender only; bake to low-poly normals for glTF'
            links.new(tex.outputs['Color'],disp.inputs['Height']);links.new(disp.outputs['Displacement'],nodes.get('Material Output').inputs['Displacement'])
    if 'alpha' in entry['maps']:m.surface_render_method='DITHERED'
    return m


def face_axes(obj,face):
    normal=(obj.matrix_world.to_3x3().inverted_safe().transposed() @ face.normal).normalized()
    seed=Vector((0,1,0)) if abs(normal.x)>.9 else Vector((1,0,0))
    u=(seed-normal*seed.dot(normal)).normalized();v=normal.cross(u).normalized()
    return u,v


def apply_physical_uv(obj):
    if obj.type!='MESH' or not obj.data.polygons:return
    bpy.context.view_layer.update();mesh=obj.data
    uv=mesh.uv_layers.active or mesh.uv_layers.new(name='UVMap')
    scale=bpy.context.scene.unit_settings.scale_length
    for f in mesh.polygons:
        m=mesh.materials[f.material_index] if f.material_index<len(mesh.materials) else None
        if not m or not m.get('tile_meters'):continue
        if m.get('branch_card_uv'):
            for i,li in enumerate(f.loop_indices):uv.data[li].uv=[(0,0),(1,0),(1,1),(0,1)][i%4]
            continue
        w=float(m.get('physical_width_m',m['tile_meters']));h=float(m.get('physical_height_m',w))
        if w<=0 or h<=0:raise ValueError('Invalid material dimensions')
        u,v=face_axes(obj,f)
        for li in f.loop_indices:
            p=obj.matrix_world @ mesh.vertices[mesh.loops[li].vertex_index].co
            uv.data[li].uv=(p.dot(u)*scale/w,p.dot(v)*scale/h)
    obj['asset_forge_uv']='physical_meters';mesh.update()


def validate_scene(pack):
    errors=[];warnings=[];used=set();meshes=0;faces=0;checked=0
    entries={e.get('library_id',e['id'])+'@'+str(e.get('version',1)):e for e in pack.get('materials',[]) if e.get('library_id')}
    bpy.context.view_layer.update();scale=bpy.context.scene.unit_settings.scale_length
    for obj in bpy.context.scene.objects:
        if obj.type!='MESH':continue
        meshes+=1;faces+=len(obj.data.polygons)
        model_key=obj.get('asset_forge_model')
        if model_key:
            expected={m['id']+'@'+str(m['version']) for m in pack.get('models',[])}
            if model_key not in expected:errors.append('Unpinned library model: '+model_key)
            else:used.add(model_key)
            terrain=bpy.data.objects.get('Source elevation terrain');anchor=obj.get('asset_forge_anchor')
            if terrain and anchor:
                inv=terrain.matrix_world.inverted_safe();origin=inv@Vector((anchor[0],anchor[1],anchor[2]+1000))
                hit,point,_,_=terrain.ray_cast(origin,(inv.to_3x3()@Vector((0,0,-1))).normalized())
                if not hit or abs((terrain.matrix_world@point).z-anchor[2])>.04:errors.append('Library model ground-contact mismatch: '+obj.name)
        if any(not math.isfinite(x) for v in obj.data.vertices for x in (obj.matrix_world @ v.co)):errors.append('Nonfinite geometry: '+obj.name)
        uv=obj.data.uv_layers.active
        for f in obj.data.polygons:
            m=obj.data.materials[f.material_index] if f.material_index<len(obj.data.materials) else None
            if not m:continue
            key=m.get('asset_forge_resource');entry=entries.get(key)
            if not entry:continue
            used.add(key)
            if not uv:errors.append('Missing UVs: '+obj.name);break
            w=entry['physical_width_m'];h=entry['physical_height_m']
            indices=list(f.loop_indices)
            # Edge distance in UV meters must agree with actual planar face distance.
            for li,lj in zip(indices,indices[1:]+indices[:1]):
                a=obj.matrix_world @ obj.data.vertices[obj.data.loops[li].vertex_index].co
                b=obj.matrix_world @ obj.data.vertices[obj.data.loops[lj].vertex_index].co
                real=(b-a).length*scale;delta=uv.data[lj].uv-uv.data[li].uv
                mapped=math.hypot(delta.x*w,delta.y*h)
                if not math.isfinite(mapped):errors.append('Nonfinite UV: '+obj.name);break
                if real>1e-5 and abs(mapped-real)/real>.025:errors.append('Material scale mismatch: '+obj.name);break
                checked+=1
    for key in used:
        mats=[m for m in bpy.data.materials if m.get('asset_forge_resource')==key]
        for m in mats:
            if key not in entries:continue
            entry=entries[key];found={}
            for node in m.node_tree.nodes:
                ch=node.get('asset_forge_channel')
                if node.type=='TEX_IMAGE' and ch:
                    im=node.image
                    if not im or min(im.size)<=0:errors.append('Image decode failed: '+key+'/'+ch);continue
                    found[ch]=node
                    if ch in entry['maps']:
                        expected=entry['maps'][ch]
                        if expected.get('width') and tuple(im.size)!=(expected['width'],expected['height']):errors.append('Image dimensions changed: '+key+'/'+ch)
                    if im.colorspace_settings.name!=('sRGB' if ch=='baseColor' else 'Non-Color'):errors.append('Incorrect color space: '+ch)
                    if not node.outputs['Color'].is_linked:errors.append('Unconnected map: '+ch)
                    sockets={'baseColor':'Base Color','roughness':'Roughness','metallic':'Metallic','alpha':'Alpha'}
                    if ch in sockets and not any(link.to_node.type=='BSDF_PRINCIPLED' and link.to_socket.name==sockets[ch] for link in node.outputs['Color'].links):errors.append('Incorrect PBR connection: '+ch)
                    if ch=='normal':
                        normal_nodes=[link.to_node for link in node.outputs['Color'].links if link.to_node.type=='NORMAL_MAP' and link.to_socket.name=='Color']
                        if not any(n.space=='TANGENT' and any(link.to_node.type=='BSDF_PRINCIPLED' and link.to_socket.name=='Normal' for link in n.outputs['Normal'].links) for n in normal_nodes):errors.append('Incorrect PBR connection: normal')
                    expected_path=entry['maps'].get(ch,{}).get('path')
                    if expected_path and Path(bpy.path.abspath(im.filepath)).resolve()!=Path(expected_path).resolve():errors.append('Image path differs from pinned resource: '+ch)

            for ch in ['baseColor','roughness','normal']:
                if ch not in found:errors.append('Missing PBR node: '+key+'/'+ch)
    if not meshes or not faces:errors.append('No mesh faces')
    unused=set(entries)-used
    if unused:warnings.append('Planned resources not tracked as used: '+', '.join(sorted(unused)))
    return {'schema':'asset-forge-library-qa-v1','passed':not errors,'errors':sorted(set(errors))[:50],'warnings':warnings,'used_resources':sorted(used),'meshes':meshes,'faces':faces,'uv_edges_checked':checked,'scope':'Blender image decode, tracked node connections, finite geometry and physical UV scale. No automatic aesthetic approval. Height retained in Blender; displacement is not a glTF channel.'}


if __name__=='__main__':
    import sys
    args=sys.argv[sys.argv.index('--')+1:]
    recipe=json.loads(Path(args[0]).read_text(encoding='utf-8'))
    bpy.ops.wm.open_mainfile(filepath=recipe['blend'])
    pack=json.loads(Path(recipe['pack']).read_text(encoding='utf-8'))
    report=validate_scene(pack)
    Path(recipe['report']).write_text(json.dumps(report,indent=2),encoding='utf-8')
    print('ASSET_FORGE_LIBRARY_QA '+str(report['passed']),flush=True)
