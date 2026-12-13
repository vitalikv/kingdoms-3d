"""Export the animated bases and render three looping WebP views of the walk."""

import sys
from math import radians
from pathlib import Path

import bpy
from mathutils import Vector

sys.path.insert(0, str(Path(__file__).resolve().parent))
from walk_webp import render_cycle


root = Path(__file__).resolve().parents[1]
output = root / "docs" / "units"
bpy.ops.wm.open_mainfile(filepath=str(root / "tools" / "workers.blend"), use_scripts=False)
scene = bpy.context.window.scene = bpy.data.scenes["Bases"]
bases = [scene.objects["Base_Male"], scene.objects["Base_Female"]]
scene.frame_set(scene.frame_start)

# Blender shares bone names across rigs. Give each track a unique target in Three.js.
bpy.ops.object.select_all(action="DESELECT")
for base in bases:
    base.select_set(True)
    prefix = base.name.removeprefix("Base_")
    rig = scene.objects[prefix + "Rig"]
    rig.select_set(True)
    for bone in rig.data.bones:
        bone.name = prefix + "_" + bone.name
    for part in rig.children:
        if not part.hide_render:
            part.select_set(True)

bpy.ops.export_scene.gltf(
    filepath=str(output / "base-walk.glb"),
    use_active_scene=True,
    use_selection=True,
    export_animations=True,
    export_animation_mode="ACTIONS",
    export_frame_range=True,
    export_force_sampling=True,
    export_optimize_animation_keep_anim_armature=False,
    export_normals=False,
    export_vertex_color="ACTIVE",
)


def render_walk(view, angle, spacing, width):
    for base, sign in zip(bases, (-1, 1)):
        base.rotation_euler.z = radians(angle)
        base.location.x = spacing * sign
    scene.camera.data.ortho_scale = width / 540
    scene.render.resolution_x = width
    scene.render.resolution_y = 1080
    render_cycle(scene, output / f"base-walk-{view}.webp")


scene.cycles.samples = 12
scene.render.resolution_percentage = 100
scene.render.image_settings.file_format = "WEBP"
scene.render.image_settings.color_mode = "RGB"
scene.render.image_settings.quality = 91
scene.camera.location = (0, -6, 1.21)
scene.camera.rotation_euler = (Vector((0, 0, 0.90)) - scene.camera.location).to_track_quat("-Z", "Y").to_euler()
render_walk("front", 0, 0.44, 1080)
render_walk("side", 90, 0.54, 1200)
render_walk("back", 180, 0.44, 1080)
