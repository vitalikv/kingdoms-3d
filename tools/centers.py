"""Stages of the settlement centre. Local front is -Y, the same as TownHall."""
from math import cos, sin, tau
from building_parts import (V, X, Y, Z, face, box, beam, lathe, roof, part, OAK, TIMBER, EDGE,
                            ROCK, TILE, WHITE, IRON, GILT, BLUE)

LINEN = ('cloth', 'ffedc5')
PINE = ('boards', 'ffdaa0')
STONE = ('rubble', 'fff5df')
SLATE = ('slate', 'd4e5ff')
GLASS = ('glass', 'ffefc1')


def flag(x, y, z):
    lathe((x, y, z), [(0, .055), (1.55, .045)], OAK)
    lathe((x, y, z), [(1.52, .04), (1.63, .115), (1.83, .003)], GILT)
    for i in range(5):
        def p(k, h):
            return (x + .33*k, y + .14*sin(1.7*k), z + h + .09*sin(k*1.1))
        face([p(i, .75), p(i+1, .75), p(i+1, 1.49), p(i, 1.49)], BLUE)
        face([p(i, .69), p(i+1, .69), p(i+1, .76), p(i, .76)], GILT)
    face([p(1, 1.11), p(2, 1.42), p(3, 1.11), p(2, .81)], GILT)


def barrel(x, y):
    lathe((x, y, 0), [(-.08, .3), (.43, .37), (.9, .3), (.91, 0)], PINE, 10)
    for z, r in [(.09, .34), (.42, .385), (.79, .331)]:
        lathe((x, y, z), [(0, r), (.065, r)], IRON, 10)


def camp():
    # A scalloped round pavilion, with linen panels and a recessed opening.
    def ring(i, r, h):
        a = (i - .5)*tau/12
        return V((-.93 + r*sin(a), .45 - r*cos(a), h))

    for i in range(12):
        cloth = LINEN if i % 2 else ('cloth', '316189')
        for r, h, r2, h2, mat in [(2.42, 1.95, 1.36, 2.58, cloth), (1.36, 2.58, .08, 3.8, cloth),
                                  (2.43, 1.87, 2.43, 1.97, GILT), (2.37, 1.7, 2.43, 1.87, BLUE)]:
            face([ring(i, r, h), ring(i+1, r, h), ring(i+1, r2, h2), ring(i, r2, h2)], mat)
        face([ring(i, 2.37, 1.7), ring(i+.5, 2.4, 1.48), ring(i+1, 2.37, 1.7)], BLUE)
        beam(ring(i, 2.14, -.1), ring(i, 2.21, 1.95), .088, OAK)
        if i != 0:
            face([ring(i, 2.23, -.09), ring(i+1, 2.23, -.09), ring(i+1, 2.19, 1.92), ring(i, 2.19, 1.92)], LINEN)
            face([ring(i, 2.24, .12), ring(i+1, 2.24, .12), ring(i+1, 2.23, .25), ring(i, 2.23, .25)], BLUE)
            beam(ring(i, 2.41, 1.95), ring(i, 2.81, .02), .028, ('plain', 'ad8856'))
            beam(ring(i, 2.81, -.07), ring(i, 2.86, .25), .083)
    box((-.93, -1.32, .91), (1.68, .14, 1.92), IRON)
    box((-.93, -2.13, .021), (1.55, 1.63, .05), ('cloth', 'ac4636'))
    for s in (-1, 1):
        x = -.93+s*.8
        beam((x, -2.93, -.1), (x, -2.93, 2.01), .077, OAK)
        face([(-.93+s*.5, -1.76, 1.95), (-.93+s*.7, -1.82, .02), (-.93+s*1.07, -1.6, .02)], LINEN)
    face([(-1.83, -3, 1.91), (-.03, -3, 1.91), (-.03, -1.54, 2.24), (-1.83, -1.54, 2.24)], LINEN)
    flag(-.93, .45, 3.71)
    # Smaller tent and a stone firepit.
    for s in (-1, 1):
        x = 2.57 + 1.34*s
        face([(x, .1, -.06), (x, 2.87, -.06), (2.57, 2.87, 1.97), (2.57, .1, 1.97)], ('cloth', 'e5b16b'))
        beam((x, .09, 0), (2.57, .09, 1.97), .084)
        face([(x, .13, 0), (2.57+s*.28, .13, 0), (2.57, .13, 1.97)], LINEN)
    face([(1.23, 2.87, 0), (3.91, 2.87, 0), (2.57, 2.87, 1.97)], LINEN)
    beam((2.57, -.14, 1.97), (2.57, 3, 1.97), .103)
    for i in range(10):
        a = tau*i/10
        lathe((1.91+.69*cos(a), -1.58+.69*sin(a), 0), [(-.1, .24), (.14, .23), (.26, .12), (.27, 0)], ROCK, 6)
    for i in range(5):
        a = tau*i/5
        beam((1.91+.51*cos(a), -1.58+.51*sin(a), .03), (1.91, -1.58, .55), .18, TIMBER)
        lathe((1.91+.22*cos(a), -1.58+.22*sin(a), .14),
              [(0, .2), (.28, .16), (.56+.11*(i%3), 0)], ('plain', 'ff8425' if i%2 else 'ffcd4c'), 5)
    for x, y in [(-3.51, -2.43), (-2.82, -2.24), (3.43, -.57)]:
        barrel(x, y)
    part('camp')


def window(x, y, z, side=False, shutters=False):
    a, b = (Y, X if x > 0 else -X) if side else (X, -Y if y < 0 else Y)
    p = V((x, y, z))
    for w, h, depth, offset, mat in [(.99, 1.32, .14, .05, TIMBER), (.78, 1.09, .05, .12, GLASS),
                                     (.067, 1.14, .045, .16, EDGE), (.8, .055, .045, .16, EDGE)]:
        box(p+b*offset, (w, depth, h), mat, (a, -b, Z))
    box(p-.69*Z+b*.1, (1.17, .34, .095), EDGE, (a, -b, Z))
    if shutters:
        for s in (-1, 1):
            box(p+s*.69*a+b*.1, (.33, .09, 1.17), ('boards', '68aba5'), (a, -b, Z))
            for h in (-.41, .41):
                box(p+s*.69*a+b*.17+h*Z, (.33, .06, .053), TIMBER, (a, -b, Z))


def entrance(y, stone=False):
    for i in range(3):
        box((0, y-.91+.26*i, .066+i*.138), (2.54-.09*i, .51, .19), ROCK if stone else EDGE)
    box((0, y-.09, 1.47), (1.76, .23, 2.29), TIMBER)
    box((0, y-.2, 1.42), (1.43, .12, 2.06), PINE)
    for s in (-1, 1):
        box((s*.78, y-.22, 1.47), (.145, .17, 2.19), EDGE)
        for z in (.75, 2.09):
            box((s*.51, y-.29, z), (.48, .07, .081), IRON)
        box((s*.136, y-.31, 1.31), (.09, .09, .17), GILT)
    beam((0, y-.27, .42), (0, y-.27, 2.41), .055, OAK)
    box((0, y-.19, 2.6), (1.96, .29, .156), EDGE)


def chimney(x, top):
    box((x, .71, top-1.42), (.61, .65, 2.84), STONE)
    box((x, .71, top), (.78, .81, .17), ROCK)
    box((x, .71, top+.088), (.49, .5, .052), IRON)


def winter_lodge():
    box((0, 0, .08), (5.82, 4.52, .62), STONE)
    for i in range(10):
        for s in (-1, 1):
            z = .48 + i*.247
            box((0, s*2.08, z), (6.16, .29, .235), EDGE if i%3 else OAK)
            box((s*2.74, 0, z+.1), (.31, 4.81, .239), EDGE if i%2 else OAK)
    for s in (-1, 1):
        face([(s*2.75, -2.22, 2.75), (s*2.75, 2.22, 2.75), (s*2.75, 0, 4.64)], PINE)
        window(1.78*s, -2.18, 1.7)
        window(2.84*s, -.68, 1.7, True)
        window(1.78*s, 2.18, 1.7)
    roof(0, 0, X, 6.46, 2.71, 4.79, 2.52, ('boards', 'ffc26b'))
    for x in (-2.95, -1.5, 0, 1.5, 2.95):
        for s in (-1, 1):
            beam((x, 0, 4.83), (x, 2.68*s, 2.58), .1, OAK)
    entrance(-2.2)
    chimney(-1.85, 5.32)
    for i in range(3):
        for j in range(4-i):
            box((3.11+j*.236, -.4, .11+i*.224), (.225, 2.7, .206), EDGE)
    barrel(-3.46, -1.14)
    barrel(-3.46, -.39)
    part('winterLodge')

def hall_body(w, d, h, finish, framed):
    box((0, 0, -.09), (2*w+.2, 2*d+.2, 1.03), STONE)
    box((0, 0, .39), (2*w+.28, 2*d+.28, .14), ROCK)
    box((0, 0, h/2+.19), (2*w, 2*d, h-.38), finish)
    for z in (.54, h-.13):
        box((0, 0, z), (2*w+.24, 2*d+.24, .17), TIMBER)
    for s in (-1, 1):
        for x in (-w, -1.02, 1.02, w):
            beam((x, s*d, .45), (x, s*d, h), .19, OAK)
        for t in (-1, 1):
            window(s*w, t*d*.5, 1.79, True)
            window(t*(w+1)/2, s*d, 1.79, shutters=True)
            beam((s*w, t*d, h-1), (s*w, t*(d-.91), h-.13), .16, TIMBER)
            if framed:
                beam((t*w, s*d, .5), (t*(w-.61), s*d, 1.13), .13)
        beam((s*w, 0, .46), (s*w, 0, h), .18, OAK)
    window(0, d, 1.79)


def elder():
    hall_body(3.08, 2.26, 3.14, PINE, False)
    roof(0, 0, X, 7.07, 2.78, 5.52, 2.78, ('shingles', 'ffcb97'))
    for s in (-1, 1):
        face([(s*3.08, -2.27, 3.07), (s*3.08, 2.27, 3.07), (s*3.08, 0, 5.43)], PINE)
        window(3.08*s, 0, 3.88, True)
        beam((s*1.12, -3.08, .02), (s*1.12, -3.08, 2.8), .17, OAK)
        beam((s*1.12, -3.08, 2.1), (s*.52, -3.08, 2.77), .13)
        barrel(s*2.85, -2.71)
    entrance(-2.26)
    face([(-1.22, -3.17, 2.75), (1.22, -3.17, 2.75), (0, -3.17, 3.91)], WHITE)
    roof(0, -2.17, Y, 2.47, 1.44, 4, 2.64, SLATE)
    beam((0, -3.21, 2.74), (0, -3.21, 3.83), .14, TIMBER)
    beam((-1.24, -3.21, 2.76), (1.24, -3.21, 2.76), .16, TIMBER)
    chimney(2.28, 5.67)
    flag(-1.24, 0, 5.48)
    part('elderHouse')


def manor():
    # A tall cross gable between two low stone wings.
    hall_body(3.6, 2.35, 3.11, STONE, True)
    roof(0, 0, X, 8.04, 2.84, 5.24, 2.79, TILE)
    for s in (-1, 1):
        face([(3.6*s, -2.4, 3), (3.6*s, 2.4, 3), (3.6*s, 0, 5.14)], WHITE)
        for y in (-1.25, 0, 1.25):
            beam((s*3.62, y, 3), (s*3.62, y, 5.19-abs(y)*.88), .14, TIMBER)
        chimney(s*2.78, 5.51)
    box((0, -.64, 2.59), (2.78, 4.65, 5.16), WHITE)
    for y in (-2.97, 1.69):
        face([(-1.39, y, 5.04), (1.39, y, 5.04), (0, y, 6.96)], WHITE)
        for z in (.38, 2.89, 3.12, 5.12):
            box((0, y, z), (2.96, .25, .156), TIMBER)
        for s in (-1, 1):
            beam((s*1.32, y, .21), (s*1.32, y, 5.19), .15)
            window(s*.56, y, 4.1)
            beam((s*1.23, y, 5.21), (0, y, 6.1), .14)
        beam((0, y, 3), (0, y, 6.87), .14)
    for s in (-1, 1):
        for z in (2.89, 3.12, 5.12):
            box((s*1.39, -.64, z), (.16, 4.81, .156), TIMBER)
        for y in (-2.92, -1.7, -.46, .74, 1.61):
            beam((s*1.38, y, 3.12), (s*1.38, y, 5.18), .15)
    roof(0, -.64, Y, 5.4, 1.76, 7.16, 4.76, TILE)
    entrance(-2.94, True)
    flag(0, -.8, 7.16)
    part('manor')


def council():
    hall_body(3.76, 2.49, 3.03, STONE, True)
    box((0, 0, 4.03), (7.66, 5.12, 2.14), WHITE)
    for h in (2.92, 3.16, 5.03):
        box((0, 0, h), (7.91, 5.41, .18), TIMBER)
    for s in (-1, 1):
        for x in (-3.76, -2.24, -.77, .77, 2.24, 3.76):
            beam((x, s*2.57, 3.12), (x, s*2.57, 5.06), .155)
        for x in (-3, -1.5, 0, 1.5, 3):
            window(x, s*2.57, 4.06)
            for t in (-1, 1):
                beam((x+t*.71, s*2.62, 3.19), (x+t*.32, s*2.62, 3.61), .095)
        for y in (-2.49, -.83, .83, 2.49):
            beam((s*3.85, y, 3.12), (s*3.85, y, 5), .146)
        for y in (-1.66, 0, 1.66):
            window(s*3.84, y, 4.06, True)
        # Hipped slate roof, with raised seams along the hips.
        face([(-4.2, s*3, 4.91), (4.2, s*3, 4.91), (1.37, 0, 7.43), (-1.37, 0, 7.43)], SLATE)
        face([(s*4.2, -3, 4.91), (s*4.2, 3, 4.91), (s*1.37, 0, 7.43)], SLATE)
        beam((-4.2, s*3, 4.9), (4.2, s*3, 4.9), .18, TIMBER)
        beam((s*4.2, -3, 4.9), (s*4.2, 3, 4.9), .18, TIMBER)
        for t in (-1, 1):
            beam((s*4.2, t*3, 4.91), (s*1.37, 0, 7.43), .128, EDGE)
        # Stone arcade with banners and projecting meeting gallery.
        for x in (1.14, 3.48):
            box((s*x, -2.96, 1.46), (.26, .29, 2.94), ROCK)
            for z in (.25, 2.66):
                box((s*x, -2.96, z), (.46, .46, .37), ROCK)
            for dx in (-.41, .41):
                beam((s*x, -2.96, 2.2), (s*x+dx, -2.96, 2.86), .14, OAK)
        x = s*1.57
        box((x, -3.43, 2.75), (.62, .05, 1.83), BLUE)
        face([(x-.31, -3.46, 1.85), (x+.31, -3.46, 1.85), (x, -3.46, 1.5)], BLUE)
        face([(x-.23, -3.46, 2.56), (x, -3.46, 2.92), (x+.23, -3.46, 2.56), (x, -3.46, 2.2)], GILT)
    box((0, -2.99, 2.96), (7.6, .9, .18), OAK)
    box((0, -3.36, 3.83), (7.59, .12, .12), EDGE)
    for i in range(21):
        box((i*.37-3.7, -3.36, 3.4), (.086, .11, .83), OAK)
    entrance(-2.51, True)
    beam((-1.43, 0, 7.43), (1.43, 0, 7.43), .165, EDGE)
    lathe((0, 0, 0), [(6.33, .77), (7.66, .77), (7.75, .87), (7.78, 0)], PINE)
    for s in (-1, 1):
        for t in (-1, 1):
            beam((s*.48, t*.48, 7.71), (s*.48, t*.48, 8.8), .125, TIMBER)
    lathe((0, 0, 0), [(7.89, .41), (8.02, .32), (8.41, .22), (8.58, .08), (8.81, .07)], GILT)
    lathe((0, 0, 0), [(8.74, 1.07), (8.87, 1.07), (9.13, .57), (9.88, .04)], SLATE)
    lathe((0, 0, 0), [(9.72, .03), (9.9, .17), (10.13, .01)], GILT)
    part('council')


def scaffolding():
    # The central doorway stays open for deliveries.
    for s in (-1, 1):
        for x in (1.37, 2.6, 3.83):
            beam((s*x, -3.13, -.15), (s*x, -3.13, 3.83), .117, EDGE)
        for h in (.29, 2.6, 3.47):
            beam((s*1.26, -3.13, h), (s*3.98, -3.13, h), .091, PINE)
        for t in (-1, 1):
            beam((s*(2.6+t*1.2), -3.21, .22), (s*(2.6-t*1.2), -3.21, 2.58), .1, EDGE)
        box((s*2.64, -2.98, 2.58), (2.72, .68, .14), PINE)
        for y in (0, 2.7):
            box((s*3.87, y, 1.92), (.12, .12, 4), EDGE)
        for h in (2.6, 3.47):
            box((s*3.86, 0, h), (.12, 6.3, .12), EDGE)
    for x in (2.31, 2.9):
        beam((x, -3.51, 0), (x, -3.22, 3.08), .084, OAK)
    for i in range(9):
        box((2.61, -3.51+i*.033, .25+i*.32), (.75, .093, .084), EDGE)
    part('scaffold')


def generate():
    camp()
    winter_lodge()
    elder()
    manor()
    council()
    scaffolding()
