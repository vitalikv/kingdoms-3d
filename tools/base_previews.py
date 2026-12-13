"""Export both bases in their rest pose and render the views for docs/units."""

from math import radians
from pathlib import Path

import bpy
from mathutils import Vector


root = Path(__file__).resolve().parents[1]
output = root / "docs" / "units"
bpy.ops.wm.open_mainfile(filepath=str(root / "tools" / "workers.blend"), use_scripts=False)
scene = bpy.context.window.scene = bpy.data.scenes["Bases"]
male = scene.objects["Base_Male"]
female = scene.objects["Base_Female"]
camera = scene.camera

# Detach the meshes in memory so the static GLB and the linked copies use
# the original geometry, without any bones or pose from the walk cycle.
bpy.ops.object.select_all(action="DESELECT")
for base, name in [(male, "MaleRig"), (female, "FemaleRig")]:
    rig = scene.objects[name]
    base.select_set(True)
    for part in rig.children:
        part.modifiers.remove(part.modifiers[name])
        part.parent = base
        if not part.hide_render:
            part.select_set(True)
    bpy.data.objects.remove(rig, do_unlink=True)

bpy.ops.export_scene.gltf(
    filepath=str(output / "base-bodies.glb"),
    use_active_scene=True,
    use_selection=True,
    export_animations=False,
    export_normals=False,
    export_vertex_color="ACTIVE",
)


def render(name, width, height, center, tilt):
    camera.location = (0, -6, center + tilt)
    camera.rotation_euler = (Vector((0, 0, center)) - camera.location).to_track_quat("-Z", "Y").to_euler()
    camera.data.ortho_scale = width / 1000
    scene.render.resolution_x = width
    scene.render.resolution_y = height
    scene.render.filepath = str(output / f"{name}.webp")
    bpy.ops.render.render(write_still=True, scene=scene.name)


def three_views(base, name):
    # Linked copies keep the original meshes and show all three angles at the same scale.
    copies = []
    for x, angle in [(-0.70, 0), (0, 90), (0.70, 180)]:
        pivot = base.copy()
        pivot.location = (x, 0, 0)
        pivot.rotation_euler.z = radians(angle)
        scene.collection.objects.link(pivot)
        copies.append(pivot)
        for part in base.children:
            if part.hide_render:
                continue
            obj = part.copy()
            obj.parent = pivot
            scene.collection.objects.link(obj)
            copies.append(obj)
    render(name, 2420, 2100, 0.93, 0.18)
    for obj in reversed(copies):
        bpy.data.objects.remove(obj, do_unlink=True)


# All changes below affect only this Blender session.
male.rotation_euler.z = radians(12)
female.rotation_euler.z = radians(-14)
render("base-bodies", 2100, 2100, 0.94, 0.45)

male.location = (-0.27, 0, 0)
female.location = (0.27, 0, 0.10)
render("base-faces", 1080, 490, 1.65, 0.04)

male.location.x = -4
female.location.x = 4
three_views(male, "base-male")
three_views(female, "base-female")
