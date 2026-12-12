"""Build the reusable medieval scenery library in Blender, Z up.
blender --background --factory-startup --python-exit-code 1 --python tools/scenery.py
"""
from pathlib import Path
from math import sin, cos, pi, tau
from random import Random
import bpy
import bmesh
from mathutils import Vector

BASE = Path(__file__).resolve().parents[1]
OUT = BASE / "src" / "assets"
OUT.mkdir(exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.context.preferences.filepaths.save_version = 0
rng = Random(52347)
V = Vector
verts, faces, colors = [], [], []
oak, pine, dark = '6b3d25', 'ad7845', '402d26'
plaster, cream, stone = 'efdaac', 'fff1cd', 'a4947b'
terra, slate, blue = 'b84d2a', '354866', '2057a5'

def tone(code, gain=1):
    if not isinstance(code, str):
        return tuple(v * gain for v in code)
    return tuple(min(1, int(code[i:i+2],16)/255 * gain) for i in (0,2,4))

def poly(points, color):
    faces.append(tuple(range(len(verts), len(verts)+len(points))))
    verts.extend(tuple(p) for p in points)
    colors.extend([(*tone(color),1)]*len(points))

def block(center, size, color, basis=None):
    ax = basis or (V((1,0,0)), V((0,1,0)), V((0,0,1)))
    a,b,c = [ax[i]*size[i]*.5 for i in range(3)]
    p = V(center)
    vs = [p+x*a+y*b+z*c for z in (-1,1) for x,y in [(-1,-1),(1,-1),(1,1),(-1,1)]]
    for ids,f in [([3,2,1,0],.72),([0,1,5,4],.97),([1,2,6,5],.92),([2,3,7,6],.97),([3,0,4,7],.92),([4,5,6,7],1.05)]:
        poly([vs[i] for i in ids],tone(color,f))

def beam(p,q,w,color,d=None):
    a,b=V(p),V(q)
    z=(b-a).normalized()
    x=z.cross(V((0,1,0)) if abs(z.y)<.96 else V((0,0,1))).normalized()
    block((a+b)*.5,(w,d or w,(a-b).length),color,(x,z.cross(x),z))

def ring(x,y,h,r,n=10):
    return [V((x+cos(i*tau/n)*r,y+sin(i*tau/n)*r,h)) for i in range(n)]

def cone(x,y,z,r,top,height,color,n=10):
    base,end=ring(x,y,z,r,n),ring(x,y,z+height,top,n)
    for i in range(n):
        poly([base[i-1],base[i],end[i],end[i-1]],tone(color,rng.uniform(.91,1.04)))
    poly(base[::-1],tone(color,.75))
    poly(end,color)

def cluster(center,scale,c,rough=.14,sub=1):
    bm=bmesh.new()
    bmesh.ops.create_icosphere(bm,subdivisions=sub,radius=1)
    for v in bm.verts:
        v.co=V(center)+V(tuple(v.co[i]*scale[i]*rng.uniform(1-rough,1+rough) for i in range(3)))
    for face in bm.faces:
        poly([v.co for v in face.verts], tone(c,rng.uniform(.86,1.06)))
    bm.free()

def finish(name, pos):
    mesh=bpy.data.meshes.new(name)
    mesh.from_pydata(verts,[],faces)
    mesh.update()
    attr=mesh.color_attributes.new(name='Color',type='BYTE_COLOR',domain='CORNER')
    attr.data.foreach_set('color_srgb',[n for rgba in colors for n in rgba])
    obj=bpy.data.objects.new(name,mesh)
    bpy.context.collection.objects.link(obj)
    obj.location=pos
    verts.clear()
    faces.clear()
    colors.clear()

def house(w,d,h,roof,grand=False):
    a,b=w/2,d/2
    block((0,0,h*.5),(w,d,h),plaster)
    block((0,0,.12),(w+.21,d+.22,.54),stone)
    block((0,0,.38),(w+.15,d+.15,.14),dark)
    for level in ([h*.52,h] if grand else [h]):
        block((0,0,level-.1),(w+.23,d+.25,.19),oak)
    spans=5 if grand else 3
    for side in (-1,1):
        for i in range(spans+1):
            x=-a+w*i/spans
            block((x,b*side,h*.5),(.15,.16,h),oak)
            if i==spans: continue
            cx=x+w/spans*.5
            for z in ([h*.28,h*.76] if grand else [h*.55]):
                if i==spans//2 and z<h*.6: continue
                block((cx,(b+.04)*side,z),(.46,.13,.69),dark)
                block((cx,(b+.11)*side,z),(.29,.035,.52),'e7a14c')
                block((cx,(b+.14)*side,z),(.05,.04,.57),oak)
                block((cx,(b+.12)*side,z-.35),(.65,.21,.08),pine)
            if grand:
                beam((x,b*side,h*.52),(x+w/spans*.5,b*side,h-.10),.095,oak)
        for k in range(1,4):
            block((a*side,-b+k*d/4,h*.5),(.18,.16,h),oak)
        for k in (-1,1):
            block(((a+.04)*side,k*b*.33,h*.59),(.14,.43,.58),dark)
    block((0,-b-.07,.77),(.91,.18,1.5),dark)
    for i in range(5):block((i*.146-.29,-b-.17,.73),(.136,.04,1.32),oak)
    for z in (.38,1):block((0,-b-.2,z),(.8,.04,.075),dark)
    block((0,-b-.43,.12),(1.6,.68,.24),stone)
    rise=d*.55
    for side in (-1,1):
        x=a*side
        tri=[(x,-b,h),(x,b,h),(x,0,h+rise)]
        poly(tri if side>0 else tri[::-1],cream)
        beam((x,0,h),(x,0,h+rise),.15,oak)
        for k in (-1,1):beam((x,k*b,h),(x,0,h+rise),.17,dark)
        # Overlapping shingle courses
        for i in range(9):
            def slope(t):
                return (0,side*(b+.30)*t,h+rise+.12-(rise+.29)*t)
            shade=tone(roof,rng.uniform(.92,1.08))
            beam(slope(i/9),slope((i+1.13)/9),w+.58,shade,.145)
            for tile in range(int(w/.43)):
                tx=-a+.11+.43*tile+(.18 if i%2 else 0)
                _,py,pz=slope((i+.04)/9)
                _,qy,qz=slope((i+1)/9)
                beam((tx,py,pz+.106),(tx,qy,qz+.106),.023,tone(shade,.74),.028)
        beam((-a-.35,side*(b+.30),h-.23),(a+.35,side*(b+.30),h-.23),.16,dark)
    beam((-a-.38,0,h+rise+.14),(a+.38,0,h+rise+.14),.2,roof)
    block((a-.6,.6,h+rise-.23),(.51,.53,2.1),stone)
    block((a-.6,.6,h+rise+.83),(.66,.67,.22),dark)

def pennant(x,y,z):
    cone(x,y,z,.055,.05,1.65,dark,7)
    cluster((x,y,z+1.65),(.11,.11,.14),'edb044')
    for n in range(7):
        a,b=n/7,(n+1)/7
        def at(t,dy):
            return (x+1.65*t,y+.17*sin(7*t),z+1.56-.17*t+dy*(1-t*.58))
        poly([at(a,-.68),at(b,-.68),at(b,0),at(a,0)],blue if n!=1 else 'ffd489')

house(6.7,3.8,3.65,terra,True)
# Gate tower, relief blocks and a steep blue slate roof
x,y=-1.98,-1.37
block((x,y,3.18),(2.14,2.26,6.65),'d5c6ab')
for i in range(7):
    for j in range(2):
        block((x-1+j*2,y-1.11,.45+i*.79),(.28,.26,.45),'a49888')
for z in [1.73,4.7,6.46]:
    block((x,y,z),(2.39,2.49,.18),stone)
for j in (-1,1):
    for i in (-.43,.43):
        block((x+i,y+j*1.14,5.55),(.39,.12,.87),dark)
        block((x+j*1.08,y+i,5.55),(.12,.39,.87),dark)
block((x,y-1.21,3.14),(.93,.05,1.93),blue)
poly([(x-.465,y-1.22,2.2),(x,y-1.22,1.74),(x+.465,y-1.22,2.2)],blue)
for j in (-1,1):
    beam((x+j*.39,y-1.26,2.27),(x+j*.39,y-1.26,4.1),.033,'e8b848')
    beam((x,y-1.26,2.57),(x+j*.25,y-1.26,3.17),.071,'ffdb82')
    beam((x,y-1.26,3.77),(x+j*.25,y-1.26,3.17),.071,'ffdb82')
beam((x-.62,y-1.28,4.19),(x+.62,y-1.28,4.19),.084,dark)
for i in range(13):
    for j in range(4):
        cx=x-.77+.51*j
        if i<9 and j in [0,3]:
            block((cx,y-1.133,.26+.36*i),(.48,.025,.32),tone('d7c6ae',rng.uniform(.88,1.09)))
for i in range(6):
    r=1.48-i*.218
    def square(rad,z):
        return [(x+u*rad,y+v*rad,z) for u,v in ((-1,-1),(1,-1),(1,1),(-1,1))]
    h=6.54+i*.48
    a,b=square(r,h),square(r-.30,h+.56)
    for k in range(4):
        poly([a[k-1],a[k],b[k],b[k-1]],tone(slate,1.01+.035*i))
        beam(a[k-1],a[k],.06,'253551')
        beam(a[k],b[k],.085,'57647a')
    poly(a[::-1],dark)
    poly(b,slate)
pennant(x,y,9.52)
for i in range(3):block((.32,-2.16-i*.37,.38-i*.13),(1.85,.56,.27),stone)
finish('Hall',(-14,2,0))
house(3.35,2.45,2.04,'9c4827')
finish('Cottage',(-6,3,0))
house(3.86,2.55,2.12,'705036')
finish('Barn',(-1,3,0))

cone(0,0,-.12,1.5,.87,5.0,'ece0c0',14)
for z in (.18,2.8,4.76):cone(0,0,z,1.59-z*.125,1.59-z*.125,.15,oak,14)
cone(0,0,4.88,1.42,.09,1.95,'954122',14)
block((0,-1.34,.73),(.76,.3,1.38),oak)
for i in (1,-1):block((1.13*i,0,3.21),(.18,.46,.74),dark)
beam((0,0,4.35),(0,-1.64,4.35),.25,dark)
finish('Mill',(4,4,0))
for i in range(4):
    a=i*pi/2
    def arm(u,v):
        return (u*cos(a)+v*sin(a),0,u*sin(a)-v*cos(a))
    beam(arm(0,0),arm(3.89,0),.14,oak)
    beam(arm(.93,.405),arm(3.82,.405),.72,cream,.055)
    for j in range(9):beam(arm(1+j*.35,0),arm(1+j*.35,.87),.049,pine)
cluster((0,0,0),(.32,.33,.32),oak)
finish('Sails',(4,2.3,4.35))

for variant in range(3):
    cone(0,0,-.13,.205,.048,4.75,'68432a',7)
    for i in range(6):
        n=14
        r=(1.34-.18*i)*rng.uniform(.93,1.08)
        z=.86+i*.72
        peak=V((.09*variant,.02,z+2.03-i*.11))
        band=ring(0,0,z,r,n)
        for j,pt in enumerate(band):
            pt.xy*=rng.uniform(.7,1.07) if j%2 else rng.uniform(.47,.67)
            pt.z+=rng.uniform(-.31,.27)
        for j in range(n):
            col=tone(['1e4935','315932','205341'][variant],rng.uniform(.83,1.12)+.056*i)
            poly((band[j-1],band[j],peak),col)
            poly((band[j],band[j-1],(0,0,z-.13)),tone(col,.68))
    finish('Fir'+str(variant),(-12+variant*3,11,0))
for variant in range(3):
    cone(0,0,-.13,.26,.13,3.35,'644226',7)
    c=['668336','789538','94a640'][variant]
    for i in range(7):
        t=tau*i/7
        v=(cos(t)*1.13,sin(t)*1.13,rng.uniform(2.35,3.8))
        beam((0,0,1.17),v,.18,'754c2b')
        cluster(v,(1.13,1.15,1.14),tone(c,rng.uniform(.8,1.07)),.23)
    cluster((0,0,4.13),(1.45,1.41,1.2),tone(c,1.11),.19)
    finish('Oak'+str(variant),(-2+variant*5,12,0))
for n,c in enumerate(('787874','99968b','605c56')):
    cluster((0,0,.25),(1.02,.85,.86),c,.28,2)
    if n==2:
        for i in range(8):
            cluster((rng.uniform(-.64,.64),rng.uniform(-.6,.6),rng.uniform(.62,1.03)),(.24,.22,.28),'dfa742',.24)
    finish('Rock'+str(n),(10+n*2.7,5,0))
for i in range(3):
    cluster((.23*cos(i*2),.24*sin(i*2),.27),(.51,.42,.49),'667c2e')
finish('Shrub',(11,1,0))
for x in (-1,1):
    block((x,0,.58),(.14,.15,1.29),oak)
for z in (.39,.94):
    block((0,0,z),(2.09,.1,.132),pine)
finish('Fence',(15,1,0))
for i in range(24):
    x=-5.75+i*.5
    block((x,0,-.1),(.48,3.9,.23),tone('ae7949',rng.uniform(.83,1.07)))
for side in (-1,1):
    y=side*1.89
    for j in range(7):
        block((-6+j*2,y,-.55),(.22,.23,3.49),oak)
    block((0,y,.97),(12.33,.16,.17),pine)
    block((0,y,-.4),(12.4,.28,.45),dark)
finish('Bridge',(0,-7,0))
for i in range(12):
    x,y=rng.uniform(-.22,.22),rng.uniform(-.22,.22)
    poly([(x-.04,y,0),(x+.04,y-.03,0),(x+rng.uniform(-.19,.19),y+.08,rng.uniform(.17,.55))],rng.choice(['95a643','9eab43','75912d']))
finish('Grass',(-13,-6,0))
for i in range(8):
    x,y=rng.uniform(-.27,.27),rng.uniform(-.24,.24)
    h=rng.uniform(.51,.85)
    poly([(x-.055,y,0),(x+.055,y,0),(x+.08,y+.02,h)],rng.choice(['e1ba51','af8e32','e3b13d']))
    poly([(x+.02,y,h*.66),(x+.105,y,h*.74),(x+.04,y,h+.12)],'ffe18a')
finish('Wheat',(-11,-6,0))
for i in range(5):
    x,y=rng.uniform(-.4,.4),rng.uniform(-.4,.4)
    cluster((x,y,rng.uniform(.18,.38)),(.085,.085,.057),'fffcdb' if i%2 else 'efb433')
finish('Flowers',(-9,-6,0))
# Keep a colored material in the editable library. Runtime uses one instanced material.
mat=bpy.data.materials.new('Paint')
mat.use_nodes=True
color=mat.node_tree.nodes.new('ShaderNodeVertexColor')
color.layer_name='Color'
mat.node_tree.links.new(color.outputs['Color'],mat.node_tree.nodes.get('Principled BSDF').inputs['Base Color'])
for ob in bpy.context.scene.objects:ob.data.materials.append(mat)
bpy.ops.wm.save_as_mainfile(filepath=str(BASE/'tools'/'scenery.blend'))
bpy.ops.export_scene.gltf(filepath=str(OUT/'scenery.glb'),export_format='GLB',export_vertex_color='ACTIVE',export_materials='NONE',export_yup=True)
