"""Deterministic local housing library. Blender 4.4; metres, ground-centred origins.
Original archetypes, not reconstructions of named properties. No network or paid jobs.
"""
import bpy, bmesh, json, math, sys, hashlib
from pathlib import Path
from mathutils import Vector

recipe=json.loads(Path(sys.argv[sys.argv.index('--')+1]).read_text())
OUT=Path(recipe['output']); OUT.mkdir(parents=True,exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
scene=bpy.context.scene;scene.unit_settings.system='METRIC';scene.unit_settings.scale_length=1
palette=['#8B6B4D','#7C8570','#B2A38A','#786955','#C3B698','#8F5744']
def material(name,color,metal=0,rough=.75):
    m=bpy.data.materials.new(name);m.diffuse_color=(*color,1);m.use_nodes=True
    p=m.node_tree.nodes.get('Principled BSDF');p.inputs['Base Color'].default_value=(*color,1);p.inputs['Roughness'].default_value=rough;p.inputs['Metallic'].default_value=metal
    return m
def rgb(s):return tuple(int(s[i:i+2],16)/255 for i in (1,3,5))
walls=[material('Siding_'+str(i),rgb(c)) for i,c in enumerate(palette)]
trim=material('Cream painted trim',rgb('#D8CCB4'));glass=material('Dark blue window glass',rgb('#263E49'),.25,.24)
roofs=[material('Roof_'+str(i),rgb(c),.55,.58) for i,c in enumerate(['#48545A','#80524B','#58644E'])]
stone=material('Stone foundation',rgb('#827B6D'));door=material('Door wood',rgb('#513D2C'));black=material('Iron hardware',rgb('#303034'),.65)
specs={
 'log_cabin':(9,7,3,2.5),'wood_ranch':(15,8,2.8,1.7),'clapboard':(10,8,5.4,2.1),
 'chalet':(10,9,3.4,4.2),'manufactured':(17,5,2.6,.9),'split_level':(14,9,4.6,1.9),
 'modern_timber':(13,9,3.8,1.8),'southwestern':(11,9,3.1,.5),'porch_cabin':(8,7,3,2.4),
 'garage':(8,7,2.8,1.5),'barn':(12,9,4.5,3.2),'shed':(4.5,3.5,2.4,1.1),
 'duplex':(17,9,5.3,2.1),'condo':(22,12,8,2.4)}
manifest={'version':1,'name':'Pagosa housing archetypes','units':'metres','upAxis':'Y (GLB), Z (Blender)','origin':'ground centre','source':'Original deterministic procedural architecture; footprints distributed separately under ODbL','appearance':'inferred archetypes, not property-specific replicas','quality':recipe['quality'],'assets':[],'validation':{'failed':0},'limitations':['No interiors','No property-specific façade reconstruction','Geometry detail only; final photographic texture work not included']}
assets=[]
class MeshBuilder:
    def __init__(self):self.parts={}
    def poly(self,verts,faces,mat):
        v,f=self.parts.setdefault(mat,([],[]));start=len(v);v.extend(verts);f.extend([tuple(start+i for i in face) for face in faces])
    def box(self,x,y,z,w,d,h,mat):
        if min(w,d,h)<=0:return
        self.poly([(x+a*w/2,y+b*d/2,z+c*h/2) for a,b,c in [(-1,-1,-1),(1,-1,-1),(1,1,-1),(-1,1,-1),(-1,-1,1),(1,-1,1),(1,1,1),(-1,1,1)]],[(0,3,2,1),(4,5,6,7),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7)],mat)
    def gable(self,x,y,w,d,z,r,mat):
        self.poly([(x-w/2,y-d/2,z),(x+w/2,y-d/2,z),(x,y-d/2,z+r),(x-w/2,y+d/2,z),(x+w/2,y+d/2,z),(x,y+d/2,z+r)],[(0,2,1),(3,4,5),(0,3,5,2),(2,5,4,1),(0,1,4,3)],mat)
    def finish(self,name):
        objs=[]
        for mat,(verts,faces) in self.parts.items():
            mesh=bpy.data.meshes.new(name+'_'+mat.name);mesh.from_pydata(verts,[],faces);mesh.update()
            bm=bmesh.new();bm.from_mesh(mesh);bmesh.ops.recalc_face_normals(bm,faces=bm.faces);bm.to_mesh(mesh);bm.free()
            obj=bpy.data.objects.new(name+'_'+mat.name,mesh);scene.collection.objects.link(obj);obj.data.materials.append(mat);objs.append(obj)
        return objs

def generate(style,v,level):
    base=specs[style];w=base[0]*(1+(v-2)*.09);d=base[1]*(1+(v-2)*.055);h=base[2];r=base[3]*(1+(v-2)*.1)
    if style in ('wood_ranch','log_cabin','clapboard') and v==3:h+=.5
    m=MeshBuilder();wall=walls[(recipe['styles'].index(style)+v)%len(walls)];roof=roofs[(v+recipe['styles'].index(style))%3];floor=.45;top=floor+h
    m.box(0,0,.225,w,d,.45,stone);m.box(0,0,floor+h/2,w,d,h,wall)
    if style=='southwestern':
        m.box(0,0,top+.08,w+.1,d+.1,.16,roof)
        for y in (-d/2,d/2):m.box(0,y,top+.3,w,.23,.6,wall)
        for x in (-w/2,w/2):m.box(x,0,top+.3,.23,d,.6,wall)
    elif style=='modern_timber':
        m.poly([(-w/2,-d/2,top),(w/2,-d/2,top),(-w/2,d/2,top),(w/2,d/2,top),(-w/2,d/2,top+r),(w/2,d/2,top+r)],[(0,2,3,1),(0,1,5,4),(0,4,2),(1,3,5),(2,4,5,3)],wall)
        m.poly([(-w/2-.25,-d/2-.25,top+.08),(w/2+.25,-d/2-.25,top+.08),(w/2+.25,d/2+.25,top+r+.16),(-w/2-.25,d/2+.25,top+r+.16)],[(0,1,2,3),(3,2,1,0)],roof)
    else:
        m.gable(0,0,w,d,top,r,wall);m.gable(0,0,w+.55,d+.55,top+.04,r+.1,roof)
    # Structural variations: extension, covered porch, dormer, or barn loft.
    porch=style in ('log_cabin','porch_cabin','chalet','clapboard','duplex') or (v==2 and style not in ('shed','garage','manufactured'))
    if porch:
        pw=w*(.9 if v==2 else .55);pd=1.7
        m.box(0,-d/2-pd/2,.25,pw,pd,.5,stone)
        m.box(0,-d/2-pd/2,2.75,pw+.25,pd+.25,.16,roof)
        for x in (-pw/2+.14,pw/2-.14):m.box(x,-d/2-pd+.15,1.65,.18,.18,2.3,trim)
        if level==0:
            for x in (-pw/2+.14,pw/2-.14):m.box(x,-d/2-pd/2,1.35,.1,pd, .12,trim)
            for i in range(6):
                for x in (-pw/2+.14,pw/2-.14):m.box(x,-d/2-.18-i*pd/6,.96,.06,.06,.7,trim)
    if v==3 and style in ('wood_ranch','split_level','modern_timber','garage'):
        ww=w*.32;dd=d*.45;m.box(w*.26,-d*.67,floor+h*.33,ww,dd,h*.66,wall);m.gable(w*.26,-d*.67,ww+.3,dd+.3,floor+h*.66,r*.55,roof)
    if v==2 and style in ('clapboard','chalet','condo') and level<2:
        m.box(0,-d*.24,top+r*.35,w*.25,d*.3,r*.6,wall);m.gable(0,-d*.24,w*.29,d*.34,top+r*.65,r*.3,roof)
    if level<2:
        # Framed windows on every elevation, with per-family proportions.
        floors=3 if style=='condo' else 2 if h>4.5 else 1
        cols=max(2,min(7,int(w/3)));ww=1.35 if style=='modern_timber' else .95
        for side in (-1,1):
            for story in range(floors):
                z=floor+1.55+story*2.55
                for i in range(cols):
                    x=-w/2+(i+1)*w/(cols+1)
                    if side==-1 and story==0 and abs(x)<1.1:continue
                    m.box(x,side*(d/2+.04),z,ww+.18,.09,1.42,trim);m.box(x,side*(d/2+.10),z,ww,.04,1.22,glass)
                    if level==0:m.box(x,side*(d/2+.14),z,.045,.04,1.22,trim);m.box(x,side*(d/2+.14),z,ww,.04,.045,trim)
        for side in (-1,1):
            for i in range(max(1,int(d/3))):
                y=-d/2+(i+1)*d/(max(1,int(d/3))+1)
                m.box(side*(w/2+.04),y,floor+1.6,.09,1.1,1.42,trim);m.box(side*(w/2+.1),y,floor+1.6,.04,.9,1.22,glass)
        doors=[-w*.25,w*.25] if style=='duplex' else [0]
        for x in doors:
            dw=4.3 if style in ('garage','barn') else 1
            m.box(x,-d/2-.08,floor+1.12,dw+.18,.16,2.35,trim);m.box(x,-d/2-.18,floor+1.08,dw,.06,2.16,door)
            if level==0:m.box(x+dw*.35,-d/2-.23,floor+1.1,.07,.06,.07,black)
        if not porch:
            for i in range(3):m.box(0,-d/2-.22-i*.27,.375-i*.125,1.7,.3,.25,stone)
        if style not in ('manufactured','garage','barn','shed','southwestern'):
            m.box(w*.27,d*.2,top+r*.5,.65,.7,r+.6,stone)
        for x in (-w/2,w/2):m.box(x,0,top,.12,d+.4,.18,trim)
    if level==0:
        # Siding courses / log courses / board-and-batten. Kept within hero budget.
        if style in ('log_cabin','porch_cabin'):
            for z in range(int(h/.28)):
                zz=floor+.14+z*.28
                for side in (-1,1):m.box(0,side*(d/2+.025),zz,w+.16,.12,.1,wall)
        elif style in ('barn','modern_timber','shed'):
            for i in range(int(w/.55)):
                for side in (-1,1):m.box(-w/2+.25+i*.55,side*(d/2+.026),floor+h/2,.045,.065,h,trim)
        else:
            for i in range(int(h/.25)):
                for side in (-1,1):m.box(0,side*(d/2+.025),floor+i*.25,w,.05,.025,trim)
        # Visible roof seam strips follow the roof slope.
        if style not in ('southwestern','modern_timber'):
            for i in range(int(d/.65)+1):
                y=-d/2+i*.65
                for side in (-1,1):
                    m.poly([(side*.05,y,top+r+.17),(side*(w/2+.24),y,top+.12),(side*(w/2+.24),y+.035,top+.12),(side*.05,y+.035,top+r+.17)],[(0,1,2,3),(3,2,1,0)],trim)
    return m.finish(f'{style}_{v:02d}_LOD{level}'),(w,d,h+r+floor)

def export(objs,target):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs:o.hide_set(False);o.select_set(True)
    bpy.context.view_layer.objects.active=objs[0]
    bpy.ops.export_scene.gltf(filepath=str(target),export_format='GLB',use_selection=True,export_apply=True,export_extras=True)
def inspect(objs,budget):
    points=[o.matrix_world@v.co for o in objs for v in o.data.vertices]
    low=[min(p[i] for p in points) for i in range(3)];high=[max(p[i] for p in points) for i in range(3)]
    triangles=0
    for o in objs:o.data.calc_loop_triangles();triangles+=len(o.data.loop_triangles)
    assert all(math.isfinite(x) for x in low+high),'Non-finite bounds'
    assert abs(low[2])<.002,'Asset origin not on the ground'
    assert triangles<=budget,(triangles,budget)
    return {'triangles':triangles,'min':low,'max':high,'groundContact':True,'budget':budget,'passed':True}

for family,style in enumerate(recipe['styles']):
    for v in range(1,recipe['variants']+1):
        name=f'{style}_{v:02d}';record={'id':name,'family':style,'variant':v,'lods':{},'validation':{},'hashes':{}}
        hero=None
        for level,(label,budget) in enumerate([('Hero',12000),('Game',4000),('Background',1200)]):
            objs,nominal=generate(style,v,level)
            report=inspect(objs,budget);record['validation'][label]=report
            filename=f'{name}_{label}.glb';export(objs,OUT/filename);record['lods'][label]=filename
            record['hashes'][label]=hashlib.sha256((OUT/filename).read_bytes()).hexdigest()
            if level==0:
                hero=objs;record['bounds']={'min':[report['min'][0],report['min'][2],-report['max'][1]],'max':[report['max'][0],report['max'][2],-report['min'][1]]};record['nominal']=nominal;record['collision']={'type':'box','width':nominal[0],'depth':nominal[1],'height':nominal[2]}
                for o in objs:o.hide_set(True)
            else:
                for o in objs:bpy.data.objects.remove(o,do_unlink=True)
        idx=len(manifest['assets']);ox=(idx%7)*29;oy=(idx//7)*29
        for o in hero:o.location.x+=ox;o.location.y+=oy;o.hide_set(False)
        assets.extend(hero);manifest['assets'].append(record)
        (OUT/'pagosa_manifest.partial.json').write_text(json.dumps(manifest,indent=2))
        print(f'ASSET_FORGE_PROGRESS {idx+1}/{len(recipe["styles"])*recipe["variants"]} housing variants exported',flush=True)

export(assets,OUT/'Pagosa_Housing_Preview.glb')
# Studio camera retained in the editable source and used for the contact sheet.
bpy.ops.object.camera_add(location=(175,-160,210));cam=bpy.context.object
target=Vector((87,72,0));cam.rotation_euler=(target-cam.location).to_track_quat('-Z','Y').to_euler();cam.data.type='ORTHO';cam.data.ortho_scale=245;scene.camera=cam
scene.render.engine='BLENDER_WORKBENCH';scene.display.shading.light='STUDIO';scene.display.shading.color_type='MATERIAL';scene.display.shading.show_shadows=True;scene.display.shading.show_cavity=True
if scene.world is None:scene.world=bpy.data.worlds.new('Housing studio')
scene.world.color=(.17,.19,.22);scene.render.resolution_x=1600;scene.render.resolution_y=1300;scene.render.resolution_percentage=100
scene.render.image_settings.file_format='PNG';scene.render.filepath=str(OUT/'Pagosa_Housing_Contact_Sheet.png')
bpy.ops.wm.save_as_mainfile(filepath=str(OUT/'Pagosa_Housing_Library.blend'))
try:bpy.ops.render.render(write_still=True);manifest['contactSheet']='Pagosa_Housing_Contact_Sheet.png'
except Exception as e:manifest['previewRenderError']=str(e)
(OUT/'pagosa_manifest.json').write_text(json.dumps(manifest,indent=2))
print('ASSET_FORGE_EXPORT_OK',flush=True)
