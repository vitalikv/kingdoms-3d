"""Export the animated bases and render three looping WebP views of the walk."""

from math import radians
from pathlib import Path
from tempfile import TemporaryDirectory

import bpy
from mathutils import Vector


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


def uint24(value):
    return value.to_bytes(3, "little")


def chunk(name, data):
    return name + len(data).to_bytes(4, "little") + data + bytes(len(data) % 2)


def still_chunks(path):
    # Blender writes a still WebP. Reuse its compressed image and colour profile.
    data = path.read_bytes()
    chunks = {}
    offset = 12
    while offset < len(data):
        size = int.from_bytes(data[offset + 4:offset + 8], "little")
        end = offset + 8 + size + size % 2
        chunks[data[offset:offset + 4]] = data[offset:end]
        offset = end
    return chunks


def render_walk(view, angle, spacing, width):
    for base, sign in zip(bases, (-1, 1)):
        base.rotation_euler.z = radians(angle)
        base.location.x = spacing * sign
    scene.camera.data.ortho_scale = width / 540
    scene.render.resolution_x = width
    scene.render.resolution_y = 1080
    size = uint24(width - 1) + uint24(scene.render.resolution_y - 1)
    fps = scene.render.fps / scene.render.fps_base
    frames = []
    with TemporaryDirectory(dir=output) as tmp:
        path = Path(tmp) / "frame.webp"
        scene.render.filepath = str(path)
        # The last pose duplicates the first. Round timestamps, not the frame period.
        for i, frame in enumerate(range(scene.frame_start, scene.frame_end)):
            scene.frame_set(frame)
            bpy.ops.render.render(write_still=True, scene=scene.name)
            still = still_chunks(path)
            if i == 0:
                profile = still.get(b"ICCP", b"")
            duration = round((i + 1) * 1000 / fps) - round(i * 1000 / fps)
            header = bytes(6) + size + uint24(duration) + b"\x02"  # Replace the full canvas.
            frames.append(chunk(b"ANMF", header + still[b"VP8 "]))

    flags = 0x02 | (0x20 if profile else 0)
    canvas = chunk(b"VP8X", bytes([flags, 0, 0, 0]) + size)
    loop = chunk(b"ANIM", bytes(6))
    data = chunk(b"RIFF", b"WEBP" + canvas + profile + loop + b"".join(frames))
    (output / f"base-walk-{view}.webp").write_bytes(data)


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
