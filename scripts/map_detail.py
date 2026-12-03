"""Exportable detail geometry and PBR materials; all inferred additions are recorded."""
import bpy,math,random,json,hashlib
from pathlib import Path
from mathutils import Vector
from mathutils.geometry import tessellate_polygon
class Details:
    def __init__(self,d,r,height,mesh):
        self.d=d;self.r=r;self.height=height;self.make=mesh;self.rng=random.Random(r.get('environment',{}).get('seed',1935));self.batches={}
        self.counts={'windows':0,'doors':0,'pitched_roofs':0,'trees':0,'road_markings':0,'landcover':0}
        self.detailed=r.get('quality','detailed')!='preview';self.max_trees=min(8000 if r.get('quality')=='high' else 5000,max(0,int(r.get('treeBudget',8000 if r.get('quality')=='high' else 5000))))
        env=r.get('environment')
        if env:self.max_trees=round(env['budgets']['trees']*min(1,env['density']))
        self.max_windows=100000 if r.get('quality')=='high' else 60000
        self.materials={};self.variants={};self.pack={'materials':[],'warnings':[]}
        if self.detailed and Path(r.get('materials','')).is_file():self.pack=json.loads(Path(r['materials']).read_text())
        from library_blender import build_material
        for a in self.pack['materials']:
            # Legacy packs still retain their old coverage; v2 uses exact width and height.
            mat=build_material(a);self.variants.setdefault(a['role'],[]).append(mat);self.materials.setdefault(a['role'],mat)
        from library_scatter import LibraryScatter
        self.scatter=LibraryScatter(self.pack.get('models',[]),height,r.get('environment'))
        self.trim=self.color('Inferred painted trim',(.65,.66,.62))
        self.glass=self.color('Inferred window glass',(.055,.11,.15),.22,.25)
        self.paint=self.color('Road marking paint',(.75,.72,.59),.7)
        self.door=self.materials.get('wall',self.trim)
        self.leaf=self.color('Inferred foliage',(.095,.19,.052),.9)
        # Analytic leaf clusters are kept as portable PNG textures, not shader-only noise.
        if self.detailed:
            import numpy as np
            size=256;rg=np.random.default_rng(47);pixels=np.ones((size,size,4),dtype=np.float32)
            pixels[:,:,:3]=np.array([.09,.19,.04])*(.7+rg.random((size,size,1))*.7)
            yy,xx=np.mgrid[0:size,0:size];pixels[:,:,3]=(((xx-size/2)/(size*.43))**2+((yy-size/2)/(size*.46))**2<1)*(rg.random((size,size))>.22)
            im=bpy.data.images.new('Portable leaf surface',width=size,height=size)
            im.pixels.foreach_set(pixels.ravel());im.filepath_raw=str(Path(r['source']).parent/'foliage-detail.png');im.file_format='PNG';im.save();im.pack()
            node=self.leaf.node_tree.nodes.new('ShaderNodeTexImage');node.image=im
            bs=self.leaf.node_tree.nodes['Principled BSDF'];self.leaf.node_tree.links.new(node.outputs['Color'],bs.inputs['Base Color'])
            cut=self.leaf.node_tree.nodes.new('ShaderNodeMath');cut.operation='GREATER_THAN';cut.inputs[1].default_value=.45
            self.leaf.node_tree.links.new(node.outputs['Alpha'],cut.inputs[0]);self.leaf.node_tree.links.new(cut.outputs[0],bs.inputs['Alpha']);self.leaf.surface_render_method='DITHERED';self.leaf.use_backface_culling=False;self.leaf['branch_card_uv']=True
        if self.detailed:self.leaf_cluster()
    def choose(self,role,key,fallback):
        choices=self.variants.get(role,[])
        if not choices:return fallback
        index=int(hashlib.sha256(str(key).encode()).hexdigest()[:12],16)%len(choices)
        return choices[index]
    def leaf_cluster(self):
        import numpy as np
        item=next((a for a in self.pack['materials'] if a['role']=='foliage'),None)
        if not item or 'alpha' not in item['maps']:return
        source=bpy.data.images.load(item['maps']['baseColor']['path'],check_existing=True)
        mask=bpy.data.images.load(item['maps']['alpha']['path'],check_existing=True);mask.colorspace_settings.name='Non-Color'
        sw,sh=source.size;arr=np.empty(sw*sh*4,dtype=np.float32);source.pixels.foreach_get(arr);arr=arr.reshape(sh,sw,4)
        al=np.empty(sw*sh*4,dtype=np.float32);mask.pixels.foreach_get(al);al=al.reshape(sh,sw,4)[:,:,0]
        # Isolate a photographed leaf from the source atlas, then compose reusable branch cards.
        y0=int(sh*.78);y1=int(sh*.97);x0=int(sw*.03);x1=int(sw*.23)
        sprite=arr[y0:y1,x0:x1,:3];alpha=al[y0:y1,x0:x1]
        size=512;dst=np.zeros((size,size,4),dtype=np.float32);rng=np.random.default_rng(22)
        def stem(x,y):
            xs=np.linspace(256,x,300).astype(int);ys=np.linspace(20,y,300).astype(int)
            for off in (-1,0,1):
                xx=np.clip(xs+off,0,511);yy=np.clip(ys,0,511);dst[yy,xx,:3]=(.18,.15,.055);dst[yy,xx,3]=1
        for k in range(45):
            cy=int(rng.uniform(90,470));span=190*math.sin((cy-40)/480*math.pi);cx=int(256+rng.uniform(-span,span));stem(cx,cy)
            radius=int(rng.uniform(18,31));angle=rng.uniform(-math.pi,math.pi)
            yy,xx=np.mgrid[-radius:radius,-radius:radius];u=(xx*math.cos(angle)-yy*math.sin(angle))/(radius*2)+.5;v=(xx*math.sin(angle)+yy*math.cos(angle))/(radius*2)+.5
            ix=np.clip((u*sprite.shape[1]).astype(int),0,sprite.shape[1]-1);iy=np.clip((v*sprite.shape[0]).astype(int),0,sprite.shape[0]-1);a=alpha[iy,ix]*((u>=0)&(u<=1)&(v>=0)&(v<=1))
            patch=dst[cy-radius:cy+radius,cx-radius:cx+radius];patch[:,:,:3]=sprite[iy,ix]*a[:,:,None]+patch[:,:,:3]*(1-a[:,:,None]);patch[:,:,3]=a+patch[:,:,3]*(1-a)
        im=bpy.data.images.new('CC0 photographed leaf branch cards',width=size,height=size,alpha=True);im.pixels.foreach_set(dst.ravel());im.filepath_raw=str(Path(self.r['source']).parent/'foliage-detail.png');im.file_format='PNG';im.save();im.pack()
        self.leaf=self.color('CC0 photographed foliage cards',(.2,.3,.08),.8);self.leaf.use_backface_culling=False
        self.leaf.surface_render_method='DITHERED'
        node=self.leaf.node_tree.nodes.new('ShaderNodeTexImage');node.image=im;bs=self.leaf.node_tree.nodes['Principled BSDF']
        self.leaf.node_tree.links.new(node.outputs['Color'],bs.inputs['Base Color'])
        cut=self.leaf.node_tree.nodes.new('ShaderNodeMath');cut.operation='GREATER_THAN';cut.inputs[1].default_value=.45
        self.leaf.node_tree.links.new(node.outputs['Alpha'],cut.inputs[0]);self.leaf.node_tree.links.new(cut.outputs[0],bs.inputs['Alpha'])
        self.leaf['source_url']=item['source'];self.leaf['license']='CC0';self.leaf['branch_card_uv']=True
    def color(self,name,c,rough=.85,metal=0):
        m=bpy.data.materials.new(name);m.use_nodes=True;bs=m.node_tree.nodes['Principled BSDF'];bs.inputs['Base Color'].default_value=(*c,1);bs.inputs['Roughness'].default_value=rough;bs.inputs['Metallic'].default_value=metal;m['tile_meters']=3;return m
    def uv(self,o):
        from library_blender import apply_physical_uv
        apply_physical_uv(o)
    def emit(self,key,verts,faces,mat):
        k=(key,mat.name)
        if k not in self.batches:self.batches[k]=[[],[],mat]
        vs,fs,_=self.batches[k];off=len(vs);vs.extend(verts);fs.extend(tuple(i+off for i in f) for f in faces)
    def quad(self,key,p,mat):self.emit(key,p,[(0,1,2,3)],mat)
    def pane(self,key,a,u,out,z0,x0,x1,z1,mat,offset=.035):
        p=[(a[0]+u[0]*x+out[0]*offset,a[1]+u[1]*x+out[1]*offset,z) for x,z in [(x0,z0),(x1,z0),(x1,z1),(x0,z1)]]
        self.quad(key,p,mat)
    def facade(self,b,base,top):
        if not self.detailed:return
        p=b['p'];floors=max(1,min(12,round((top-base)/3)))
        for i,a in enumerate(p):
            v=p[(i+1)%len(p)];dx=v[0]-a[0];dy=v[1]-a[1];length=math.hypot(dx,dy)
            if length<2.4:continue
            u=(dx/length,dy/length);out=(u[1],-u[0]);slots=max(1,min(16,int(length/3),max(1,(self.max_windows//max(1,len(self.d['buildings'])))//max(1,len(p)*floors))))
            for floor in range(floors):
                for slot in range(slots):
                    if self.counts['windows']>=self.max_windows:return
                    x=length*(slot+.5)/slots;z=base+floor*3+1
                    if z+1.2>top-.3:continue
                    x0=x-.5;x1=x+.5;z1=z+1.2
                    self.pane('Facade glass',a,u,out,z,x0,x1,z1,self.glass)
                    for l,r,bottom,upper in [(x0-.07,x0,z-.07,z1+.07),(x1,x1+.07,z-.07,z1+.07),(x0,x1,z-.07,z),(x0,x1,z1,z1+.07),(x-.025,x+.025,z,z1)]:
                        self.pane('Window frames',a,u,out,bottom,l,r,upper,self.trim,.055)
                    self.counts['windows']+=1
            if i==0 and length>3:
                self.pane('Doors',a,u,out,base+.05,length*.5-.48,length*.5+.48,min(top-.3,base+2.15),self.door,.06);self.counts['doors']+=1
    def roof(self,b,top):
        if not self.detailed:return False
        building_key=b.get('id',b['p']);p=b['p'];area=abs(sum(p[i][0]*p[(i+1)%len(p)][1]-p[(i+1)%len(p)][0]*p[i][1] for i in range(len(p)))/2)
        shape=b.get('roofShape') or ('gabled' if b['height']<=12 and area<650 and b['kind'] not in ('industrial','warehouse','commercial','retail','garage','garages') else 'flat')
        if shape not in ('gabled','hipped','pyramidal'):return False
        # A ridge aligned to the longest source edge, clipped to the real footprint.
        edges=[(p[i],p[(i+1)%len(p)]) for i in range(len(p))];a,bp=max(edges,key=lambda e:math.dist(*e));le=math.dist(a,bp);u=((bp[0]-a[0])/le,(bp[1]-a[1])/le);v=(-u[1],u[0])
        local=[(x*u[0]+y*u[1],x*v[0]+y*v[1]) for x,y in p];lo=min(y for x,y in local);hi=max(y for x,y in local);mid=(lo+hi)/2
        if hi-lo<1:return False
        rise=min(3.5,(hi-lo)*.28)
        try:rise=max(.4,min(8,float(b.get('tags',{}).get('roof:height',rise))))
        except (ValueError,TypeError):pass
        def world(x,y):return (u[0]*x+v[0]*y,u[1]*x+v[1]*y,top+rise*(1-abs(y-mid)/((hi-lo)/2)))
        def clip(poly,sign):
            result=[]
            for i,a in enumerate(poly):
                b=poly[(i+1)%len(poly)];ia=sign*(a[1]-mid)>=0;ib=sign*(b[1]-mid)>=0
                if ia:result.append(a)
                if ia!=ib:
                    t=(mid-a[1])/(b[1]-a[1]);result.append((a[0]+t*(b[0]-a[0]),mid))
            return result
        mat=self.choose('roof',b.get('id',b['p']),self.trim)
        for sign in (-1,1):
            ring=clip(local,sign)
            if len(ring)<3:continue
            vertices=[world(*q) for q in ring];tri=tessellate_polygon([[Vector(q) for q in vertices]])
            lookup={tuple(q):i for i,q in enumerate(vertices)}
            self.emit('Pitched roofs',vertices,[tuple(q if isinstance(q,int) else lookup[tuple(q)] for q in f) for f in tri],mat)
        for i,a in enumerate(local):
            b=local[(i+1)%len(local)];points=[a,b]
            if (a[1]-mid)*(b[1]-mid)<0:
                t=(mid-a[1])/(b[1]-a[1]);points=[a,(a[0]+t*(b[0]-a[0]),mid),b]
            for aa,bb in zip(points,points[1:]):
                wa=world(*aa);wb=world(*bb)
                self.quad('Gable ends',[(wa[0],wa[1],top),(wb[0],wb[1],top),wb,wa],self.choose('wall',building_key,self.trim))
        self.counts['pitched_roofs']+=1;return True
    def land(self,in_ring):
        if not self.detailed:return
        d=self.d
        for layer in ([] if self.r.get('terrainSurfaceAssigned') else d.get('landcover',[])):
            p=layer['p'];kind=layer['kind']
            role='gravel' if kind in ('sand','bare_rock','quarry') else 'forest' if kind in ('wood','forest','scrub') else 'ground'
            # Tessellated small terrain-following patches avoid a flat polygon over sloping hills.
            step=max(10,min(30,max(d['width'],d['depth'])/100))
            minx=min(x for x,y in p);maxx=max(x for x,y in p);miny=min(y for x,y in p);maxy=max(y for x,y in p)
            mat=self.choose(role,layer.get('id',p),self.leaf)
            for ix in range(math.floor(minx/step),math.ceil(maxx/step)):
                for iy in range(math.floor(miny/step),math.ceil(maxy/step)):
                    x=ix*step;y=iy*step
                    if not in_ring(x+step/2,y+step/2,p):continue
                    q=[(x,y),(x+step,y),(x+step,y+step),(x,y+step)]
                    if not all(in_ring(*a,p) for a in q):continue
                    self.quad('Mapped land cover',[(a,b,self.height(a,b)+.025) for a,b in q],mat)
            self.counts['landcover']+=1
        if not d['options'].get('vegetation',True) or self.r.get('environment',{}).get('density',1)==0:return
        for layer in d.get('landcover',[]):
            if self.scatter.full:break
            if layer['kind'] not in ('wood','forest','scrub','grass','grassland','meadow'):continue
            p=layer['p'];spacing=max(4,max(12,min(30,max(d['width'],d['depth'])/100))/math.sqrt(max(.05,self.r.get('environment',{}).get('density',1))))
            for ix in range(math.floor(min(x for x,y in p)/spacing),math.ceil(max(x for x,y in p)/spacing)):
                for iy in range(math.floor(min(y for x,y in p)/spacing),math.ceil(max(y for x,y in p)/spacing)):
                    if self.scatter.full:break
                    x=(ix+.37)*spacing;y=(iy+.61)*spacing
                    if abs(x)>d['width']/2-3 or abs(y)>d['depth']/2-3 or not in_ring(x,y,p):continue
                    if any(in_ring(x,y,b['p']) for b in d['buildings']) or any(in_ring(x,y,w['p']) for w in d['waters']):continue
                    if abs(self.height(x+1,y)-self.height(x-1,y))>1 or abs(self.height(x,y+1)-self.height(x,y-1))>1:continue
                    blocked=False
                    for road in d['roads']:
                        for a,b in road['segments']:
                            dx=b[0]-a[0];dy=b[1]-a[1];den=dx*dx+dy*dy
                            t=max(0,min(1,((x-a[0])*dx+(y-a[1])*dy)/den)) if den else 0
                            if math.hypot(x-a[0]-t*dx,y-a[1]-t*dy)<road['width']/2+3:blocked=True;break
                        if blocked:break
                    if not blocked:
                        from environment_blender import allowed
                        env=self.r.get('environment',{})
                        if allowed(d,self.height,in_ring,x,y,env.get('maxSlope',30),3):self.scatter.place(x,y,str(env.get('seed',1935))+':'+str(layer.get('id',layer['kind']))+':'+str(ix)+':'+str(iy))
        # Trees only where mapped as points or mapped woodland; procedural crowns are inferred.
        positions=[(t['p'][0],t['p'][1]) for t in d.get('trees',[])]
        candidates=[]
        for layer in d.get('landcover',[]):
            if layer['kind'] not in ('wood','forest','scrub','orchard'):continue
            p=layer['p'];step=(20 if max(d['width'],d['depth'])>2000 else 12)/math.sqrt(max(.05,self.r.get('environment',{}).get('density',1)))
            for ix in range(math.floor(min(x for x,y in p)/step),math.ceil(max(x for x,y in p)/step)):
                for iy in range(math.floor(min(y for x,y in p)/step),math.ceil(max(y for x,y in p)/step)):
                    x=(ix+.15+self.rng.random()*.7)*step;y=(iy+.15+self.rng.random()*.7)*step
                    if in_ring(x,y,p):candidates.append((x,y))
        self.rng.shuffle(candidates);positions.extend(candidates)
        # Spatial building and water exclusion avoids crowns through sourced footprints.
        cells={}
        for b in d['buildings']:
            p=b['p']
            for ix in range(math.floor(min(x for x,y in p)/30),math.ceil(max(x for x,y in p)/30)+1):
                for iy in range(math.floor(min(y for x,y in p)/30),math.ceil(max(y for x,y in p)/30)+1):cells.setdefault((ix,iy),[]).append(p)
        for x,y in positions:
            if self.counts['trees']>=self.max_trees:break
            if any(in_ring(x,y,p) for p in cells.get((math.floor(x/30),math.floor(y/30)),[])):continue
            if any(in_ring(x,y,l['p']) for l in d['waters']):continue
            from environment_blender import allowed
            if allowed(d,self.height,in_ring,x,y,self.r.get('environment',{}).get('maxSlope',30),4):self.tree(x,y)
    def tree(self,x,y):
        z=self.height(x,y);h=7+self.rng.random()*7;rad=2+self.rng.random()*2
        # Six-sided trunks, three irregular overlapping textured crowns.
        vs=[];fs=[];sides=7
        for zz,rr in [(z,.18),(z+h*.7,.11)]:
            vs.extend((x+math.cos(i*math.tau/sides)*rr,y+math.sin(i*math.tau/sides)*rr,zz) for i in range(sides))
        fs.extend((i,(i+1)%sides,(i+1)%sides+sides,i+sides) for i in range(sides))
        self.emit('Tree trunks',vs,fs,self.materials.get('bark',self.trim))
        for k in range(48):
            # Layer branch cards through an irregular crown, rather than solid spheres.
            az=self.rng.random()*math.tau;radius=rad*math.sqrt(self.rng.random());cx=x+math.cos(az)*radius;cy=y+math.sin(az)*radius;cz=z+h*.65+self.rng.uniform(-1,1)*rad*1.2
            angle=self.rng.random()*math.tau;u=(math.cos(angle),math.sin(angle));span=rad*.5;rise=rad*.85
            p=[(cx-u[0]*span,cy-u[1]*span,cz-rise),(cx+u[0]*span,cy+u[1]*span,cz-rise),(cx+u[0]*span,cy+u[1]*span,cz+rise),(cx-u[0]*span,cy-u[1]*span,cz+rise)]
            self.quad('Tree crowns',p,self.leaf)
        self.counts['trees']+=1
    def markings(self,line):
        if not self.detailed or line['kind'] not in ('motorway','trunk','primary','secondary','tertiary') or line['width']<6:return
        for a,b in line['segments']:
            dx=b[0]-a[0];dy=b[1]-a[1];length=math.hypot(dx,dy)
            if length<1:continue
            ux=dx/length;uy=dy/length
            for t in range(0,int(length),9):
                end=min(t+3,length)
                q=[(a[0]+ux*dist-uy*offset,a[1]+uy*dist+ux*offset) for dist,offset in [(t,-.07),(end,-.07),(end,.07),(t,.07)]]
                self.quad('Inferred lane paint',[(x,y,self.height(x,y)+.11) for x,y in q],self.paint);self.counts['road_markings']+=1
    def finish(self):
        for (name,_),(vs,fs,mat) in self.batches.items():
            if not fs:continue
            o=self.make(name,vs,fs,mat,'Detail geometry')
            if name=='Tree crowns':
                for p in o.data.polygons:p.use_smooth=True
        report={'environment':self.r.get('environment'),'ground_detail':getattr(self,'ground_report',{}),'library_models':self.scatter.report(),'material_variants':{k:len(v) for k,v in self.variants.items()},'quality':self.r.get('quality','detailed'),'counts':self.counts,'budgets':{'trees':self.max_trees,'windows':self.max_windows},'materials':len(self.pack['materials']),'warnings':self.pack.get('warnings',[]),'inferred':['Untagged facades, roof forms, crowns and missing source dimensions','Land-cover patch edges and vegetation density are approximations'],'not_included':['Photogrammetry','Building interiors','Runtime LOD or streaming']}
        Path(self.r['source']).with_name('map-build-report.json').write_text(json.dumps(report,indent=2))
