"""Export the town hall from the edited Blender source without saving any changes."""
from pathlib import Path
import sys
import bpy

root = Path(__file__).resolve().parents[1]
bpy.ops.wm.open_mainfile(filepath=str(root / 'tools' / 'town-hall.blend'), use_scripts=False)
scene = bpy.context.scene
if '--preview' in sys.argv:
    scene.render.filepath = str(root / 'docs' / 'buildings' / 'town-hall.webp')
    bpy.ops.render.render(write_still=True)

bpy.ops.object.select_all(action='DESELECT')
for obj in scene.collection.objects:
    if obj.type == 'MESH':
        obj.select_set(True)
        bpy.context.view_layer.objects.active = obj
bpy.ops.object.join()
hall = bpy.context.object
hall.name = hall.data.name = 'TownHall'
print('TownHall triangles:', len(hall.data.loop_triangles))
# The exporter writes COLOR_0 separately. Keep the atlas link direct.
tree = hall.data.materials[0].node_tree
texture = next(node for node in tree.nodes if node.type == 'TEX_IMAGE')
shader = next(node for node in tree.nodes if node.type == 'BSDF_PRINCIPLED')
tree.links.new(texture.outputs[0], shader.inputs['Base Color'])
bpy.ops.export_scene.gltf(
    filepath=str(root / 'src' / 'assets' / 'town-hall.glb'), export_format='GLB',
    use_selection=True, export_yup=True, export_image_format='JPEG', export_image_quality=85,
    export_vertex_color='ACTIVE', export_normals=False, export_animations=False)
