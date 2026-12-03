import bpy, json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PARAMS = ROOT / 'public' / 'generated' / 'params.json'
OUT = ROOT / 'public' / 'generated' / 'model.glb'

data = json.loads(PARAMS.read_text())
color_name = data.get('color', 'red')
scale = data.get('scale', [1, 1, 1])

colors = {
    'red': (0.55, 0.02, 0.015, 1.0),
    'blue': (0.02, 0.08, 0.65, 1.0),
    'green': (0.03, 0.45, 0.08, 1.0),
    'yellow': (0.8, 0.55, 0.03, 1.0),
    'purple': (0.35, 0.05, 0.5, 1.0)
}

bpy.ops.object.select_all(action='SELECT')
bpy.ops.object.delete(use_global=False)

bpy.ops.mesh.primitive_cube_add(size=2, location=(0, 0, float(scale[2])))
cube = bpy.context.active_object
cube.name = 'GEO_TestCube'
cube.scale = scale
bevel = cube.modifiers.new('Bevel', 'BEVEL')
bevel.width = 0.12
bevel.segments = 4

mat = bpy.data.materials.new('MAT_TestPaint')
mat.use_nodes = True
bsdf = mat.node_tree.nodes.get('Principled BSDF')
bsdf.inputs['Base Color'].default_value = colors.get(color_name, colors['red'])
bsdf.inputs['Roughness'].default_value = 0.3
bsdf.inputs['Metallic'].default_value = 0.05
cube.data.materials.append(mat)

bpy.context.view_layer.objects.active = cube
cube.select_set(True)

bpy.ops.export_scene.gltf(
    filepath=str(OUT),
    export_format='GLB',
    use_selection=True,
    export_apply=True
)

print('ASSET_FORGE_EXPORT_OK', OUT)