"""Technical resource acceptance. Never execute source Blender files or scripts."""
import bpy,sys,json,math
from pathlib import Path
sys.path.insert(0,str(Path(__file__).parent))
from library_blender import build_material,apply_physical_uv,validate_scene
from mathutils import Vector
r=json.loads(Path(sys.argv[sys.argv.index('--')+1]).read_text(encoding='utf-8'))
results=[]
for entry in r['resources']:
    result={'id':entry['id'],'version':entry['version'],'passed':False}
    try:
        bpy.ops.wm.read_factory_settings(use_empty=True)
        bpy.context.scene.unit_settings.system='METRIC'
        if entry['kind']=='Materials':
            entry['library_id']=entry['id']
            mat=build_material(entry)
            bpy.ops.mesh.primitive_plane_add(size=8)
            o=bpy.context.object;o.data.materials.append(mat);apply_physical_uv(o)
            qa=validate_scene({'materials':[entry]})
            if not qa['passed']:raise ValueError('; '.join(qa['errors']))
            result.update(uv_edges_checked=qa['uv_edges_checked'],maps=len(entry['maps']))
        else:
            bpy.ops.import_scene.gltf(filepath=entry['files'][entry['entrypoint']]['path'])
            meshes=[o for o in bpy.context.scene.objects if o.type=='MESH']
            if not meshes:raise ValueError('No mesh imported')
            tris=sum(sum(max(0,len(p.vertices)-2) for p in o.data.polygons) for o in meshes)
            if not 0<tris<=500000:raise ValueError('Triangle budget exceeded or empty mesh')
            points=[o.matrix_world@v.co for o in meshes for v in o.data.vertices]
            if not all(math.isfinite(c) for p in points for c in p):raise ValueError('Nonfinite model coordinates')
            bounds=[max(p[i] for p in points)-min(p[i] for p in points) for i in range(3)]
            if max(bounds)>100 or min(bounds)<=0:raise ValueError('Implausible model bounds')
            for o in meshes:
                if o.data.materials and not o.data.uv_layers:raise ValueError('Textured mesh lacks UVs')
            for im in bpy.data.images:
                if im.type=='IMAGE' and min(im.size)<=0:raise ValueError('Model image decode failed')
            result.update(triangles=tris,dimensions_m=bounds,meshes=len(meshes))
        result['passed']=True
    except Exception as e:result['error']=str(e)
    results.append(result)
Path(r['report']).write_text(json.dumps({'results':results},indent=2),encoding='utf-8')
