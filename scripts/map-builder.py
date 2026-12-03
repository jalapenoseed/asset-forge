import bpy,json,sys,math,statistics
from pathlib import Path
from mathutils import Vector
from mathutils.geometry import tessellate_polygon
sys.path.insert(0,str(Path(__file__).parent))
from map_detail import Details
r=json.loads(Path(sys.argv[sys.argv.index('--')+1]).read_text())
d=json.loads(Path(r['source']).read_text())
bpy.ops.wm.read_factory_settings(use_empty=True)
scene=bpy.context.scene;scene.unit_settings.system='METRIC'
n=d['elevation']['size'];grid=d['elevation']['grid'];datum=d['elevation']['datum'];w=d['width'];depth=d['depth']
def height(x,y):
    u=max(0,min(n-1.000001,(x/w+.5)*(n-1)));v=max(0,min(n-1.000001,(y/depth+.5)*(n-1)))
    i=int(u);k=int(v);fx=u-i;fy=v-k
    def h(a,b):return grid[b*n+a]-datum
    return h(i,k)*(1-fx)+h(i+1,k)*(fx-fy)+h(i+1,k+1)*fy if fx>=fy else h(i,k)*(1-fy)+h(i+1,k+1)*fx+h(i,k+1)*(fy-fx)
def material(name,color):
    m=bpy.data.materials.new(name);m.use_nodes=True;c=[int(color[i:i+2],16)/255 for i in (1,3,5)]
    c=[v/12.92 if v<=.04045 else ((v+.055)/1.055)**2.4 for v in c]
    m.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value=(*c,1)
    m.node_tree.nodes['Principled BSDF'].inputs['Roughness'].default_value=.8
    return m
grass=material('Preview terrain','#78815A');road=material('Road asphalt','#494D4E');gravel=material('Paths and gravel','#A18A65');wall=material('Generic building shells','#B6A68B');roof=material('Generic roof','#645D54');water=material('Mapped water','#3D777C');yard=material('Inferred yard','#909763')
collections={}
def mesh(name,verts,faces,mat,group):
    col=collections.get(group)
    if not col:col=bpy.data.collections.new(group);scene.collection.children.link(col);collections[group]=col
    data=bpy.data.meshes.new(name);data.from_pydata(verts,[],faces);data.update()
    obj=bpy.data.objects.new(name,data);col.objects.link(obj);data.materials.append(mat)
    if 'details' in globals():details.uv(obj)
    return obj
def faces_for(p,z):
    vectors=[Vector((x,y,z)) for x,y in p]
    # tessellation handles concave outlines.
    triangles=tessellate_polygon([vectors])
    lookup={tuple(v):i for i,v in enumerate(vectors)}
    return [tuple(v if isinstance(v,int) else lookup[tuple(v)] for v in tri) for tri in triangles]
def in_ring(x,y,p):
    inside=False
    for i,a in enumerate(p):
        b=p[i-1]
        if (a[1]>y)!=(b[1]>y) and x<(b[0]-a[0])*(y-a[1])/(b[1]-a[1])+a[0]:inside=not inside
    return inside
details=Details(d,r,height,mesh)
grass=details.materials.get('ground',grass);road=details.materials.get('asphalt',road);gravel=details.materials.get('gravel',gravel);wall=details.materials.get('wall',wall);roof=details.materials.get('roof',roof);yard=grass
print('ASSET_FORGE_PROGRESS Building real elevation terrain with PBR surfaces',flush=True)
verts=[(-w/2+x*w/(n-1),-depth/2+y*depth/(n-1),grid[y*n+x]-datum) for y in range(n) for x in range(n)]
for lake in d['waters']:
    p=lake['p'];level=statistics.median(height(*v) for v in p);lake['preview_level']=level
    minx=min(v[0] for v in p);maxx=max(v[0] for v in p);miny=min(v[1] for v in p);maxy=max(v[1] for v in p)
    for i,(x,y,z) in enumerate(verts):
        if minx<=x<=maxx and miny<=y<=maxy and in_ring(x,y,p):verts[i]=(x,y,min(z,level-.4))
faces=[triangle for y in range(n-1) for x in range(n-1) for triangle in [(y*n+x,y*n+x+1,(y+1)*n+x+1),(y*n+x,(y+1)*n+x+1,(y+1)*n+x)]]
terrain=mesh('Source elevation terrain',verts,faces,grass,'Terrain');terrain['elevation_datum_m']=datum
if d.get('procedural'):
    # Assign materials on the actual elevation mesh; raised overlay patches clip roads.
    r['terrainSurfaceAssigned']=True
    for layer in d.get('landcover',[]):
        role='gravel' if layer['kind']=='bare_rock' else 'forest' if layer['kind'] in ('wood','forest') else 'ground'
        mat=details.materials.get(role,grass)
        if mat.name not in terrain.data.materials:terrain.data.materials.append(mat)
        slot=terrain.data.materials.find(mat.name)
        for polygon in terrain.data.polygons:
            if in_ring(polygon.center.x,polygon.center.y,layer['p']):polygon.material_index=slot
print('ASSET_FORGE_PROGRESS Placing mapped buildings',flush=True)
for b in d['buildings']:
    p=b['p']
    if len(p)<3:continue
    if sum(p[i][0]*p[(i+1)%len(p)][1]-p[(i+1)%len(p)][0]*p[i][1] for i in range(len(p)))<0:p=list(reversed(p));b['p']=p
    base=max(height(*v) for v in p);top=base+b['height'];count=len(p)
    verts=[(x,y,height(x,y)-.1) for x,y in p]+[(x,y,top) for x,y in p]
    sides=[(i,(i+1)%count,(i+1)%count+count,i+count) for i in range(count)]
    o=mesh(b['id']+' '+b['name'],verts,sides,details.choose('wall',b['id'],wall),'Building footprints')
    o['source_id']=b['id'];o['height_source']=b['heightSource']
    if not details.roof(b,top):mesh(b['id']+' flat roof',[(x,y,top) for x,y in p],faces_for(p,top),details.choose('roof',b['id'],roof),'Building footprints')
    details.facade(b,base,top)
    if d['options'].get('yards') and b['kind'] in ('house','detached','residential','yes'):
        minx=min(v[0] for v in p)-4;maxx=max(v[0] for v in p)+4;miny=min(v[1] for v in p)-4;maxy=max(v[1] for v in p)+4
        ring=[(minx,miny),(maxx,miny),(maxx,maxy),(minx,maxy)]
        o=mesh(b['id']+' inferred yard',[(x,y,height(x,y)+.015) for x,y in ring],[(0,1,2,3)],yard,'Inferred yards');o['inferred']=True
print('ASSET_FORGE_PROGRESS Building terrain-following roads and water',flush=True)
for line in d['roads']:
    details.markings(line)
    if line.get('bridge') or line.get('tunnel'):continue
    vs=[];fs=[]
    for a,b in line['segments']:
        dx=b[0]-a[0];dy=b[1]-a[1];length=math.hypot(dx,dy)
        if length<.01:continue
        steps=max(1,math.ceil(length/min(20,w/(n-1)*.5,depth/(n-1)*.5))); nx=-dy/length*line['width']/2;ny=dx/length*line['width']/2
        start=len(vs)
        for i in range(steps+1):
            x=a[0]+dx*i/steps;y=a[1]+dy*i/steps
            for sign in (-1,1):
                vx=x+sign*nx;vy=y+sign*ny;vs.append((vx,vy,height(vx,vy)+.12))
        fs.extend((start+i*2,start+i*2+1,start+i*2+3,start+i*2+2) for i in range(steps))
    if vs:
        m=water if line['kind']=='waterway' else gravel if line['kind'] in ('path','footway','track','steps','cycleway') or line.get('surface') in ('gravel','unpaved','dirt') else road
        if m==road:m=details.choose('asphalt',line['id'],m)
        elif m==gravel:m=details.choose('gravel',line['id'],m)
        o=mesh(line['id']+' '+line['name'],vs,fs,m,'Waterways' if line['kind']=='waterway' else 'Roads');o['source_id']=line['id']
for lake in d['waters']:
    p=lake['p'];z=lake['preview_level']+.02
    mesh(lake['id']+' '+lake['name'],[(x,y,z) for x,y in p],faces_for(p,z),water,'Water polygons')
print('ASSET_FORGE_PROGRESS Adding mapped land cover and budgeted vegetation',flush=True)
details.land(in_ring)
from environment_blender import add_ground_detail,apply_lighting
details.ground_report=add_ground_detail(details,in_ring);details.finish()
scene['source_place']=d['place'];scene['source_bounds']=str(d['bbox']);scene['attribution']=json.dumps(d['sources'])
notes=bpy.data.texts.new('GEOGRAPHIC SOURCES AND LIMITATIONS');notes.write(json.dumps(d['sources'],indent=2)+'\nDetailed PBR materials; inferred untagged facade, roof and vegetation appearance; missing heights, widths, yards and water levels are approximations. See map-build-report.json and material-pack.json. Bridge and tunnel structure geometry deferred. No runtime navigation.')
sun=bpy.data.lights.new('Sun','SUN');sun.energy=3;o=bpy.data.objects.new('Sun',sun);scene.collection.objects.link(o);o.rotation_euler=(.5,-.5,-.7)
scene.world=bpy.data.worlds.new('Daylight world');scene.world.use_nodes=True;scene.world.node_tree.nodes['Background'].inputs[0].default_value=(.18,.23,.3,1);scene.world.node_tree.nodes['Background'].inputs[1].default_value=.6
scene.render.engine='BLENDER_EEVEE_NEXT';scene.view_settings.view_transform='AgX'
if r.get('environment'):apply_lighting(r['environment'],Path(r['source']).parent)
print('ASSET_FORGE_PROGRESS Saving packed-texture Blender source and exporting GLB',flush=True)
# A separate save path avoids Blender overwrite/backup rename failures on Windows.
target=Path(r['blend']);temp=target.with_name(target.stem+'.working.blend')
if temp.exists():temp.unlink()
bpy.ops.wm.save_as_mainfile(filepath=str(temp),check_existing=False)
bpy.ops.export_scene.gltf(filepath=r['glb'],export_format='GLB',export_extras=True,export_cameras=False,export_lights=False)
import shutil
shutil.copyfile(temp,target);temp.unlink()
print('ASSET_FORGE_EXPORT_OK geographic map',flush=True)
