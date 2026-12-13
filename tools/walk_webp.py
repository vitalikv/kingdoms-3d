"""Assemble a looping WebP from the opaque frames rendered by Blender."""

from pathlib import Path
from tempfile import TemporaryDirectory

import bpy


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


def render_cycle(scene, target):
    width = scene.render.resolution_x
    size = uint24(width - 1) + uint24(scene.render.resolution_y - 1)
    fps = scene.render.fps / scene.render.fps_base
    frames = []
    with TemporaryDirectory(dir=target.parent) as tmp:
        path = Path(tmp) / "frame.webp"
        scene.render.filepath = str(path)
        # The last pose duplicates the first. Use rounded timestamps to preserve the duration.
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
    target.write_bytes(data)
