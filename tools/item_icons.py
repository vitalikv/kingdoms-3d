"""Create the inventory atlas from the same vertex-painted parts as the game."""

import json
import sys
from math import radians
from pathlib import Path

import bmesh
import bpy
import numpy as np
from mathutils import Euler, Matrix, Vector

sys.path.insert(0, str(Path(__file__).resolve().parent))
from wardrobe import camera, library, root, scene, still


def is_item(part):
    slot = part.get("slot", "")
    if part.type != "MESH" or part.get("base") or slot in ("Face", "Hair", "Beard", "UnderHat", "GloveR"):
        return False
    if slot.startswith("Grip") and part.name != "M_GripL_Yaroslav":
        return False
    return not (part.name.startswith("F_") and part.name.endswith("_Boris"))


def place(part, x, z):
    obj = bpy.data.objects.new("Icon", part.data.copy())
    scene.collection.objects.link(obj)
    mesh = obj.data
    slot = part["slot"]
    # Omit skin baked into the sleeves and bring the two cuffs together.
    if mesh.attributes.get("_skin") or part.name == "F_Top_Daria":
        bm = bmesh.new()
        bm.from_mesh(mesh)
        mask = bm.verts.layers.float.get("_skin")
        skin = [v for v in bm.verts if (v[mask] > 0.5 if mask else v.co.z > 1.45)]
        bmesh.ops.delete(bm, geom=skin, context="VERTS")
        bm.to_mesh(mesh)
        bm.free()
    if slot == "Cuffs":
        for v in mesh.vertices:
            v.co.x += -0.245 if v.co.x > 0 else 0.245

    angles = {
        "M_PropL_Boris": (0, 237, 0), "M_PropR_Ratmir": (0, 207, 10),
        "M_PropL_Ratmir": (0, -8, -60), "M_GloveL_Leather": (0, 156, -85),
        "M_GripL_Yaroslav": (0, 170, -80),
    }
    default = {"Shoes": (16, -6, -37), "Cuffs": (25, 16, -27), "Hat": (16, 0, -27),
               "Belt": (18, 8, -18), "Back": (0, 0, 180), "Cloak": (4, 0, 153)}
    rotation = angles.get(part.name, default.get(slot, (9, -5, -12)))
    turn = Euler(tuple(radians(v) for v in rotation), "ZYX").to_matrix()
    if part.name in ("M_PropL_Prokhor", "M_PropR_Yaroslav"):
        # Face the broad side of the silhouette towards the thumbnail camera.
        _, axes = np.linalg.eigh(np.cov(np.array([v.co[:] for v in mesh.vertices]).T))
        up = Vector(axes[:, 2])
        if up.z < 0:
            up.negate()
        right = Vector(axes[:, 1])
        turn = Matrix.Rotation(radians(36), 3, "Y") @ Matrix((right, up.cross(right), up))
    points = [turn @ v.co for v in mesh.vertices]
    low = Vector(min(p[i] for p in points) for i in range(3))
    high = Vector(max(p[i] for p in points) for i in range(3))
    mid = (low + high) * 0.5
    scale = 0.91 / max(high.x - low.x, high.z - low.z)
    for vertex, p in zip(mesh.vertices, points, strict=True):
        vertex.co = (p - mid) * scale
    obj.scale = (0.25, 0.25, 0.25)
    obj.location = (x, 0, z)
    mesh.update()


assets = root / "src" / "assets"
parts = sorted((part for part in library.objects if is_item(part)), key=lambda o: o.name)
columns = 8
rows = (len(parts) + columns - 1) // columns
for i, part in enumerate(parts):
    place(part, (i % columns - (columns - 1) * 0.5) * 0.25, 1.45 + ((rows - 1) * 0.5 - i // columns) * 0.25)

camera(columns * 128, rows * 128, columns * 0.25, 1.45, 0)
scene.render.film_transparent = True
scene.objects["Backdrop"].hide_render = True
scene.render.image_settings.color_mode = "RGBA"
scene.render.image_settings.quality = 97
scene.view_settings.exposure += 0.75
scene.cycles.samples = 32
still(assets / "items.webp")
metadata = {"columns": columns, "rows": rows, "keys": [part.name for part in parts]}
(assets / "items.json").write_text(json.dumps(metadata, indent=2) + "\n", encoding="utf-8")
