"""Render the five unit portraits from workers.blend without saving the scene."""

from math import radians
from pathlib import Path

import bpy
from mathutils import Vector


root = Path(__file__).resolve().parents[1]
output = root / "src" / "assets" / "portraits"
output.mkdir(exist_ok=True)
bpy.ops.wm.open_mainfile(filepath=str(root / "tools" / "workers.blend"), use_scripts=False)
scene = bpy.context.window.scene = bpy.data.scenes["Scene"]
scene.render.engine = "CYCLES"
scene.cycles.samples = 32
scene.cycles.max_bounces = 3
scene.render.resolution_x = scene.render.resolution_y = 192
scene.render.resolution_percentage = 100
scene.render.film_transparent = True
scene.render.image_settings.file_format = "WEBP"
scene.render.image_settings.color_mode = "RGBA"
scene.render.image_settings.quality = 94
scene.view_settings.look = "AgX - Medium High Contrast"
scene.world = bpy.data.worlds.new("Studio")
scene.world.color = (0.55, 0.62, 0.72)

for obj in scene.objects:
    if obj.type == "ARMATURE":
        obj.data.pose_position = "REST"
        obj.location = (0, 0, 0)
    if obj.type == "MESH":
        obj.hide_render = True

bpy.ops.object.camera_add(rotation=(radians(90), 0, 0))
camera = scene.camera = bpy.context.object
camera.data.type = "ORTHO"
camera.data.ortho_scale = 0.48


def softbox(location, color, power, size):
    bpy.ops.object.light_add(type="AREA", location=location)
    light = bpy.context.object
    light.rotation_euler = (Vector((0, 0, 1.6)) - light.location).to_track_quat("-Z", "Y").to_euler()
    light.data.color = color
    light.data.energy = power
    light.data.size = size


softbox((-1.4, -2.2, 3.2), (1, 0.82, 0.63), 110, 1.4)
softbox((1.5, -1.7, 1.8), (0.73, 0.88, 1), 55, 1.6)
softbox((0.6, 1.2, 2.8), (1, 0.81, 0.53), 155, 1.0)

for name in ("Woodcutter", "Farmer", "Miner", "Archer", "Swordsman"):
    model = scene.objects[name]
    model.hide_render = False
    top = max(v.co.z for v in model.data.vertices)
    camera.location = (0, -3, top - 0.21)
    scene.render.filepath = str(output / f"{name}.webp")
    bpy.ops.render.render(write_still=True)
    model.hide_render = True
