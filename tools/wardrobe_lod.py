"""Export skinned distance variants from Wardrobe in memory. Keep the source .blend intact."""

import sys
from pathlib import Path

import bpy

sys.path.insert(0, str(Path(__file__).resolve().parent))
import wardrobe


# Keep the main outline of clothing, hands and carried objects longer than fine relief.
RATIOS = {
    "Face": (.15, .028), "Hair": (.21, .044), "UnderHat": (.21, .044), "Beard": (.24, .047),
    "Top": (.44, .105), "Torso": (.40, .10), "Legs": (.41, .105), "Bottom": (.51, .135),
    "Shoes": (.28, .052), "Belt": (.23, .042), "Hat": (.47, .124),
    "Arm": (.44, .13), "Palm": (.26, .055), "Grip": (.28, .062), "Glove": (.26, .055),
    "Prop": (.49, .15), "Cloak": (.48, .13), "Surcoat": (.42, .11),
}


def export(level):
    # Re-open for each level so errors do not accumulate through successive simplifications.
    bpy.ops.wm.open_mainfile(filepath=str(wardrobe.root / "tools" / "workers.blend"), use_scripts=False)
    scene = bpy.context.window.scene = bpy.data.scenes["Wardrobe"]
    bpy.ops.object.select_all(action="DESELECT")
    for kind in wardrobe.KINDS.values():
        rig = scene.objects["Parts" + kind]
        rig.location.x = 0
        rig.data.pose_position = "REST"
        for bone in rig.data.bones:
            bone.name = kind + "_" + bone.name
        for obj in rig.children:
            obj.hide_set(False)
            obj.select_set(True)
            bpy.context.view_layer.objects.active = obj
            modifier = obj.modifiers.new("Distance", 'DECIMATE')
            modifier.use_collapse_triangulate = True
            slot = obj["slot"].removesuffix("L").removesuffix("R")
            modifier.ratio = RATIOS.get(slot, (.36, .088))[level - 1]
            bpy.ops.object.modifier_move_to_index(modifier=modifier.name, index=0)
            bpy.ops.object.modifier_apply(modifier=modifier.name)
            obj.data.validate()
            obj.data.update()
            if not obj.data.polygons or not obj.data.color_attributes.active_color:
                raise RuntimeError("Lost geometry or vertex colors in " + obj.name)
            obj.select_set(False)
    for obj in scene.objects:
        obj.select_set(True)
    bpy.ops.export_scene.gltf(
        filepath=str(wardrobe.root / "src" / "assets" / f"wardrobe-lod{level}.glb"),
        use_active_scene=True, use_selection=True, export_animations=False,
        export_rest_position_armature=True, export_attributes=True, export_normals=False,
        export_materials="NONE", export_vertex_color="ACTIVE",
    )


for lod in (1, 2):
    export(lod)
