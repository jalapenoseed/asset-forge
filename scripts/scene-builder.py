import bpy, json, math, random, sys
from pathlib import Path
from mathutils import Vector, Matrix

args=sys.argv[sys.argv.index('--')+1:]
config=json.loads(Path(args[0]).read_text(encoding='utf-8'))
stage=int(args[1])
out=Path(config['output_blend'])
if stage==0:
    bpy.ops.wm.read_factory_settings(use_empty=True)
else:
    bpy.ops.wm.open_mainfile(filepath=str(out))
scene=bpy.context.scene
scene.unit_settings.system='METRIC'
scene.render.engine='BLENDER_EEVEE_NEXT'
bpy.context.preferences.filepaths.save_version=0
random.seed(int(config.get('seed',1935))+stage)
COL=None

def group(name):
    global COL
    COL=bpy.data.collections.get(name)
    if not COL:
        COL=bpy.data.collections.new(name)
        scene.collection.children.link(COL)

def mat(name,color,metal=0,rough=.78):
    m=bpy.data.materials.get(name)
    if m:return m
    m=bpy.data.materials.new(name);m.use_nodes=True
    c=color.lstrip('#')
    values=[int(c[i:i+2],16)/255 for i in (0,2,4)]
    linear=[v/12.92 if v<=.04045 else ((v+.055)/1.055)**2.4 for v in values]
    p=m.node_tree.nodes.get('Principled BSDF')
    p.inputs['Base Color'].default_value=(*linear,1)
    p.inputs['Metallic'].default_value=metal
    p.inputs['Roughness'].default_value=rough
    m.diffuse_color=(*linear,1)
    return m

grass=mat('Mown grass','#78815A')
wood=mat('Aged timber','#827465')
cream=mat('Warm cream','#D8CEB6')
earth=mat('Dry earth','#A18A65')
iron=mat('Oiled iron','#353B39',.8,.48)
steel=mat('Dull galvanized steel','#8A9190',.85,.65)
straw=mat('Harvest straw','#C3A46B')
leaf=mat('Pasture foliage','#465B3D')
stone=mat('Foundation limestone','#999487')
brick=mat('Weathered brick','#A56850')
water=mat('Creek water','#526D68',.1,.25)

def register(obj,name,material):
    obj.name=name
    for c in list(obj.users_collection):c.objects.unlink(obj)
    COL.objects.link(obj)
    if material:obj.data.materials.append(material)
    return obj

def box(name,loc,size,material,rot=0):
    verts=[(-.5,-.5,-.5),(.5,-.5,-.5),(.5,.5,-.5),(-.5,.5,-.5),(-.5,-.5,.5),(.5,-.5,.5),(.5,.5,.5),(-.5,.5,.5)]
    faces=[(0,3,2,1),(4,5,6,7),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7)]
    o=mesh(name,verts,faces,material);o.location=loc
    o.scale=size;o.rotation_euler.z=rot
    return o

def cyl(name,loc,radius,depth,material,axis='Z',vertices=12):
    verts=[(radius*math.cos(i*2*math.pi/vertices),radius*math.sin(i*2*math.pi/vertices),z) for z in (-depth/2,depth/2) for i in range(vertices)]
    faces=[tuple(reversed(range(vertices))),tuple(range(vertices,vertices*2))]
    faces.extend((i,(i+1)%vertices,(i+1)%vertices+vertices,i+vertices) for i in range(vertices))
    o=mesh(name,verts,faces,material);o.location=loc
    if axis=='X':o.rotation_euler.y=math.pi/2
    elif axis=='Y':o.rotation_euler.x=math.pi/2
    return o

def beam(name,a,b,radius,material):
    a,b=Vector(a),Vector(b)
    o=cyl(name,(a+b)/2,radius,(b-a).length,material)
    o.rotation_euler=(b-a).to_track_quat('Z','Y').to_euler()
    return o

def mesh(name,verts,faces,material):
    m=bpy.data.meshes.new(name);m.from_pydata(verts,[],faces);m.update()
    o=bpy.data.objects.new(name,m);COL.objects.link(o)
    if material:m.materials.append(material)
    return o

def label(name,text,loc,size,material):
    data=bpy.data.curves.new(name,'FONT');data.body=text;data.size=size;data.align_x='CENTER';data.extrude=.01
    o=bpy.data.objects.new(name,data);COL.objects.link(o);o.location=loc;o.rotation_euler.x=math.pi/2
    data.materials.append(material)

def table(name,x,y,z,width=2,depth=.9):
    box(name+' top',(x,y,z+.8),(width,depth,.09),wood)
    for dx in (-width*.4,width*.4):
        for dy in (-depth*.35,depth*.35):
            box(name+' leg',(x+dx,y+dy,z+.4),(.08,.08,.8),wood)

def chair(name,x,y,z):
    box(name+' seat',(x,y,z+.45),(.5,.5,.07),wood)
    box(name+' back',(x,y+.22,z+.75),(.5,.07,.5),wood)
    for dx in (-.2,.2):
        for dy in (-.2,.2):box(name+' leg',(x+dx,y+dy,z+.23),(.06,.06,.45),wood)

def bed(name,x,y,z):
    box(name+' frame',(x,y,z+.32),(1.35,2.05,.22),wood)
    box(name+' mattress',(x,y,z+.5),(1.3,1.98,.16),cream)
    box(name+' pillow',(x,y+.6,z+.63),(.8,.45,.16),cream)

def path_strip(name,points,width,material,z=.045):
    for i in range(len(points)-1):
        a=Vector((points[i][0],points[i][1],z));b=Vector((points[i+1][0],points[i+1][1],z))
        d=b-a;o=box(name,(a+b)/2,(d.length,width,.05),material,math.atan2(d.y,d.x))

def fence(name,x,y,width,depth):
    for a,b in [((x-width/2,y-depth/2),(x+width/2,y-depth/2)),((x+width/2,y-depth/2),(x+width/2,y+depth/2)),((x+width/2,y+depth/2),(x-width/2,y+depth/2)),((x-width/2,y+depth/2),(x-width/2,y-depth/2))]:
        a,b=Vector((*a,0)),Vector((*b,0));n=max(2,int((b-a).length/2.5))
        for i in range(n+1):
            p=a+(b-a)*i/n;box(name+' post',(p.x,p.y,.65),(.13,.13,1.3),wood)
        for h in (.5,.95):beam(name+' rail',a+Vector((0,0,h)),b+Vector((0,0,h)),.045,wood)

def tree(name,x,y,height=7):
    cyl(name+' trunk',(x,y,height*.28),height*.045,height*.56,wood)
    crown=bpy.data.meshes.get('Shared foliage crown')
    if crown is None:
        bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=1,radius=1)
        temp=bpy.context.object;crown=temp.data;crown.name='Shared foliage crown'
        crown.materials.append(leaf);bpy.data.objects.remove(temp,do_unlink=True)
    for dx,dy,dz in [(-.8,0,.65),(.9,.5,.7),(0,-.7,.8)]:
        o=bpy.data.objects.new(name+' crown',crown);COL.objects.link(o)
        o.location=(x+dx,y+dy,height*dz);o.scale=(height*.27,)*3

def building(b):
    before=set(bpy.data.objects)
    name=b['name'];x,y=b['x'],b['y'];w,d,h=b['width'],b['depth'],b['height'];roof=b.get('roof',h*.45)
    group('Buildings | '+name)
    if b['kind']=='silo':
        cyl(name,(x,y,h/2),w/2,h,stone,vertices=24)
        bpy.ops.mesh.primitive_uv_sphere_add(segments=16,ring_count=8,radius=w/2,location=(x,y,h))
        o=register(bpy.context.object,name+' cap',steel);o.scale.z=.3
        return
    color=mat(name+' siding',b.get('color','#827465'))
    box(name+' foundation',(x,y,.12),(w+.3,d+.3,.24),stone)
    floors=max(1,int(b.get('floors',1)));door=min(w*.85,b.get('door',1.1));front=y-d/2
    # Open front entry; rear and side windows leave actual apertures.
    for side in (-1,1):
        span=(w-door)/2
        box(name+' front wall',(x+side*(door/2+span/2),front,h/2),(span,.22,h),color)
    door_h=min(h*.9,4.5 if b['kind']=='hangar' else 2.15)
    if h>door_h:box(name+' door lintel',(x,front,(h+door_h)/2),(door,.22,h-door_h),color)
    box(name+' rear lower',(x,y+d/2,.48),(w,.22,.96),color)
    if h>2.1:box(name+' rear upper',(x,y+d/2,(h+2.1)/2),(w,.22,h-2.1),color)
    for side in (-1,1):
        sx=x+side*w/2
        box(name+' side lower',(sx,y,.48),(.22,d,.96),color)
        if h>2.1:box(name+' side upper',(sx,y,(h+2.1)/2),(.22,d,h-2.1),color)
        segments=max(3,int(d/2))
        for i in range(segments+1):
            yy=y-d/2+d*i/segments
            box(name+' window pier',(sx,yy,1.55),(.24,.28,1.2),color)
        for i in range(segments):
            yy=y-d/2+d*(i+.5)/segments
            box(name+' sill',(sx,yy,1),(.35,d/segments-.3,.08),cream)
            box(name+' window bar',(sx,yy,1.55),(.25,.055,1.1),cream)
    # Separate roof pitches with overhang; attic gables retain timber construction.
    verts=[(x-w/2-.4,y-d/2-.4,h),(x+w/2+.4,y-d/2-.4,h),(x,y-d/2-.4,h+roof),(x-w/2-.4,y+d/2+.4,h),(x+w/2+.4,y+d/2+.4,h),(x,y+d/2+.4,h+roof)]
    mesh(name+' roof',verts,[(0,2,5,3),(2,1,4,5)],steel)
    mesh(name+' gables',[(x-w/2,front,h),(x+w/2,front,h),(x,front,h+roof),(x-w/2,y+d/2,h),(x+w/2,y+d/2,h),(x,y+d/2,h+roof)],[(0,1,2),(3,5,4)],color)
    for yy in (y-d*.4,y,y+d*.4):
        beam(name+' truss tie',(x-w*.47,yy,h-.12),(x+w*.47,yy,h-.12),.12,wood)
        beam(name+' rafter',(x-w*.47,yy,h),(x,yy,h+roof-.15),.11,wood)
        beam(name+' rafter',(x,yy,h+roof-.15),(x+w*.47,yy,h),.11,wood)
    if b['kind'] in ('house','cottage','office'):
        box(name+' porch',(x,front-1.25,.18),(w*.8,2.5,.3),wood)
        for dx in (-w*.36,w*.36):box(name+' porch post',(x+dx,front-2.3,1.5),(.16,.16,3),cream)
        box(name+' porch roof',(x,front-1.2,3),(w*.85,2.7,.15),steel)
        box(name+' chimney',(x+w*.3,y+d*.2,h+roof*.4),(.6,.6,roof+1),brick)
    if floors>1:
        fh=h/floors
        box(name+' upper floor',(x+w*.18,y,fh),(w*.64,d,.16),wood)
        steps=max(8,int(fh/.175))
        for i in range(steps):
            box(name+' stairs',(x-w*.33,y-d*.25+i*.28,(i+1)*fh/steps/2),(.95,.28,(i+1)*fh/steps),wood)
        if b.get('interior',True):bed(name+' upstairs bed',x+w*.23,y,fh+.15)
    if b.get('interior',True):
        if b['kind']=='hangar':
            table(name+' repair bench',x-w*.35,y+d*.3,0,4,1)
            for dx in (-w*.35,w*.35):
                box(name+' shelving',(x+dx,y+d*.2,1.4),(.6,d*.35,2.8),wood)
                for z in (.6,1.4,2.2):box(name+' shelf',(x+dx,y+d*.2,z),(.75,d*.4,.08),cream)
        elif b['kind']=='barn':
            for i in range(5):
                yy=y-d*.35+i*d*.16
                box(name+' stall partition',(x-w*.28,yy,.7),(w*.36,.1,1.4),wood)
                box(name+' hay stack',(x+w*.3,yy,.65),(2.2,1.5,1.3),straw)
            box(name+' hayloft',(x,y+d*.28,h*.55),(w,d*.35,.2),wood)
            path_strip(name+' bank ramp',[(x,y+d/2),(x,y+d/2+16)],5,stone,z=.15)
        elif b['kind']=='workshop':
            table(name+' vise bench',x-w*.25,y+d*.25,0,4,1)
            box(name+' forge',(x+w*.3,y+d*.2,.65),(1.3,1.3,1.3),brick)
            for i in range(6):box(name+' parts crate',(x+w*.2,y-d*.1+i*.45,.35),(.7,.4,.7),wood)
        else:
            table(name+' table',x,y,0,2,.9)
            for dx in (-.9,.9):chair(name+' chair',x+dx,y,0)
            box(name+' cupboard',(x+w*.35,y+d*.25,1),(.8,1.6,2),wood)
            cyl(name+' stove',(x-w*.35,y+d*.25,.5),.38,1,iron)
            if b['kind']!='office':bed(name+' bed',x+w*.2,y-d*.25,.1)
    label(name+' sign',name,(x,front-.2,min(h-.3,2.9)),min(.5,w/22),cream)
    heading=math.radians(b.get('heading',0))
    if heading:
        transform=Matrix.Translation((x,y,0)) @ Matrix.Rotation(heading,4,'Z') @ Matrix.Translation((-x,-y,0))
        for o in set(bpy.data.objects)-before:o.matrix_world=transform @ o.matrix_world

def biplane(a):
    group('Aircraft | '+a['name'])
    x,y=a['x'],a['y'];span=a.get('span',9.3);length=span*.74
    paint=mat(a['name']+' paint',a.get('color','#D7AB3F'),0,.4)
    box(a['name']+' fuselage',(x,y,1.25),(length*.68,.75,.8),paint)
    bpy.ops.mesh.primitive_uv_sphere_add(segments=16,ring_count=8,radius=1,location=(x-length*.36,y,1.35))
    o=register(bpy.context.object,a['name']+' cowling',steel);o.scale=(.6,.58,.58)
    for z in (1.1,2.65):
        box(a['name']+' fabric wing',(x-length*.08,y,z),(1.55,span,.14),paint)
        for dy in (-span*.32,span*.32):
            beam(a['name']+' interplane strut',(x-.5,y+dy,1.16),(x-.5,y+dy,2.58),.045,wood)
            beam(a['name']+' interplane brace',(x+.5,y+dy,1.16),(x+.5,y+dy,2.58),.045,wood)
            beam(a['name']+' flying wire',(x-.5,y+dy,1.16),(x+.5,y+dy,2.58),.012,iron)
        for i in range(-8,9):
            box(a['name']+' wing rib tape',(x-length*.08,y+span*i/18,z+.075),(1.5,.018,.008),cream)
    box(a['name']+' tailplane',(x+length*.38,y,1.5),(.9,span*.34,.09),paint)
    box(a['name']+' tail fin',(x+length*.38,y,1.95),(.9,.08,1),paint)
    for dy in (-1.05,1.05):
        cyl(a['name']+' main wheel',(x-length*.17,y+dy,.43),.43,.18,iron,'Y')
        beam(a['name']+' gear leg',(x-length*.1,y,1.15),(x-length*.17,y+dy,.43),.06,steel)
    cyl(a['name']+' tail wheel',(x+length*.39,y,.18),.18,.1,iron,'Y')
    box(a['name']+' propeller',(x-length*.49,y,1.4),(.1,.16,2.3),wood)
    cyl(a['name']+' cockpit coaming',(x+length*.1,y,1.67),.38,.12,iron)
    box(a['name']+' pilot seat',(x+length*.1,y,1.45),(.5,.5,.4),wood)

def prop(p):
    group('Props | '+p['name'])
    x,y=p['x'],p['y'];kind=p['kind']
    if kind in ('pickup','car','tractor','wagon'):
        w=1.75;l=3 if kind=='tractor' else 4.3
        box(p['name']+' chassis',(x,y,.75),(l,w,.3),iron)
        box(p['name']+' engine',(x-l*.28,y,1.2),(l*.34,w,.6),steel)
        if kind!='wagon':box(p['name']+' cab',(x+l*.1,y,1.6),(l*.3,w,1),mat('Vehicle burgundy','#713A35'))
        for dx in (-l*.33,l*.33):
            for dy in (-w*.55,w*.55):cyl(p['name']+' wheel',(x+dx,y+dy,.48),.48,.22,iron,'Y')
        if kind=='wagon':box(p['name']+' wagon bed',(x,y,1.1),(l,w,.15),wood)
    elif kind=='tent':
        mesh(p['name'],[(x-2,y-1.5,0),(x+2,y-1.5,0),(x,y-1.5,2.5),(x-2,y+1.5,0),(x+2,y+1.5,0),(x,y+1.5,2.5)],[(0,2,5,3),(2,1,4,5),(3,5,4)],mat('Canvas ivory','#D6C6A3'))
    elif kind=='fuel':
        for i in range(4):cyl(p['name'],(x+i*.8,y,.55),.3,1.1,steel)
    elif kind=='bench':table(p['name'],x,y,0,2.4,.6)
    elif kind=='hay':
        for i in range(5):box(p['name'],(x+i%3*1.8,y+i//3*1.2,.6),(1.6,1.1,1.2),straw)
    else:
        for i in range(4):box(p['name'],(x+i%2*.85,y+i//2*.85,.4),(.8,.8,.8),wood)

if stage==0:
    group('Terrain and creek')
    w,d=config['width'],config['depth']
    mesh('Rural terrain '+str(w)+' x '+str(d)+' m',[(-w/2,-d/2,-.03),(w/2,-d/2,-.03),(w/2,d/2,-.03),(-w/2,d/2,-.03)],[(0,1,2,3)],grass)
    cx=config.get('creek_x',-w*.38)
    points=[(cx+8*math.sin(i*.6),-d/2+i*d/24) for i in range(25)]
    path_strip('Willow Creek',points,4,water,z=.02)
    for y in (-170,-20,130,270):
        for dx in (-5,5):tree('Creekside tree',cx+dx,y,8)
    table('Timber creek bridge',cx,-80,-.6,7,2)
    for p in config.get('paths',[]):path_strip(p['name'],p['points'],p['width'],earth)
    for f in config.get('fields',[]):
        m=straw if f['kind']=='crop' else grass
        box(f['name'],(f['x'],f['y'],.02),(f['width'],f['depth'],.04),m)
        if f['kind']=='crop':
            for i in range(20):box(f['name']+' planted row',(f['x'],f['y']-f['depth']/2+(i+.5)*f['depth']/20,.08),(f['width'],.35,.12),leaf)
        if f['kind']=='pasture':fence(f['name']+' fence',f['x'],f['y'],f['width'],f['depth'])
elif stage==1:
    for b in config['buildings']:
        if b['kind'] not in ('hangar','office'):building(b)
elif stage==2:
    for b in config['buildings']:
        if b['kind'] in ('hangar','office'):building(b)
    for a in config.get('aircraft',[]):biplane(a)
    group('Airfield fittings')
    cyl('Windsock mast',(120,5,3),.06,6,steel)
    for i in range(6):cyl('Windsock segment',(120+i*.4,5,6),.25-i*.028,.4,cream if i%2 else brick,'X')
    for x in (-250,330):
        for y in (100,160):box('Grass field edge marker',(x,y,.3),(.6,.6,.6),cream)
elif stage==3:
    for p in config.get('props',[]):prop(p)
    group('Orchard and hedgerows')
    for grove in config.get('groves',[]):
        count=min(120,int(grove['count']));cols=max(2,int(math.sqrt(count)))
        for i in range(count):
            x=grove['x']-grove['width']/2+(i%cols+.5)*grove['width']/cols+random.uniform(-1,1)
            y=grove['y']-grove['depth']/2+(i//cols+.5)*grove['depth']/max(1,math.ceil(count/cols))+random.uniform(-1,1)
            tree(grove['name'],x,y,grove.get('height',6))
else:
    group('Review cameras')
    for name,location,target in [('Settlement aerial',(-260,-360,160),(-90,-150,10)),('Hangar apron',(35,-110,1.7),(20,-60,2)),('Farm approach',(-175,-270,1.7),(-175,-185,2)),('Whole site',(800,-850,650),(0,0,0))]:
        data=bpy.data.cameras.new(name);o=bpy.data.objects.new(name,data);COL.objects.link(o);o.location=location
        o.rotation_euler=(Vector(target)-o.location).to_track_quat('-Z','Y').to_euler();data.lens=35
        if name=='Settlement aerial':scene.camera=o
    world=bpy.data.worlds.get('Rural afternoon') or bpy.data.worlds.new('Rural afternoon')
    world.use_nodes=True;world.node_tree.nodes['Background'].inputs['Color'].default_value=(.65,.75,.85,1);scene.world=world
    data=bpy.data.lights.new('Afternoon sun','SUN');data.energy=3
    o=bpy.data.objects.new('Afternoon sun',data);COL.objects.link(o);o.rotation_euler=(.5,-.4,-.6)
    notes=bpy.data.texts.get('BUILD NOTES') or bpy.data.texts.new('BUILD NOTES')
    notes.write('Staged first-pass rural environment. Site layout and major structures follow the reviewed brief. Open doorways, window apertures and simple furnished interiors are included. Aircraft, vehicles, vegetation and props are generic preview assets; detailed historical modeling, weathering, texture atlases, terrain relief, navigation, collision and streaming remain later work.')
if stage==4 and Path(config.get('material_pack','')).is_file():
    print('ASSET_FORGE_PROGRESS Applying cached PBR materials',flush=True)
    sys.path.insert(0,str(Path(__file__).parent))
    from map_detail import Details
    finish=Details({}, {'materials':config['material_pack'],'source':str(out.with_name('scene-data.json')),'quality':'detailed'},lambda x,y:0,None)
    role_names={'Mown grass':'ground','Aged timber':'wood','Dry earth':'ground','Foundation limestone':'stone','Weathered brick':'wall','Oiled iron':'metal','Dull galvanized steel':'metal'}
    bpy.context.view_layer.update()
    for obj in scene.objects:
        if obj.type!='MESH':continue
        replaced=False
        for i,m in enumerate(obj.data.materials):
            role=role_names.get(m.name)
            if role and role in finish.materials:obj.data.materials[i]=finish.materials[role];replaced=True
        if replaced:finish.uv(obj)
if stage==4 and config.get('environment'):
    sys.path.insert(0,str(Path(__file__).parent))
    from environment_blender import apply_lighting
    apply_lighting(config['environment'],out.parent)
scene['asset_forge_stage']=stage+1
scene['asset_forge_title']=config['title']
out.parent.mkdir(parents=True,exist_ok=True)
print('ASSET_FORGE_PROGRESS Saving stage '+str(stage+1)+' of 5',flush=True)
stage_out=out.with_name(out.stem+'.stage-'+str(stage+1)+'.blend')
bpy.ops.wm.save_as_mainfile(filepath=str(stage_out),check_existing=False)
bpy.ops.object.select_all(action='DESELECT')
for o in scene.objects:
    if o.type in ('MESH','FONT'):o.select_set(True)
bpy.ops.export_scene.gltf(filepath=config['output_glb'],export_format='GLB',use_selection=True,export_apply=True,export_cameras=False,export_lights=False)
print('ASSET_FORGE_EXPORT_OK stage '+str(stage+1),flush=True)
