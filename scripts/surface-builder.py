"""Deterministic, meter-scaled Pagosa landscape kit. Blender 4.4, no external dependencies."""
import bpy, math, json, sys
from pathlib import Path
from mathutils import Vector
out=Path(json.loads(Path(sys.argv[sys.argv.index('--')+1]).read_text())['output']);out.mkdir(parents=True,exist_ok=True)
bpy.ops.object.select_all(action='SELECT');bpy.ops.object.delete(use_global=False)
bpy.context.scene.unit_settings.system='METRIC';bpy.context.scene.unit_settings.scale_length=1
colors={'asphalt':'494d4e','gravel':'9c8b70','grass':'84925a','dry':'aaa078','water':'3d777c','white':'e4dfc8','yellow':'d6ad48','concrete':'a4a399','wood':'80654b','steel':'a1a8a7','rock':'827965'}
mats={}
for name,value in colors.items():
 m=bpy.data.materials.new(name);m.use_nodes=True
 rgb=[int(value[i:i+2],16)/255 for i in (0,2,4)];linear=[((v+.055)/1.055)**2.4 if v>.04045 else v/12.92 for v in rgb]
 m.diffuse_color=(*linear,1);bs=m.node_tree.nodes.get('Principled BSDF');bs.inputs['Base Color'].default_value=(*linear,1);bs.inputs['Roughness'].default_value=.28 if name=='water' else .85;bs.inputs['Metallic'].default_value=.65 if name=='steel' else 0;mats[name]=m
objects=[]
def box(name,x,y,z,sx,sy,sz,mat):
 bpy.ops.mesh.primitive_cube_add(size=1,location=(x,y,z+sz/2));o=bpy.context.object;o.name=name;o.dimensions=(sx,sy,sz);bpy.ops.object.transform_apply(location=False,rotation=False,scale=True);o.data.materials.append(mats[mat]);objects.append(o);return o
def strip(name,points,width,mat,z=.12):
 v=[];f=[]
 for i,p in enumerate(points):
  a=points[max(0,i-1)];b=points[min(len(points)-1,i+1)];dx=b[0]-a[0];dy=b[1]-a[1];d=math.hypot(dx,dy) or 1
  v.extend([(p[0]-dy/d*width/2,p[1]+dx/d*width/2,z),(p[0]+dy/d*width/2,p[1]-dx/d*width/2,z)])
  if i:f.append((2*i-2,2*i-1,2*i+1,2*i))
 mesh=bpy.data.meshes.new(name);mesh.from_pydata(v,[],f);mesh.update();o=bpy.data.objects.new(name,mesh);bpy.context.collection.objects.link(o);o.data.materials.append(mats[mat]);objects.append(o)
def road(width=7,shoulder=1,lanes=2,detail=1):
 box('gravel shoulder',0,0,0,width+shoulder*2,20,.1,'gravel');box('asphalt',0,0,.1,width,20,.06,'asphalt')
 if detail:
  for x in [-.16,.16]:box('yellow centerline',x,0,.161,.10,20,.012,'yellow')
  for x in [-width/2+.22,width/2-.22]:box('white edge',x,0,.161,.12,20,.012,'white')
  if lanes>2:
   for x in [-width/4,width/4]:
    for y in [-8,0,8]:box('lane dash',x,y,.161,.12,3,.012,'white')
ids=['road_two_lane','highway_two_lane','highway_four_lane','intersection_t','road_curve','gravel_track','gravel_shoulder','sidewalk','curb','driveway','yard_grass','yard_dry','fence','water_tile','shore_bank','guardrail','culvert','garden_path']
def model(kind,level):
 d={'Hero':2,'Game':1,'Background':0}[level]
 if kind=='road_two_lane':road(7,.7,2,d)
 elif kind=='highway_two_lane':road(7,1.8,2,d)
 elif kind=='highway_four_lane':road(14,2,4,d)
 elif kind=='intersection_t':
  box('junction shoulder',0,0,0,20,9,.1,'gravel');box('junction asphalt',0,0,.1,20,7,.06,'asphalt');box('branch',0,-5,.11,7,10,.06,'asphalt')
 elif kind=='road_curve':
  pts=[(12*math.cos(i*math.pi/2/(8+8*d)),12*math.sin(i*math.pi/2/(8+8*d))) for i in range(9+8*d)];strip('bend shoulder',pts,9,'gravel',.08);strip('bend asphalt',pts,7,'asphalt',.16)
  if d:strip('bend centerline',pts,.12,'yellow',.175)
 elif kind=='gravel_track':box('track',0,0,0,3.5,20,.1,'gravel')
 elif kind=='gravel_shoulder':box('shoulder',0,0,0,1.8,20,.1,'gravel')
 elif kind=='sidewalk':
  box('walkway',0,0,0,1.8,10,.15,'concrete')
  if d:
   for y in [-4,-2,0,2,4]:box('expansion joint',0,y,.15,1.8,.025,.003,'rock')
 elif kind=='curb':box('curb',0,0,0,.18,5,.18,'concrete')
 elif kind=='driveway':box('driveway',0,0,0,3.2,12,.09,'gravel')
 elif kind in ['yard_grass','yard_dry']:
  box('yard ground',0,0,0,10,10,.04,'grass' if kind=='yard_grass' else 'dry')
  if d:
   for i in range(12 if d==2 else 4):box('grass tuft',-4+(i*2.73)%8,-4+(i*3.91)%8,.04,.06,.07,.12+(i%3)*.05,'grass')
 elif kind=='fence':
  for x in [-2,0,2]:box('fence post',x,0,0,.12,.12,1.15,'wood')
  for z in [.42,.9]:box('fence rail',0,0,z,4.2,.08,.1,'wood')
 elif kind=='water_tile':box('level water',0,0,0,20,20,.02,'water')
 elif kind=='shore_bank':
  strip('bank',[(-5,-1),(5,-1)],4,'gravel',.03)
  if d:
   for i in range(6*d):
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=1 if d==1 else 2,radius=.18+(i%3)*.05,location=(-4.5+i*9/(6*d),-.3+(i%3)*.4,.1));o=bpy.context.object;o.name='shore stone';o.scale.z=.6;o.data.materials.append(mats['rock']);objects.append(o)
 elif kind=='guardrail':
  for x in [-2.5,0,2.5]:box('rail support',x,0,0,.08,.08,.8,'steel')
  box('rail beam',0,0,.65,6,.09,.24,'steel')
 elif kind=='culvert':
  n=12 if d==0 else 24 if d==1 else 40;v=[];f=[]
  for y,r in [(-2,.7),(2,.7),(-2,.58),(2,.58)]:v.extend([(r*math.cos(i*2*math.pi/n),y,.7+r*math.sin(i*2*math.pi/n)) for i in range(n)])
  for i in range(n):
   k=(i+1)%n;f.extend([(i,k,n+k,n+i),(2*n+i,3*n+i,3*n+k,2*n+k),(i,2*n+i,2*n+k,k),(n+i,n+k,3*n+k,3*n+i)])
  mesh=bpy.data.meshes.new('open culvert');mesh.from_pydata(v,[],f);mesh.update();o=bpy.data.objects.new('open culvert',mesh);bpy.context.collection.objects.link(o);o.data.materials.append(mats['concrete']);objects.append(o)
 elif kind=='garden_path':box('footpath',0,0,0,1.1,8,.04,'gravel')
manifest={'schema':'pagosa-landscape-kit-v1','units':'meters','up':'Y (GLB), Z (Blender)','origin':'ground plane; road kit lengths 20 m','materials':colors,'assets':[],'validation':{'failed':0,'checks':['finite mesh vertices','positive triangle counts','detail budgets','standalone GLB integrity checked by worker']}}
preview=[]
for number,kind in enumerate(ids):
 a={'id':kind,'lods':{},'triangles':{},'bounds':{}}
 for level in ['Hero','Game','Background']:
  objects=[];model(kind,level);bpy.ops.object.select_all(action='DESELECT')
  for o in objects:o.select_set(True)
  tri=0;points=[]
  for o in objects:
   o.data.calc_loop_triangles();tri+=len(o.data.loop_triangles);points.extend([o.matrix_world@v.co for v in o.data.vertices])
  assert 0<tri<20000 and all(math.isfinite(c) for p in points for c in p)
  a['triangles'][level]=tri;a['bounds'][level]={'min':[min(p[k] for p in points) for k in range(3)],'max':[max(p[k] for p in points) for k in range(3)]}
  filename=kind+'_'+level+'.glb';bpy.ops.export_scene.gltf(filepath=str(out/filename),export_format='GLB',use_selection=True,export_yup=True);a['lods'][level]=filename
  if level=='Game':
   for o in objects:o.location.x+=(number%6)*28;o.location.y+=(number//6)*28;preview.append(o)
  else:
   for o in objects:bpy.data.objects.remove(o,do_unlink=True)
 manifest['assets'].append(a);print('ASSET_FORGE_PROGRESS '+kind+' exported at three levels',flush=True)
bpy.ops.object.select_all(action='SELECT');bpy.ops.export_scene.gltf(filepath=str(out/'Pagosa_Landscape_Preview.glb'),export_format='GLB',use_selection=True)
bpy.ops.wm.save_as_mainfile(filepath=str(out/'Pagosa_Landscape_Library.blend'))
(out/'surface_manifest.json').write_text(json.dumps(manifest,indent=2));print('ASSET_FORGE_EXPORT_OK',flush=True)
