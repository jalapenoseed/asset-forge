"""Trusted, bounded preset geometry. Configuration is data, never Python source."""
import bpy
import json
import math
import random
import sys

def material(name, color, roughness=.7, metallic=0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    node = m.node_tree.nodes.get("Principled BSDF")
    # Color input is sRGB; Blender's shader inputs are linear.
    rgb = [int(color[i:i+2], 16)/255 for i in (1, 3, 5)]
    linear = [x/12.92 if x <= .04045 else ((x+.055)/1.055)**2.4 for x in rgb]
    node.inputs["Base Color"].default_value = (*linear, 1)
    node.inputs["Roughness"].default_value = roughness
    node.inputs["Metallic"].default_value = metallic
    m.diffuse_color = (*linear, 1)
    return m

def finish(obj, name, mat):
    obj.name = name
    obj.data.materials.append(mat)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    return obj

def box(name, location, dimensions, mat):
    bpy.ops.mesh.primitive_cube_add(size=1, location=location)
    obj = bpy.context.object
    obj.dimensions = dimensions
    return finish(obj, name, mat)

def cone(name, location, radius, depth, mat, top=0):
    bpy.ops.mesh.primitive_cone_add(vertices=12, radius1=radius, radius2=top, depth=depth, location=location)
    return finish(bpy.context.object, name, mat)

def build(config):
    o = config["options"]
    rng = random.Random(o["seed"])
    size = o["size"]
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.scene.unit_settings.system = 'METRIC'
    base = material("Primary", o["color"])
    if o["kind"] == "material":
        for i, (name, rough, metal) in enumerate([("Matte", .9, 0), ("Satin", .35, 0), ("Metal", .22, 1)]):
            m = material(name, o["color"], rough, metal)
            bpy.ops.mesh.primitive_uv_sphere_add(segments=24, ring_count=12, radius=size/2, location=((i-1)*size*1.4, 0, size/2))
            finish(bpy.context.object, name+" swatch", m)
            bpy.ops.object.shade_smooth()
    elif o["kind"] == "foliage":
        bark = material("Bark", "#62432e")
        columns = math.ceil(math.sqrt(o["count"]))
        for i in range(o["count"]):
            x = (i % columns-(columns-1)/2)*size*.85
            y = (i // columns)*size*.85
            height = size*rng.uniform(.82, 1.0)
            parts = [cone("Trunk", (x, y, height*.32), height*.055, height*.64, bark, height*.035)]
            for layer in range(3):
                depth = height*(.48-layer*.06)
                z = height*(.4+layer*.18)
                parts.append(cone("Crown", (x, y, z), height*(.28-layer*.06), depth, base))
            bpy.ops.object.select_all(action='DESELECT')
            for p in parts:
                p.select_set(True)
            bpy.context.view_layer.objects.active = parts[0]
            bpy.ops.object.join()
            tree = bpy.context.object
            tree.name = "Conifer_%02d" % (i+1)
            bpy.context.scene.cursor.location = (x, y, 0)
            bpy.ops.object.origin_set(type='ORIGIN_CURSOR')
            tree["seed"] = o["seed"]
    elif o["kind"] == "building":
        width, depth, height = size, size*.75, size*.5
        roof = material("Roof", "#414a51", .8)
        trim = material("Trim", "#e2d5b5")
        glass = material("Window", "#395b6b", .2)
        box("Walls", (0, 0, height/2), (width, depth, height), base)
        rise = size*.22
        vertices = [(-width/2,-depth/2,height),(width/2,-depth/2,height),(0,-depth/2,height+rise),
                    (-width/2,depth/2,height),(width/2,depth/2,height),(0,depth/2,height+rise)]
        mesh = bpy.data.meshes.new("Gable mesh")
        mesh.from_pydata(vertices, [], [(1,2,0),(5,4,3),(2,5,3,0),(4,5,2,1),(3,4,1,0)])
        mesh.update()
        obj = bpy.data.objects.new("Gable roof", mesh)
        bpy.context.collection.objects.link(obj)
        obj.data.materials.append(roof)
        box("Door frame", (0,-depth/2-.02,height*.34), (width*.24,.08,height*.68), trim)
        box("Door", (0,-depth/2-.065,height*.32), (width*.20,.03,height*.64), roof)
        for x in [-width*.32,width*.32]:
            box("Window trim", (x,-depth/2-.02,height*.60), (width*.19,.08,height*.30), trim)
            box("Window pane", (x,-depth/2-.065,height*.60), (width*.15,.03,height*.24), glass)
    else:
        raise ValueError("Unknown local preset")
    bpy.context.scene.cursor.location = (0, 0, 0)
    print("ASSET_FORGE_PROGRESS Local geometry and materials ready", flush=True)
    bpy.ops.wm.save_as_mainfile(filepath=config["blend"])
    bpy.ops.export_scene.gltf(filepath=config["glb"], export_format='GLB', export_apply=True)
    print("ASSET_FORGE_EXPORT_OK", flush=True)

if __name__ == "__main__":
    with open(sys.argv[sys.argv.index("--")+1], encoding="utf-8") as handle:
        build(json.load(handle))
