"""Budgeted shared-mesh instances of approved glTF plants/rocks. Original atlas UVs survive."""
import bpy,math,hashlib
from mathutils import Matrix,Vector

class LibraryScatter:
    def __init__(self,entries,height,environment=None):
        self.height=height;self.templates=[];self.errors=[];self.instances=0;self.triangles=0;self.used=set()
        self.triangle_budget=1000000;self.instance_budget=128
        if environment:
            self.triangle_budget=environment['budgets']['triangles'];self.instance_budget=round(environment['budgets']['instances']*min(1,environment['density']))
        for entry in entries:
            before=set(bpy.data.objects)
            try:
                if not entry.get('approved') or entry.get('technical_qa',{}).get('triangles',10**9)>60000:continue
                bpy.ops.import_scene.gltf(filepath=entry['files'][entry['entrypoint']]['path'])
                new=set(bpy.data.objects)-before;meshes=[o for o in new if o.type=='MESH']
                if not meshes:raise ValueError('No mesh data')
                points=[o.matrix_world@Vector(p) for o in meshes for p in o.bound_box]
                center=Vector(((min(p.x for p in points)+max(p.x for p in points))/2,(min(p.y for p in points)+max(p.y for p in points))/2,min(p.z for p in points)))
                parts=[(o.data.copy(),Matrix.Translation(-center)@o.matrix_world.copy()) for o in meshes]
                tris=sum(sum(len(p.vertices)-2 for p in mesh.polygons) for mesh,_ in parts)
                self.templates.append((entry,parts,tris))
            except Exception as e:self.errors.append(entry.get('id','model')+': '+str(e))
            finally:
                for obj in set(bpy.data.objects)-before:bpy.data.objects.remove(obj,do_unlink=True)
        self.collection=bpy.data.collections.new('Library ground cover · inferred');bpy.context.scene.collection.children.link(self.collection)

    @property
    def full(self):
        return not self.templates or self.instances>=self.instance_budget or self.triangle_budget-self.triangles<min(t[2] for t in self.templates)

    def place(self,x,y,seed):
        if self.full:return False
        n=int(hashlib.sha256(str(seed).encode()).hexdigest()[:12],16)
        entry,parts,tris=self.templates[n%len(self.templates)]
        if self.triangles+tris>self.triangle_budget:return False
        transform=Matrix.Translation((x,y,self.height(x,y)))@Matrix.Rotation((n%360)*math.pi/180,4,'Z')
        key=entry['id']+'@'+str(entry['version'])
        for mesh,local in parts:
            obj=bpy.data.objects.new(entry['name'],mesh);self.collection.objects.link(obj);obj.matrix_world=transform@local
            obj['asset_forge_anchor']=(x,y,self.height(x,y));obj['asset_forge_model']=key;obj['source_url']=entry['source_url'];obj['license']=entry['license'];obj['inferred']=True
        self.instances+=1;self.triangles+=tris;self.used.add(key);return True

    def report(self):
        return {'instances':self.instances,'triangles':self.triangles,'instance_budget':self.instance_budget,'triangle_budget':self.triangle_budget,'used_resources':sorted(self.used),'warnings':self.errors,'placement':'Inferred ground cover within mapped woodland/grass/scrub; species are not surveyed. Source model scale and atlas UVs preserved.'}
