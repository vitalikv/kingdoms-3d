"""Generate editable village models. Pass -- --export-only to preserve manual edits."""
from pathlib import Path
import sys
import bpy

root = Path(__file__).resolve().parents[1]
source = root / 'tools' / 'village.blend'
sys.path.insert(0, str(root / 'tools'))


def base():
    box((0, 0, -.26), (5, 4, 1.15), ('rubble', 'ebe3d6'))
    box((0, 0, .32), (5.08, 4.08, .12), ROCK)
    for i in range(2):
        box((0, -2.35 + i*.21, -.18 + i*.13), (1.55, .54, .62), ROCK)


def frame():
    for s in (-1, 1):
        for x in [-2.38, -.7, .7, 2.38]:
            beam((x, s*1.89, .35), (x, s*1.89, 2.96), .16, OAK)
        for z in [.45, 2.86]:
            beam((-2.49, s*1.89, z), (2.49, s*1.89, z), .18, TIMBER)
            beam((s*2.39, -1.9, z), (s*2.39, 1.9, z), .18, TIMBER)
        for d in (-1, 1):
            beam((s*2.39, d*1.9, 1.91), (s*2.39, d*.93, 2.88), .16)
            beam((s*2.38, d*2, 2.84), (s*2.38, 0, 4.49), .16)


def window(x, y, side=False):
    a, b = (Y, X) if side else (X, -Y)
    p = V((x, y, 1.76))
    for w, h, dep, offset, mat in [
        (1.06, 1.29, .12, 0, OAK), (.84, 1.07, .05, .06, ('glass', 'fff3d4')),
        (.07, 1.12, .04, .1, EDGE), (.88, .065, .04, .1, EDGE)
    ]:
        box(p+b*offset, (w, dep, h), mat, (a, -b, Z))
    box(p-.69*Z, (1.26, .29, .09), EDGE, (a, -b, Z))


def cottage(kind):
    base()
    frame()
    barn = kind in ('warehouse', 'lodge', 'sawmill', 'farm')
    stone = kind in ('kiln', 'smithy', 'quarry')
    wall = ('boards', 'ebd6bc') if barn else ('rubble', 'ffe3ce') if stone else WHITE
    box((0, 0, 1.59), (4.72, 3.74, 2.43), wall)
    for s in (-1, 1):
        face([(s*2.36, -1.87, 2.78), (s*2.36, 1.87, 2.78), (s*2.36, 0, 4.42)], wall)
        beam((s*2.38, 0, .38), (s*2.38, 0, 4.35), .155)
        window(s*1.54, -1.91)
        for y in [-.96, .96]:
            if s > 0:
                window(s*2.38, y, True)
            else:
                box((-2.38, y, 1.7), (.1, .9, 1.05), ('boards', 'd4b68c'))
        for dx in [-1, 1]:
            box((s*1.54+dx*.61, -1.965, 1.76), (.21, .075, 1.23), ('boards', '84a99d'))
        box((s*1.48, 1.89, 1.7), (1, .13, 1.2), ('glass', 'fff6dc'))
        beam((s*2.42, 1.92, .48), (s*.79, 1.92, 2.82), .14)
    box((0, -1.92, 1.45), (1.24, .12, 2.13), ('boards', 'ceb291'))
    for z in [.69, 2.19, 2.55]:
        box((0, -2, z), (1.34, .1, .13), TIMBER)
    box((.44, -2.08, 1.36), (.1, .12, .1), GILT)
    tile = {
        'warehouse': ('slate', 'd6ddff'), 'lodge': ('boards', '84b28f'), 'farm': ('boards', 'ffd78c'),
        'sawmill': ('shingles', 'd8bc95'), 'quarry': ('slate', 'ffead8'), 'smithy': ('slate', 'bd9e98'),
        'kiln': ('shingles', 'bd8765'),
    }.get(kind, TILE)
    roof(0, 0, X, 5.57, 2.39, 4.62, 2.59, tile)
    if kind in ('house', 'smithy', 'kiln'):
        for i in range(2 if kind == 'kiln' else 1):
            x = 1.56-i*2.93
            w = .5 if not stone else .77
            box((x, .8, 4.1), (w, w, 2.45), ('rubble', 'f6ddd1'))
            box((x, .8, 5.31), (w+.15, w+.15, .16), ROCK)
            box((x, .8, 5.4), (w-.1, w-.1, .05), IRON)
    if kind == 'warehouse':
        # Loft door and a projecting hoist.
        box((0, -1.32, 3.95), (1.7, 1.65, 1.31), ('boards', 'ffc68d'))
        for s in (-1, 1):
            face([(-.85, s*.8-1.32, 4.52), (.85, s*.8-1.32, 4.52), (0, s*.8-1.32, 5.22)], WHITE)
            beam((s*.78, -2.13, 3.22), (s*.78, -2.13, 4.59), .13)
        roof(0, -1.27, Y, 2.19, 1.04, 5.31, 4.47, ('slate', 'd6ddff'))
        beam((0, -.54, 4.67), (0, -2.85, 4.67), .17, EDGE)
        beam((0, -2.67, 4.6), (0, -2.67, 3.42), .05, IRON)
        box((0, -2.67, 3.37), (.43, .32, .33), ('boards', 'ffd798'))
    if kind == 'quarry':
        beam((1, -.3, 3.3), (2, -.3, 5.9), .23, TIMBER)
        beam((1, -.3, 5.4), (3.19, -.3, 5.84), .18, EDGE)
        beam((3, -.3, 5.86), (3, -.3, 3.44), .048, IRON)
        box((3, -.3, 3.34), (.59, .66, .52), ('rubble', 'd7cdc5'))
    if kind == 'lodge':
        for s in (-1, 1):
            beam((s*1.65, -2.62, -.16), (s*1.65, -2.62, 2.42), .12)
        roof(0, -2.27, X, 3.9, .68, 2.75, 2.31, ('boards', '84b28f'))
    if kind in ('farm', 'sawmill'):
        for x in ([-1.45, 1.45] if kind == 'sawmill' else [0]):
            box((x, 0, 4.61), (.92, 1, 1.24), ('boards', 'ffde9a'))
            for z in [4.67, 4.84, 5.01]:
                box((x, 0, z), (.97, 1.05, .09), TIMBER)
            roof(x, 0, Y, 1.28, .71, 5.74, 5.12, TILE)
    if kind == 'market':
        beam((0, 0, 4.45), (0, 0, 6), .085, TIMBER)
        face([(0, 0, 6), (0, 0, 5.29), (1.38, 0, 5.62)], ('cloth', 'ea3423'))
        for i in range(12):
            box((i*.35-1.925, -2.27, 2.46), (.35, .91, .09), ('cloth', 'c74225' if i%2 else 'ffde9a'))
    if kind == 'farm':
        for i in range(3):
            box((-1.6+i*.11, -2.2, .54+i*.32), (1.15-i*.25, .48, .34), ('boards', 'ffe567'))
    if kind in ('lodge', 'sawmill', 'warehouse', 'quarry'):
        for i in range(3):
            for j in range(3-i):
                if kind == 'lodge':
                    beam((-2.28, -2.15-j*.25, .34+i*.25), (-.88, -2.15-j*.25, .34+i*.25), .24, EDGE)
                else:
                    box((-1.6, -2.12-j*.19, .41+i*.24), (1.46, .18, .2), ROCK if kind == 'quarry' else EDGE)
    if kind in ('warehouse', 'smithy', 'sawmill'):
        box((1.67, -2.23, .6), (.72, .62, .68), ('boards', 'f1cb95'))
        for s in [-1, 1]:
            beam((1.67+s*.36, -2.56, .28), (1.67-s*.36, -2.56, .93), .075, TIMBER)
    part(kind)


def generate():
    for kind in ['house', 'warehouse', 'lodge', 'quarry', 'farm', 'sawmill', 'kiln', 'smithy', 'market']:
        cottage(kind)
    base()
    part('foundation')
    base()
    frame()
    part('frame')
    box((0, 0, -.46), (5, 4, 1), ('oak', 'b5957a'))
    for i in range(8):
        x = i*.605-2.12
        box((x, 0, .08), (.39, 3.91, .13), ('oak', 'efbc89'))
        for j in range(12):
            beam((x, j*.31-1.7, .1), (x+.13, j*.31-1.59, .66+.07*(i%3)), .117, ('plain', 'deb74e'))
    part('field')
    for s in (-1, 1):
        for i in range(11):
            box((s*1.35, -5+i, -.53), (.2, .12, 2.87), OAK)
        for z in [.88, .39, -.13]:
            for i in range(20):
                box((s*1.35, -4.75+i*.5, z), (.16, .5, .15), TIMBER if z < 0 else EDGE)
    for i in range(40):
        box((0, -4.875+i*.25, -.07), (3, .239, .14), ('boards', 'ecd6b6' if i%3 else 'ffe9bd'))
    part('bridge')
    for j in range(32):
        y = -4+j*.25
        for i in range(4):
            x = i*.5-1
            face([(x, y, .054), (x+.5, y, .054), (x+.5, y+.25, .054), (x, y+.25, .054)],
                 ('rubble', 'f0d7b6'), coords=[(i/4, j/32), ((i+1)/4, j/32), ((i+1)/4, (j+1)/32), (i/4, (j+1)/32)])
    part('road')
    centers.generate()
    for i, obj in enumerate(bpy.context.scene.objects):
        obj.location = ((i%4-1.5)*10, (i//4-2)*11, 0)
    bpy.ops.wm.save_as_mainfile(filepath=str(source), compress=True)


if '--export-only' in sys.argv:
    bpy.ops.wm.open_mainfile(filepath=str(source), use_scripts=False)
else:
    from building_parts import (V, X, Y, Z, face, box, beam, roof, part, OAK, TIMBER, EDGE,
                                ROCK, TILE, WHITE, IRON, GILT)
    import centers
    generate()

# The game reuses the loaded town hall atlas. Only UVs and vertex colours are needed.
for obj in bpy.context.scene.objects:
    obj.location = (0, 0, 0)
    obj.data.materials.clear()
bpy.ops.export_scene.gltf(
    filepath=str(root / 'src' / 'assets' / 'village.glb'), export_format='GLB', export_yup=True,
    export_vertex_color='ACTIVE', export_normals=False, export_animations=False)
