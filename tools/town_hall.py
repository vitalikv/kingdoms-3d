"""Regenerate the editable town hall (metres, Z up, door towards -Y).

For an existing, hand-edited .blend use export_hall.py instead.
"""
from pathlib import Path
from math import cos, sin, pi, tau, sqrt
from random import Random

import bpy
import numpy as np
from mathutils import Vector as V

ROOT = Path(__file__).resolve().parents[1]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.context.preferences.filepaths.save_version = 0
rng = Random(1584)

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


def facade(center, right, out, width, front=False, gable=False):
    """Two storeys. All offsets are measured outwards from the stone wall."""
    def at(x, z, offset=0):
        return V(center) + right*x + out*offset + Z*z

    def panel(x, z, w, h, finish, offset, shade=1):
        p = at(x-w/2, z-h/2, offset)
        face([p, p+w*right, p+w*right+h*Z, p+h*Z], finish, shade)

    def trim(x, z, w, h, finish, offset, depth=.1):
        box(at(x, z, offset), (w, depth, h), finish, (right, -out, Z), mounted=True)

    def stud(x1, h1, x2, h2, width=.115, offset=.125, finish=OAK):
        a, b = at(x1, h1, offset), at(x2, h2, offset)
        edge = (b-a).normalized().cross(out) * (width/2)
        face([a-edge, a+edge, b+edge, b-edge], finish)

    def window(x, z, upper, w, h):
        depth = .17 if upper else .045
        panel(x, z, w+.16, h+.16, IRON, depth)
        panel(x, z, w, h, ('glass', 'fff6d8'), depth+.014)
        for side in (-1, 1):
            panel(x+side*(w+.065)*.5, z, .068, h+.17, OAK, depth+.026)
            panel(x, z+side*(h+.07)*.5, w+.22, .095, TIMBER, depth+.036)
        panel(x, z, .062, h, EDGE, depth+.031)
        panel(x, z+h*.16, w, .054, EDGE, depth+.035)
        trim(x, z-h*.5-.125, w+.34, .095, EDGE if upper else ROCK, depth+.02, .27)
        if not upper:
            trim(x, z+h/2+.15, w+.36, .17, ROCK, depth, .19)
            for s in (-1, 1):
                u = x+s*(w*.73+.12)
                panel(u, z, w*.43, h+.05, ('boards', 'b5ad99'), .035)
                for hz in (-.38, .38):
                    panel(u, z+hz, w*.43, .06, OAK, .048)

    a = width/2
    panel(0, 1.125, width, 3.55, ('rubble', 'fff7eb'), 0)
    panel(0, 4.12, width, 2.48, WHITE, .062)
    trim(0, .14, width+.18, .24, ROCK, 0, .2)
    for h, thickness, overhang in [(2.8, .2, .15), (3.04, .16, .21), (5.22, .18, .16)]:
        trim(0, h, width+overhang*2, thickness, TIMBER, .07, overhang+.15)
    trim(0, 2.95, width+.38, .055, EDGE, .13, .22)
    # Quoins, jettied timber frame, braces and projecting joist ends.
    for s in (-1, 1):
        for j in range(7):
            w = .45 if j % 2 else .3
            panel(s*(a-w/2), .435+.355*j, w, .337, ROCK, .012)
        for pos in (.14, a*.42, a*.81):
            trim(s*(a-pos), 2.62, .15, .29, OAK, .085, .35)
    count = 3 if gable else 4
    for i in range(count+1):
        x = (width-.12)*(i/count-.5)
        trim(x, 4.13, .166, 2.08, TIMBER, .14, .16)
        if i < count:
            mid = x + (width-.12)/(2*count)
            if not (front and abs(mid) < 1.4):
                window(mid, 4.28, True, .84, 1.21)
            for s in (-1, 1):
                edge = mid + s*(width-.12)/(2*count)
                stud(edge, 3.11, edge-s*.59, 3.68)
                stud(edge, 5.26, edge-s*.38, 4.86)
    for x in ([-2.56, 2.56] if front else [-1.52, 1.52] if gable else [-2.57, 0, 2.57]):
        window(x, 1.62, False, .76, 1.1)

    if gable:
        face([at(-a, 5.27), at(a, 5.27), at(0, 8.35)], WHITE, coords=[(0,0), (1,0), (.5,1)])
        for k in range(-2, 3):
            stud(k*.9, 5.39, k*.9, 8.13-abs(k)*.84, .138, .076, TIMBER)
        for s in (-1, 1):
            stud(s*1.1, 5.42, s*1.96, 6.26)
            stud(s*(a+.18), 5.22, 0, 8.23, .18, .132, TIMBER)
        window(0, 6.3, False, .61, .87)


facade((0, -2.85, 0), X, -Y, 7.8, front=True)
facade((0, 2.85, 0), -X, Y, 7.8)
for side in (-1, 1):
    facade((side*3.9, 0, 0), Y*side, X*side, 5.7, gable=True)
part('Masonry and frame')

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


roof(0, 0, X, 8.96, 3.46, 8.38, 4.99)
for s in (-1, 1):
    for i in range(-5, 6):
        beam((i*.73, 2.92*s, 5.29), (i*.73, 3.43*s, 4.82), .125, TIMBER)
    # Chimney steps emerge on the rear slope.
    x = s*3.13
    box((x, .94, 7.92), (.56, .63, 1.92), ('rubble', 'd4c7b5'))
    for z, r, h in [(8.36,.63,.1), (8.73,.69,.1), (8.86,.75,.14)]:
        box((x,.94,z), (r, r+.065, h), ROCK)
    box((x,.94,8.94), (.48,.54,.035), IRON)
part('Tile roof and chimneys')


def dormer(x, sign):
    y = 2.38*sign
    for s in (-1, 1):
        a = V((x+.53*s, y, 5.96))
        face([a, a+.98*Z, a+.98*Z-sign*1.14*Y], WHITE, .87)
        beam(a, a+Z*.98, .097)
        beam(a+.92*Z, (x, y, 7.42), .092)
    box((x, y, 6.46), (1.01, .07, .97), TIMBER)
    face([(x-.54,y,6.87),(x+.54,y,6.87),(x,y,7.44)], WHITE)
    box((x, y+.037*sign, 6.48), (.64,.055,.73), ('glass','e9f4f9'))
    face([(x+u, y+.073*sign, z) for u, z in [(-.03,6.1),(.03,6.1),(.03,6.86),(-.03,6.86)]], EDGE)
    box((x, y, 6.03), (1.1,.29,.098), EDGE)
    roof(x, 1.63*sign, Y, 1.98, .709, 7.54, 6.84)


for x in (-2.72, 2.72):
    dormer(x, -1)
for x in (-2.5, 0, 2.5):
    dormer(x, 1)
part('Dormers')

# Council chamber above the entry. A carved king post supports a projecting gable.
box((0, -3.27, 4.21), (2.59, .66, 2.5), WHITE)
for s in (-1, 1):
    x = s*1.238
    box((x, -3.60, 4.35), (.169, .18, 2.73), TIMBER)
    beam((x,-2.89,2.1), (x,-3.62,2.98), .153)
    beam((x,-2.92,2.86), (x,-3.8,2.86), .175, TIMBER)
    # The ridge runs into the main roof.
    face([(s*1.3,-3.63,5.34),(s*1.3,-2.0,5.34),(s*1.3,-2.0,5.77),(s*1.3,-3.63,5.77)], WHITE)
for z in (2.98, 3.21, 5.29, 5.57):
    box((0,-3.3,z), (2.78, .82, .155), OAK if z in (3.21,5.57) else TIMBER)
for x in (-.69, 0, .69):
    box((x, -3.61, 4.27), (.662,.084,1.76), TIMBER)
    box((x, -3.659, 4.27), (.54,.023,1.56), ('glass','ffefc9'))
    box((x, -3.684, 4.27), (.042,.04,1.62), EDGE)
    box((x, -3.684, 4.56), (.58,.052,.059), EDGE)
box((0,-3.64,3.39), (2.32,.29,.094), EDGE)
face([(-1.32,-3.62,5.54),(1.32,-3.62,5.54),(0,-3.62,7.045)], WHITE)
for x in (-.85, -.47, 0, .47, .85):
    beam((x,-3.646,5.56), (x,-3.646,7.06-abs(x)), .09, OAK)
for s in (-1,1):
    beam((1.36*s,-3.64,5.528), (0,-3.64,7.055), .134, TIMBER)
roof(0, -2.54, Y, 2.92, 1.63, 7.22, 5.435)
part('Council chamber')

# Engraved dial, gold hour markers and hands.
def dial(r, angle, dist):
    return V((r*sin(angle), -3.72-dist, 6.027+r*cos(angle)))


for i in range(24):
    a, b = i*tau/24, (i+1)*tau/24
    face([dial(0,a,0),dial(.444,a,0),dial(.444,b,0)], ('plain','213744'))
    face([dial(.435,a,.012),dial(.5,a,.012),dial(.5,b,.012),dial(.435,b,.012)], GILT)
    if i % 2 == 0:
        face([dial(.335,a-.04,.022),dial(.414,a-.04,.022),dial(.414,a+.04,.022),dial(.335,a+.04,.022)], GILT)
for a, r in [(-1,.233), (1.05,.319)]:
    beam(dial(.048,a+pi,.051), dial(r,a,.051), .039, GILT)
part('Dial')

# Radial voussoirs around the paired oak doors.
def arch(r, angle, y):
    return V((r*cos(angle), y, 1.938+r*sin(angle)))


for i in range(13):
    a, b = pi*i/13+.009, pi*(i+1)/13-.009
    outer = 1.015 if i==6 else .956
    y = -3.086 if i==6 else -3.05
    quad = [arch(.738,a,y), arch(outer,a,y), arch(outer,b,y), arch(.738,b,y)]
    face(quad, ROCK, rng.uniform(.86,1.05))
    for j in (0, 1, 3):
        p, q = quad[j], quad[(j+1)%4]
        face([p,q,q+.218*Y,p+.218*Y], ROCK, .81)
    face([arch(.748,a-.009,-2.937), arch(.748,b+.009,-2.937),
          arch(.748,b+.009,-2.937)-Z*.034,arch(.748,a-.009,-2.937)-Z*.034], TIMBER)
for i in range(14):
    u, v = i/14, (i+1)/14
    def door(t):
        dx = (t-.5)*1.5
        return sqrt(max(0, .75**2-dx**2)) + 1.94
    face([((u-.5)*1.5, -2.92, .4), ((v-.5)*1.5, -2.92, .4),
          ((v-.5)*1.5,-2.92,door(v)), ((u-.5)*1.5,-2.92,door(u))],
         ('boards','f8d7b4'), coords=[(u,0),(v,0),(v,(door(v)-.4)/2.3),(u,(door(u)-.4)/2.3)])
box((0,-2.942,1.52), (.05,.064,2.214), TIMBER)
for s in (-1,1):
    for j in range(5):
        box((s*.842,-2.948,.555+j*.307),(.214,.216,.297), ROCK, shade=rng.uniform(.85,1.05))
    for z in (.699,1.792):
        box((s*.47,-2.972,z), (.61,.045,.071), IRON)
        box((s*.169,-2.974,z), (.073,.052,.073), IRON, ((X+Z).normalized(),Y,(Z-X).normalized()))
        for k in (.24,.48,.671):
            box((s*k,-2.999,z),(.028,.018,.028), GILT)
    box((s*.127,-2.968,1.264), (.097,.058,.143), IRON)
    for k in range(8):
        def knob(j):
            return (s*.127+.057*sin(j*tau/8),-3.01,1.205+.069*cos(j*tau/8))
        beam(knob(k),knob(k+1),.019,GILT)
    # Carriage lamps fixed to the bracket posts.
    x = s*1.255
    beam((x,-2.94,1.87),(x,-3.244,1.87),.048,IRON)
    lathe((x,-3.21,1.52), [(0,.072),(.066,.145),(.11,.119)], IRON, 6)
    lathe((x,-3.21,1.52), [(.095,.12),(.335,.142)], ('plain','ffd180'), 6)
    lathe((x,-3.21,1.52), [(.33,.171),(.383,.17),(.499,.038)], IRON, 6)
    for j in range(6):
        a = tau*(j+.5)/6
        beam((x+.12*cos(a),-3.21+.12*sin(a),1.615), (x+.142*cos(a),-3.21+.142*sin(a),1.86),.018,IRON)
for i in range(3):
    box((0,-3.04-i*.346,.137*(2-i)-.014),(2.32+.25*i,.76,.32),ROCK, shade=1.04-i*.075)
part('Portal and steps')

# Banners on iron hangers with gold hems and a rising sun over a chevron.
for s in (-1, 1):
    center = s*1.694
    beam((center,-2.945,4.817), (center,-3.36,4.817),.058,IRON)
    beam((center-.458,-3.36,4.817),(center+.458,-3.36,4.817),.066,GILT)

    def cloth(u, v, relief=0):
        return V((center+u, -3.338-.021*cos(17*u+v)-.012*v-relief, 4.81-v))

    for i in range(-4, 4):
        a,b = i*.09, (i+1)*.09
        h1,h2 = 3.17-abs(a)*.94, 3.17-abs(b)*.94
        face([cloth(a,h1),cloth(b,h2),cloth(b,0),cloth(a,0)], BLUE)
        face([cloth(a,h1-.052,.009),cloth(b,h2-.052,.009),cloth(b,h2-.115,.009),cloth(a,h1-.115,.009)],GILT)
        face([cloth(a,2.1+abs(a)*.88,.011),cloth(b,2.1+abs(b)*.88,.011),
              cloth(b,1.98+abs(b)*.88,.011),cloth(a,1.98+abs(a)*.88,.011)],GILT)
    for k in (-1,1):
        for j in range(3):
            a,b = j*.945, (j+1)*.945
            face([cloth(k*.32,a,.012),cloth(k*.336,a,.012),cloth(k*.336,b,.012),cloth(k*.32,b,.012)],GILT)
    for i in range(16):
        def sun(r,j):
            return cloth(sin(j*pi/8)*r,1.49+cos(j*pi/8)*r,.025)
        face([sun(0,i),sun(.14,i),sun(.14,i+1)],GILT)
        if i%2==0:
            face([sun(.157,i-.56),sun(.281,i),sun(.157,i+.56)],GILT)
part('Civic banners')

# Bell lantern above the ridge, with an open gallery and a flared slate spire.
box((0,0,8.008), (1.42,1.42,1.3), ('boards','b6977d'))
for z, w, h in [(8.491,1.61,.14),(8.64,1.75,.155),(9.795,1.73,.14)]:
    box((0,0,z), (w,w,h), TIMBER)
    box((0,0,z+h*.5), (w+.06,w+.06,.04), EDGE)
for s in (-1,1):
    for k in (-1,1):
        beam((s*.639,k*.639,7.61),(s*.639,k*.639,9.81),.158)
        for pos in [(s*.331,k*.639,9.76),(s*.639,k*.331,9.76)]:
            beam((s*.639,k*.639,9.427),pos,.092)
beam((0,0,9.5),(0,0,9.87),.12,IRON)
lathe((0,0,8.921), [(0,.397),(.067,.397),(.136,.316),(.41,.236),(.52,.208),(.582,.065)], ('plain','c79249'),12)
lathe((0,0,8.89), [(0,.073),(.083,.103),(.16,.042)],IRON,8)
for r1,r2,z1,z2 in [(1.076,.657,9.846,10.162),(.669,.055,10.137,11.599)]:
    for i in range(4):
        def corner(j,r,z):
            return V((r*(1 if j%4 in (0,1) else -1), r*(1 if j%4 in (1,2) else -1), z))
        row = [corner(i,r1,z1), corner(i+1,r1,z1), corner(i+1,r2,z2), corner(i,r2,z2)]
        face(row, ('slate','ffeecf'))
        beam(row[0], row[3], .048, ('plain','9c855e'))
        beam(row[0], row[1], .092, ('plain','354048'))
lathe((0,0,11.55),[(0,.098),(.109,.13),(.23,.054),(.85,.024),(.87,.07),(.955,.012)],GILT)
for i in range(10):
    def flag(t,h):
        return V((1.57*t, .101*sin(t*8), 12.381-.12*t-h*(1-.59*t)))
    a,b = i/10,(i+1)/10
    face([flag(a,.522),flag(b,.522),flag(b,0),flag(a,0)], GILT if i==1 else BLUE)
part('Belfry and pennant')

# Keep the studio out of the viewport and the game. It is used by F12 and export_hall.py.
scene = bpy.context.scene
studio = bpy.data.collections.new('Studio')
scene.collection.children.link(studio)
scene.world = bpy.data.worlds.new('Skylight')
scene.world.color = (.44, .53, .68)
scene.render.engine = 'CYCLES'
scene.cycles.samples = 18
scene.cycles.use_denoising = True
scene.cycles.max_bounces = 3
scene.render.resolution_x = scene.render.resolution_y = 1120
scene.render.resolution_percentage = 100
scene.render.image_settings.file_format = 'WEBP'
scene.render.image_settings.quality = 94
scene.view_settings.view_transform = 'AgX'
scene.view_settings.look = 'AgX - Medium High Contrast'


def studio_object(data, location):
    obj = bpy.data.objects.new(data.name, data)
    studio.objects.link(obj)
    obj.location = location
    obj.rotation_euler = (V((0,0,5.25))-obj.location).to_track_quat('-Z','Y').to_euler()
    obj.hide_set(True)
    return obj


camera = bpy.data.cameras.new('Portrait')
camera.type = 'ORTHO'
camera.ortho_scale = 15.9
scene.camera = studio_object(camera, (-10,-19,12.25))
for name, pos, color, watts, size in [
    ('Afternoon', (-7,-9,16), (1,.83,.62), 4200, 5),
    ('Rim', (7,5,14), (1,.87,.7), 3200, 6)
]:
    light = bpy.data.lights.new(name, 'AREA')
    light.energy, light.color, light.size = watts, color, size
    studio_object(light, pos)
floor = bpy.data.meshes.new('Ground')
floor.from_pydata([(-100,-100,0),(100,-100,0),(100,100,0),(-100,100,0)], [], [(0,1,2,3)])
grey = bpy.data.materials.new('Ground')
grey.diffuse_color = (.135,.16,.17,1)
floor.materials.append(grey)
studio_object(floor, (0,0,0)).rotation_euler = (0,0,0)

for area in bpy.context.screen.areas:
    if area.type == 'VIEW_3D':
        space = area.spaces.active
        space.shading.type = 'MATERIAL'
        space.clip_start = .025
        view = space.region_3d
        view.view_location = (0, 0, 5.6)
        view.view_rotation = V((-6, 14, -5)).to_track_quat('-Z', 'Y')
        view.view_distance = 19

bpy.ops.wm.save_as_mainfile(filepath=str(ROOT/'tools'/'town-hall.blend'), compress=True)
