"""Regenerate the editable town hall (metres, Z up, door towards -Y).

For an existing, hand-edited .blend use export_hall.py instead.
"""
import sys
from pathlib import Path
from math import cos, sin, pi, tau, sqrt
from random import Random

sys.path.insert(0, str(Path(__file__).parent))
from building_parts import (ROOT, bpy, V, X, Y, Z, OAK, TIMBER, EDGE, ROCK, IRON, GILT, BLUE, TILE, WHITE,
                            face, part, beam, box, lathe, roof)

rng = Random(1584)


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
