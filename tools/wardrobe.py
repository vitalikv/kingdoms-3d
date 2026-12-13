"""Build the fittings and the reusable part library from workers.blend without saving it."""

import sys
from math import radians
from pathlib import Path

import bpy
from mathutils import Matrix, Quaternion, Vector

sys.path.insert(0, str(Path(__file__).resolve().parent))
from walk_webp import render_cycle


root = Path(__file__).resolve().parents[1]
output = root / "docs" / "units"
bpy.ops.wm.open_mainfile(filepath=str(root / "tools" / "workers.blend"), use_scripts=False)
library = bpy.data.scenes["Wardrobe"]
scene = bpy.context.window.scene = bpy.data.scenes["Bases"]
for base in ("Base_Male", "Base_Female"):
    for obj in scene.objects[base].children_recursive:
        obj.hide_render = True

# The five original outfits. Each slot can also use its own key.
LOOKS = {
    "Boris": ("M", "Beard Top Bottom Shoes Strap Belt Collar Cuffs PropL"),
    "Daria": ("F", "Hat Top Bottom Shoes Belt Cuffs"),
    "Prokhor": ("M", "Beard Hat Top Bottom Shoes Apron Belt Collar Cuffs PropL"),
    "Yaroslav": ("M", "Hat Top Bottom Shoes Strap Belt Cloak Back PropR GripL"),
    "Ratmir": ("M", "Beard Hat Top Bottom Shoes Surcoat Belt Collar PropL PropR"),
}
KINDS = {"M": "Male", "F": "Female"}


def outfit(name):
    body, slots = LOOKS[name]
    choices = dict.fromkeys(["Face", "Hair", *slots.split()], name)
    if name in ("Boris", "Prokhor"):
        choices["GloveR"] = "Leather"
    return body, choices


def resolve(body, choices):
    rig = library.objects["Parts" + KINDS[body]]
    # Keep the requested appearance intact while resolving fitted hair, gloves and skin.
    selected = dict(choices)
    if "Hat" in selected and "Hair" in selected:
        selected["UnderHat"] = selected.pop("Hair")
    for side in "LR":
        if "Prop" + side in selected:
            prop = library.objects[f"{body}_Prop{side}_{selected['Prop' + side]}"]
            selected["Grip" + side] = prop["grip"]
        if "Grip" + side in selected:
            selected.pop("Glove" + side, None)
    parts = [library.objects[f"{body}_{slot}_{key}"] for slot, key in selected.items()]
    covered = {zone for part in parts for zone in part.get("covers", "").split()}
    parts.extend(o for o in rig.children if o.get("base") and o["slot"] not in covered)
    return parts


def grip_pose(rig, part):
    side = part["slot"][-1]
    upper = Quaternion(part["upper"])
    forearm = Quaternion(part["fore"])
    # The grip stores rest-relative rotations in Blender armature space (w, x, y, z).
    joints = [("UpperArm", upper), ("Forearm", upper.inverted() @ forearm), ("Hand", Quaternion())]
    for segment, rotation in joints:
        bone = rig.pose.bones[segment + "_" + side]
        axes = bone.bone.matrix_local.to_quaternion()
        bone.rotation_quaternion = axes.inverted() @ rotation @ axes


def tint_skin(mesh, tone):
    mask = mesh.attributes.get("_skin")
    if mask is None:
        return
    if tone:
        colors = mesh.color_attributes.active_color.data
        for loop in mesh.loops:
            if mask.data[loop.vertex_index].value:
                point = colors[loop.index]
                point.color_srgb = (*(min(1, a * b) for a, b in zip(point.color_srgb, tone)), 1)
    mesh.attributes.remove(mask)


def make_actor(name, body, pieces):
    bpy.ops.object.select_all(action="DESELECT")
    template = library.objects["Parts" + KINDS[body]]
    rig = template.copy()
    rig.name = name + "Rig"
    rig.data = template.data.copy()
    rig.data.pose_position = "POSE"
    rig.location.x = 0
    rig.animation_data_clear()
    scene.collection.objects.link(rig)
    for bone in rig.pose.bones:
        bone.matrix_basis = Matrix.Identity(4)
    tone = next(part for part in pieces if part["slot"] == "Face").get("skinTone")
    for part in pieces:
        if part["slot"].startswith("Grip"):
            grip_pose(rig, part)
        obj = part.copy()
        obj.data = part.data.copy()
        tint_skin(obj.data, tone)
        obj.parent = rig
        obj.modifiers[0].object = rig
        obj.hide_render = False
        scene.collection.objects.link(obj)
        obj.hide_set(False)
        obj.select_set(True)
        bpy.context.view_layer.objects.active = obj
    bpy.context.view_layer.update()
    bpy.ops.object.join()
    mesh = bpy.context.active_object
    mesh.name = name
    mesh.data.name = name
    mesh.id_properties_clear()
    rig["parts"] = " ".join(part.name for part in pieces)
    return rig


def walk(rig, body, parts):
    src = library.objects["Parts" + KINDS[body]]
    action = src.animation_data.action.copy()
    action.name = rig.name.removesuffix("Rig") + "Walk"
    bag = action.layers[0].strips[0].channelbags[0]
    # A carried prop follows the hand. Keep a little shoulder swing from the base walk.
    for part in parts:
        if not part["slot"].startswith("Grip"):
            continue
        side = part["slot"][-1]
        for bone in ("UpperArm", "Forearm", "Hand"):
            pose = rig.pose.bones[bone + "_" + side]
            path = pose.path_from_id("rotation_quaternion")
            for curve in bag.fcurves:
                if curve.data_path == path:
                    for key in curve.keyframe_points:
                        x = pose.rotation_quaternion[curve.array_index]
                        key.co.y = x + (key.co.y - x) * (0.12 if bone == "UpperArm" else 0.0)
                    curve.update()
    rig.animation_data_create()
    rig.animation_data.action = action
    rig.animation_data.action_slot = action.slots[0]


def export_glb(filename, rigs, catalog=False, game=False):
    bpy.ops.object.select_all(action="DESELECT")
    for rig, prefix in rigs:
        rig.data.pose_position = "POSE"
        rig.select_set(True)
        for obj in rig.children:
            obj.hide_set(False)
            obj.select_set(True)
        # GLTFLoader needs distinct animation targets across the scene.
        for bone in rig.data.bones:
            bone.name = prefix + "_" + bone.name
    bpy.context.scene.frame_set(0)
    bpy.ops.export_scene.gltf(
        filepath=str((root / "src" / "assets" if game else output) / filename),
        use_active_scene=True,
        use_selection=True,
        export_animations=True,
        export_animation_mode="ACTIONS",
        export_frame_range=True,
        export_force_sampling=True,
        export_optimize_animation_keep_anim_armature=False,
        export_rest_position_armature=catalog,
        export_current_frame=True,
        export_attributes=catalog,
        export_extras=True,
        export_normals=False,
        export_materials="NONE" if game else "EXPORT",
        export_vertex_color="ACTIVE",
    )


def game_poses(rig):
    # Non-root glTF joints keep the local axes of their Blender parents.
    # Bake the local rotations once, including the rest transform of each bone.
    for part in rig.children:
        if not part["slot"].startswith("Grip"):
            continue
        grip_pose(rig, part)
        side = part["slot"][-1]
        for segment in ("UpperArm", "Forearm", "Hand"):
            pose = rig.pose.bones[segment + "_" + side]
            rest = pose.bone.parent.matrix_local.inverted() @ pose.bone.matrix_local
            q = (rest.to_quaternion() @ pose.rotation_quaternion).normalized()
            part[segment] = [q.x, q.y, q.z, q.w]
            pose.matrix_basis = Matrix.Identity(4)
        del part["upper"], part["fore"]


def export_parts(game=False):
    bpy.context.window.scene = library
    rigs = []
    for kind in KINDS.values():
        rig = library.objects["Parts" + kind]
        rig.location.x = 0
        if game:
            game_poses(rig)
            if kind == "Female":
                # The skirt and the linen shorts have different cloth motion.
                track = rig.animation_data.nla_tracks.new()
                track.strips.new("FemaleWalk", 0, bpy.data.actions["FemaleWalk"])
                track.mute = True
        rigs.append((rig, kind))
    export_glb("wardrobe.glb", rigs, catalog=True, game=game)


def build(outfits):
    actors = {}
    for name, (body, choices) in outfits.items():
        parts = resolve(body, choices)
        rig = make_actor(name, body, parts)
        actors[name] = (rig, body, parts)
    return actors


def layout(actors, positions, angles):
    for (rig, _, _), x, angle in zip(actors.values(), positions, angles, strict=True):
        rig.location = (x, 0, 0)
        rig.rotation_euler.z = radians(angle)


def camera(width, height, scale, center=0.95, tilt=0.25):
    cam = scene.camera
    cam.location = (0, -6, center + tilt)
    cam.rotation_euler = (Vector((0, 0, center)) - cam.location).to_track_quat("-Z", "Y").to_euler()
    cam.data.ortho_scale = scale
    scene.render.resolution_x = width
    scene.render.resolution_y = height


def still(file):
    scene.render.filepath = str(output / file)
    bpy.ops.render.render(write_still=True, scene=scene.name)


def portraits(actors, directory=output / "outfit-portraits", filenames=None, size=384):
    directory.mkdir(exist_ok=True)
    scene.render.film_transparent = True
    scene.objects["Backdrop"].hide_render = True
    scene.render.image_settings.color_mode = "RGBA"
    for name, (rig, body, _) in actors.items():
        camera(size, size, 0.52, 1.535 if body == "F" else 1.645, 0.065)
        scene.camera.location.x = rig.location.x
        filename = filenames[name] if filenames else name
        still(directory / f"{filename}.webp")
    scene.render.film_transparent = False
    scene.objects["Backdrop"].hide_render = False
    scene.render.image_settings.color_mode = "RGB"


def render_variants():
    # Use the same resolver for mixed clothing, uncovered hair and empty hands.
    changes = {
        "Boris": dict(Hair="Yaroslav", Top="Prokhor", Bottom="Boris", Belt="Boris", Shoes="Yaroslav"),
        "Daria": dict(Top="Boris", Bottom="Boris", Belt="Boris", Shoes="Boris", Collar="Boris"),
        "Prokhor": dict(Beard="Prokhor", Top="Boris", Bottom="Ratmir", Belt="Prokhor", Collar="Prokhor", Shoes="Prokhor"),
        "Yaroslav": dict(Top="Yaroslav", Bottom="Yaroslav", Belt="Yaroslav", Shoes="Boris"),
        "Ratmir": dict(Beard="Boris", Top="Ratmir", Bottom="Prokhor", Belt="Ratmir", Shoes="Ratmir"),
    }
    outfits = {}
    for name, slots in changes.items():
        choices = {"Face": name, "Hair": name, **slots}
        outfits[name + "Variant"] = (LOOKS[name][0], choices)
    actors = build(outfits)
    layout(actors, [-1.84, -0.92, 0, 0.92, 1.84], [12, -12, -12, 14, -14])
    camera(2400, 1060, 4.69)
    still("outfits-mixed.webp")
    for rig, _, _ in actors.values():
        bpy.data.objects.remove(rig.children[0], do_unlink=True)
        bpy.data.objects.remove(rig, do_unlink=True)


scene.cycles.samples = 18
scene.render.resolution_percentage = 100
scene.render.image_settings.file_format = "WEBP"
scene.render.image_settings.color_mode = "RGB"
scene.render.image_settings.quality = 94


def starters():
    actors = build({name: outfit(name) for name in LOOKS})
    layout(actors, [-2.54, -1.32, -0.22, 1.21, 2.37], [14, -10, -10, 15, -14])
    return actors


def previews(render_images):
    if render_images:
        render_variants()
    actors = starters()
    if render_images:
        portraits(actors)
        camera(2880, 1000, 6.20)
        still("outfits.webp")
        layout(actors, [-2.35, -1.14, 0.13, 1.22, 2.44], [180] * 5)
        still("outfits-back.webp")
        layout(actors, [-2.54, -1.32, -0.22, 1.21, 2.37], [14, -10, -10, 15, -14])

    for rig, body, parts in actors.values():
        walk(rig, body, parts)
    export_glb("outfits.glb", [(rig, name) for name, (rig, _, _) in actors.items()])
    if render_images:
        scene.cycles.samples = 12
        scene.render.image_settings.quality = 91
        camera(2048, 704, 6.28, 0.925)
        render_cycle(scene, output / "outfits-walk.webp")
    export_parts()


if __name__ == "__main__":
    if "--game" in sys.argv:
        export_parts(game=True)
    else:
        previews("--glb-only" not in sys.argv)
