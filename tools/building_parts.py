"""Shared timber, masonry and atlas for the town hall and village. Run in Blender."""
from pathlib import Path
from math import cos, sin, tau

import bpy
import numpy as np
from mathutils import Vector as V

ROOT = Path(__file__).resolve().parents[1]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.context.preferences.filepaths.save_version = 0

# One texture and one draw per pass. The small inset keeps neighbouring materials
# out of the texture samples at the edges of a face.
TILES = ['rubble', 'shingles', 'boards', 'oak', 'lime', 'glass', 'slate', 'cloth', 'plain']
SIZE = 384
INSET = 8


def rgb(code):
    return np.array(tuple(bytes.fromhex(code))) / 255.


def atlas():
    random = np.random.default_rng(4130)
    y, x = np.indices((SIZE, SIZE)) / SIZE

    def noise(w, h):
        field = random.standard_normal((h + 1, w + 1))
        u, v = x * w, y * h
        i, j = u.astype(int), v.astype(int)
        a, b = u - i, v - j
        lower = field[j, i] * (1-a) + field[j, i+1] * a
        upper = field[j+1, i] * (1-a) + field[j+1, i+1] * a
        return lower * (1-b) + upper * b

    grit = noise(506, 506) * .046 + noise(130, 130) * .044 + noise(43, 41) * .038
    stains = noise(14, 14) * .059 + noise(5, 6) * .045
    canvas = np.ones((3*SIZE, 3*SIZE, 4), dtype=np.float32)

    def paint(name, value, base):
        j, i = divmod(TILES.index(name), 3)
        canvas[j*SIZE:(j+1)*SIZE, i*SIZE:(i+1)*SIZE, :3] = value[:, :, None] * rgb(base)

    # Uneven lime joints, chipped edges and a narrow highlight along each stone.
    warp = noise(48, 39)
    v = y*12 + .034*noise(13, 14) + .019*warp + .11*grit
    row = np.floor(v)
    u = x*10 + .5*(row % 2) + .12*noise(7, 7) + .02*warp + .1*grit
    edge = np.minimum(.5 - abs(u % 1 - .5), (.5 - abs(v % 1 - .5)) * .62)
    variation = random.uniform(.82, 1.14, (16, 16))[row.astype(int), np.floor(u).astype(int)]
    blocks = np.where(edge < .02, .55, variation + np.where(edge < .042, np.where(v % 1 > .5, .15, -.17), 0.))
    paint('rubble', blocks + grit*1.35 + stains, '998973')
    paint('lime', .98 + grit*.65 + stains*.55, 'ecdbba')

    # Offset, overlapping courses with curved lower edges.
    for name, base, count, rows in [('shingles', 'a65335', 36, 16), ('slate', '405260', 18, 12)]:
        v = y*rows + .012*warp
        u = x*count + .5*(np.floor(v) % 2)
        lip = v % 1 - .5*(u % 1 - .5)**2
        u = np.where(lip < 0, u+.5, u)
        h = lip % 1
        tone = random.uniform(.84, 1.12, (rows+3, count+3))[np.floor(v - (lip < 0)).astype(int), np.floor(u).astype(int)]
        tone *= np.where(h < .045, 1.17, 1.05 - .32*h**3)
        tone *= np.where(u % 1 < .06, .60, np.where(u % 1 < .115, 1.11, 1.))
        paint(name, tone + grit*.84 + stains, base)

    grain = np.sin(x * 810 + 4*noise(12, 4) + 2*noise(44, 9))
    wood = .99 + grain*.056 + noise(225, 7)*.14 + noise(79, 6)*.11 + grit + stains
    seam = (x*14 + .008*warp) % 1
    paint('oak', wood, '795034')
    paint('boards', wood * np.where(seam < .052, .38, np.where(seam < .10, 1.24, 1)), 'ab7344')
    a, b = (x*4+y*6) % 1, (x*4-y*6) % 1
    panes = random.uniform(.68, 1.25, (12, 14))[np.floor(x*4+y*6).astype(int), np.floor(x*4-y*6).astype(int)]
    paint('glass', np.where(np.minimum(a, b) < .113, .34, panes*(.7+.37*y)) + grit*.48, '577583')
    paint('cloth', .94 + .067*np.sin(23*x+.34*warp) + grit*.62, 'fffdf6')
    paint('plain', .965 + grit*.24, 'ffffff')

    image = bpy.data.images.new('TownHall', width=3*SIZE, height=3*SIZE, alpha=False)
    # A byte-backed Blender image accepts display RGB values directly.
    canvas[:, :, :3] = np.clip(canvas[:, :, :3], 0, 1)
    image.pixels.foreach_set(canvas.ravel())
    image.file_format = 'JPEG'
    image.pack()
    return image


mat = bpy.data.materials.new('TownHall')
mat.use_backface_culling = False
nodes, links = mat.node_tree.nodes, mat.node_tree.links
texture = nodes.new('ShaderNodeTexImage')
texture.location = (-750, 220)
texture.image = atlas()
tint = nodes.new('ShaderNodeVertexColor')
tint.layer_name = 'Tint'
tint.location = (-750, -150)
multiply = nodes.new('ShaderNodeMixRGB')
multiply.location = (-350, 220)
multiply.blend_type = 'MULTIPLY'
multiply.inputs[0].default_value = 1
links.new(texture.outputs[0], multiply.inputs[1])
links.new(tint.outputs[0], multiply.inputs[2])
bsdf = nodes.get('Principled BSDF')
links.new(multiply.outputs[0], bsdf.inputs['Base Color'])
bsdf.inputs['Roughness'].default_value = .88

verts, faces, colors, uv = [], [], [], []
X, Y, Z = V((1, 0, 0)), V((0, 1, 0)), V((0, 0, 1))
OAK = ('oak', 'c5a794')
TIMBER = ('oak', '987c70')
EDGE = ('oak', 'efce9a')
ROCK = ('lime', 'beb6b7')
IRON = ('plain', '302927')
GILT = ('plain', 'efba50')
BLUE = ('cloth', '18517a')
TILE = ('shingles', 'ffffff')
WHITE = ('lime', 'fffefb')


def part(name):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts, [], faces)
    mesh.update()
    mesh.uv_layers.new(name='Atlas').data.foreach_set('uv', uv)
    mesh.color_attributes.new(name='Tint', type='BYTE_COLOR', domain='CORNER').data.foreach_set('color_srgb', colors)
    mesh.materials.append(mat)
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    verts.clear()
    faces.clear()
    colors.clear()
    uv.clear()


def face(points, finish, shade=1, coords=None):
    tile, code = finish
    j, i = divmod(TILES.index(tile), 3)
    col = rgb(code) * shade
    faces.append(tuple(range(len(verts), len(verts)+len(points))))
    verts.extend(tuple(p) for p in points)
    if coords is None:
        coords = [(0, 0), (1, 0), (1, 1), (0, 1)][:len(points)]
    for u, v in coords:
        uv.extend(((i + (INSET + u*(SIZE-2*INSET))/SIZE)/3, (j + (INSET + v*(SIZE-2*INSET))/SIZE)/3))
        colors.extend((*col, 1.))


def box(p, size, finish, axes=(X, Y, Z), shade=1, mounted=False):
    a, b, c = [ax*w*.5 for ax, w in zip(axes, size)]
    p = V(p)
    ring = [p-a-b, p+a-b, p+a+b, p-a+b]
    for k in range(4):
        if mounted and k == 3:
            continue
        u, v = ring[k-1], ring[k]
        face([u-c, v-c, v+c, u+c], finish, shade)
    face([r+c for r in ring], finish, shade)
    face([r-c for r in reversed(ring)], finish, shade*.67)


def beam(start, end, width, finish=OAK, depth=None):
    a, b = V(start), V(end)
    d = (b-a).normalized()
    n = d.cross(Y if abs(d.y) < .98 else Z).normalized()
    box((a+b)*.5, (width, depth or width, (b-a).length), finish, (n, d.cross(n), d))


def lathe(center, profile, finish, count=8):
    ox, oy, oz = center
    angles = [(i+.5)*tau/count for i in range(count)]
    for k, (h, r) in enumerate(profile):
        ring = [V((ox+r*cos(a), oy+r*sin(a), oz+h)) for a in angles]
        if k:
            for j in range(count):
                face([prev[j-1], prev[j], ring[j], ring[j-1]], finish)
        prev = ring


def roof(cx, cy, along, length, half, peak, eave, tile=TILE):
    """Gable with thick verges at both ends and a raised ridge cap."""
    ridge = V((cx, cy, peak))
    end = along*(length/2)
    for side in (-1, 1):
        down = side*along.cross(Z)*half - Z*(peak-eave)
        p, q = ridge-end, ridge+end
        u, v = min(1, length/9), min(1, down.length/4.8)
        face([p+down, q+down, q, p], tile, coords=[(0,0), (u,0), (u,v), (0,v)])
        face([p+down-.125*Z, q+down-.125*Z, q-.125*Z, p-.125*Z], TIMBER, .56)
        beam(p+down-.085*Z, q+down-.085*Z, .18, TIMBER)
        beam(p+down-.01*Z, q+down-.01*Z, .081, ('plain', '974228'))
        for point in (p, q):
            beam(point-.066*Z, point+1.02*down-.066*Z, .182, OAK)
    beam(ridge-1.024*end, ridge+1.024*end, .16, ('plain', 'a14326'))
