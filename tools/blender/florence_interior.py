# Furniture for the Florence interior, modelled in Blender: rounded, bevelled,
# tufted and curved pieces, exported as one GLB (one named object per model).
#   blender -b --factory-startup --python tools/blender/florence_interior.py -- <outdir>
# Origin: centre of the footprint on the floor; the front faces glTF +Z (Blender -Y).
import bpy, bmesh, math, sys, os, random
from mathutils import Vector

out = sys.argv[sys.argv.index('--') + 1] if '--' in sys.argv else '.'
os.makedirs(out, exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
random.seed(7)

def mat(name, rgb, rough=0.7, metal=0.0):
    m = bpy.data.materials.new(name); m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*rgb, 1); b.inputs['Roughness'].default_value = rough; b.inputs['Metallic'].default_value = metal
    return m
def hexc(h): h = h.lstrip('#'); return tuple(pow(int(h[i:i+2], 16) / 255, 2.2) for i in (0, 2, 4))
M = {k: mat(k, hexc(c), r, mt) for k, (c, r, mt) in {
    'fabric': ('#7d8d9c', .95, 0), 'fabric2': ('#c9ae84', .95, 0), 'cream': ('#efe9db', .9, 0), 'linen': ('#f3efe6', .95, 0),
    'wood': ('#8a5a35', .55, 0), 'oak': ('#b78a58', .6, 0), 'dark': ('#1d2024', .5, .2), 'brass': ('#c8a35a', .3, .9),
    'steel': ('#aab0b6', .3, .9), 'stone': ('#e7e2d6', .25, 0), 'leaf': ('#3f8a45', .8, 0), 'leaf2': ('#2f6f38', .8, 0),
    'pot': ('#cfc7b6', .7, 0), 'soil': ('#2b2118', 1, 0), 'glass': ('#cfe6ef', .05, 0), 'screen': ('#0b1118', .2, 0),
    'blue': ('#355c86', .95, 0), 'rug': ('#3c5f86', 1, 0), 'white': ('#f6f3ea', .6, 0), 'warm': ('#ffe9bd', .5, 0),
    'green': ('#6c8f5c', .95, 0), 'rust': ('#b0654a', .95, 0)}.items()}
parts = []
def fin(o, m, smooth=True, ang=50):
    o.data.materials.append(M[m]) if isinstance(m, str) else None
    if smooth:
        bpy.context.view_layer.objects.active = o
        bpy.ops.object.shade_smooth()
        o.data.use_auto_smooth = True; o.data.auto_smooth_angle = math.radians(ang)
    parts.append(o); return o
def modifier(o, kind, **kw):
    md = o.modifiers.new(kind, kind)
    for k, v in kw.items(): setattr(md, k, v)
    bpy.context.view_layer.objects.active = o
    bpy.ops.object.modifier_apply(modifier=md.name)
def rbox(size, loc, m, bev=0.03, seg=3, sub=0, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc, rotation=rot)
    o = bpy.context.object; o.scale = size; bpy.ops.object.transform_apply(scale=True, rotation=False)
    modifier(o, 'BEVEL', width=bev, segments=seg, limit_method='NONE')
    if sub: modifier(o, 'SUBSURF', levels=1, render_levels=1) if sub > 1 else None
    return fin(o, m)
def cylinder(r, h, loc, m, v=24, rot=(0, 0, 0), r2=None, bev=0.0):
    bpy.ops.mesh.primitive_cone_add(vertices=v, radius1=r, radius2=r if r2 is None else r2, depth=h, location=loc, rotation=rot)
    o = bpy.context.object
    if bev: modifier(o, 'BEVEL', width=bev, segments=2, limit_method='ANGLE')
    return fin(o, m)
def sphere(r, loc, m, scale=(1, 1, 1), seg=16):
    bpy.ops.mesh.primitive_uv_sphere_add(radius=r, segments=seg, ring_count=seg // 2, location=loc)
    o = bpy.context.object; o.scale = scale; bpy.ops.object.transform_apply(scale=True)
    return fin(o, m)
def tube(points, r, m, bev_res=4):
    cu = bpy.data.curves.new('c', 'CURVE'); cu.dimensions = '3D'; cu.bevel_depth = r; cu.bevel_resolution = bev_res; cu.use_fill_caps = True
    sp = cu.splines.new('POLY'); sp.points.add(len(points) - 1)
    for p, c in zip(sp.points, points): p.co = (*c, 1)
    o = bpy.data.objects.new('t', cu); bpy.context.collection.objects.link(o)
    bpy.context.view_layer.objects.active = o; o.select_set(True)
    bpy.ops.object.convert(target='MESH'); o = bpy.context.object
    return fin(o, m)
def finish(name):
    global parts
    bpy.ops.object.select_all(action='DESELECT')
    for o in parts: o.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    bpy.ops.object.join()
    o = bpy.context.object; o.name = name; o.location = (0, 0, 0)
    bpy.ops.object.select_all(action='DESELECT')
    tris = sum(len(p.vertices) - 2 for p in o.data.polygons)
    print('model', name, tris, 'tris'); parts = []
    return o

# Blender: x right, y back (-y is the front), z up
# ---------------------------------------------------------------- sofa (3-seater, rolled arms, tufted back, wood legs)
def sofa(name, W, fab, extra=0):
    D, H = 0.95, 0.85
    rbox((W, D, 0.22), (0, 0, 0.28), 'dark', 0.02)                           # plinth frame
    for sx in (-1, 1):
        for sy in (-1, 1): cylinder(0.035, 0.16, (sx * (W / 2 - 0.12), sy * (D / 2 - 0.12), 0.08), 'wood', 10, r2=0.025)
    n = 3 if W > 1.8 else 2
    sw = (W - 0.36) / n
    for i in range(n):
        x = -W / 2 + 0.18 + sw * (i + 0.5)
        rbox((sw - 0.02, D - 0.22, 0.2), (x, -0.1, 0.5), fab, 0.07, 4, 1)      # seat cushion
        rbox((sw - 0.04, 0.2, 0.46), (x, 0.3, 0.72), fab, 0.08, 4, 1, (math.radians(-10), 0, 0))  # back cushion
        for t in (-0.25, 0.25):
            sphere(0.018, (x + t * sw, 0.19, 0.75), 'dark', (1, 1, 1), 8)       # tufting buttons
    for sx in (-1, 1):
        rbox((0.18, D, 0.5), (sx * (W / 2 - 0.09), 0, 0.5), fab, 0.07, 4, 1)  # padded arms
        cyl = cylinder(0.09, D - 0.04, (sx * (W / 2 - 0.09), 0, 0.77), fab, 16, rot=(math.pi / 2, 0, 0)); cyl.scale = (1, 1, 1)
    rbox((W, 0.14, H - 0.2), (0, D / 2 - 0.07, 0.55 + (H - 0.2) / 2 - 0.2), fab, 0.06, 4, 1)  # back frame
    for sx in (-1, 1): rbox((0.4, 0.12, 0.38), (sx * (W / 2 - 0.45), 0.02, 0.78), 'linen' if extra else 'fabric2', 0.07, 4, 1, (math.radians(-12), 0, math.radians(sx * 8)))  # throw pillows
    return finish(name)
sofa('sofa', 2.3, 'fabric', 1)
sofa('sofa_tan', 1.7, 'fabric2')

# ---------------------------------------------------------------- armchair
rbox((0.82, 0.8, 0.2), (0, 0, 0.3), 'dark', 0.02)
rbox((0.64, 0.64, 0.17), (0, -0.04, 0.46), 'fabric2', 0.07, 4, 1)
rbox((0.7, 0.16, 0.5), (0, 0.32, 0.68), 'fabric2', 0.08, 4, 1, (math.radians(-12), 0, 0))
for sx in (-1, 1): rbox((0.14, 0.78, 0.4), (sx * 0.34, 0, 0.52), 'fabric2', 0.06, 4, 1)
for sx in (-1, 1):
    for sy in (-1, 1): cylinder(0.03, 0.2, (sx * 0.33, sy * 0.3, 0.1), 'wood', 10, r2=0.02)
finish('armchair')

# ---------------------------------------------------------------- round coffee table, stone top, brass legs
cylinder(0.5, 0.04, (0, 0, 0.4), 'stone', 40, bev=0.01)
cylinder(0.38, 0.03, (0, 0, 0.18), 'stone', 32, bev=0.008)
for a in (0.4, 2.5, 4.6):
    tube([(math.cos(a) * 0.4, math.sin(a) * 0.4, 0.4), (math.cos(a) * 0.34, math.sin(a) * 0.34, 0.18), (math.cos(a) * 0.3, math.sin(a) * 0.3, 0.0)], 0.014, 'brass')
finish('coffee_table')

# ---------------------------------------------------------------- dining chair: curved back, tapered legs
rbox((0.44, 0.42, 0.05), (0, 0, 0.46), 'cream', 0.025, 3, 1)
for sx in (-1, 1):
    for sy in (-1, 1):
        zz = 0.23
        tube([(sx * 0.2, sy * 0.18, 0.44), (sx * 0.22, sy * 0.21 + (0.03 if sy > 0 else -0.01), 0.0)], 0.017, 'oak')
for a in range(-5, 6):
    t = a / 5; x = t * 0.2
    rbox((0.035, 0.03, 0.34), (x, 0.2 + 0.03 * (1 - t * t) * -1, 0.68), 'oak', 0.008, 2, 0, (math.radians(-8), 0, 0))
rbox((0.46, 0.04, 0.05), (0, 0.19, 0.86), 'oak', 0.015, 3, 1)
finish('dining_chair')

# ---------------------------------------------------------------- dining table: oval oak top, pedestal legs
bpy.ops.mesh.primitive_cylinder_add(vertices=40, radius=0.5, depth=0.05, location=(0, 0, 0.74)); o = bpy.context.object
o.scale = (1.7, 1.0, 1); bpy.ops.object.transform_apply(scale=True); modifier(o, 'BEVEL', width=0.012, segments=2, limit_method='ANGLE'); fin(o, 'oak')
for sx in (-1, 1):
    tube([(sx * 0.55, 0, 0.72), (sx * 0.5, 0, 0.35), (sx * 0.58, 0, 0.0)], 0.04, 'dark')
rbox((0.15, 0.06, 0.04), (0, 0, 0.0), 'dark', 0.01)
finish('dining_table')

# ---------------------------------------------------------------- bed: padded headboard, duvet with pillows
rbox((1.75, 2.15, 0.28), (0, 0, 0.22), 'wood', 0.03, 3)
rbox((1.7, 2.05, 0.24), (0, -0.02, 0.46), 'linen', 0.07, 4, 1)                   # mattress
rbox((1.76, 1.45, 0.1), (0, -0.28, 0.62), 'blue', 0.05, 4, 1)                     # duvet
for k in range(5): rbox((1.74, 0.09, 0.04), (0, -0.78 + k * 0.28, 0.66), 'blue', 0.03, 3, 1)   # quilting folds
rbox((1.76, 0.5, 0.05), (0, -0.98, 0.58), 'blue', 0.02, 3, 1)                     # foot throw
rbox((1.95, 0.14, 1.15), (0, 1.1, 0.7), 'fabric2', 0.06, 4, 1)                    # tufted headboard
for i in range(4):
    for j in range(3): sphere(0.022, (-0.66 + i * 0.44, 1.01, 0.72 + j * 0.28), 'dark', (1, 1, 1), 8)
for sx in (-0.45, 0.45):
    rbox((0.62, 0.34, 0.14), (sx, 0.72, 0.65), 'white', 0.06, 4, 1, (math.radians(-14), 0, 0))
    rbox((0.45, 0.3, 0.12), (sx, 0.55, 0.78), 'linen', 0.06, 4, 1, (math.radians(-28), 0, 0))
rbox((0.5, 0.2, 0.34), (0.0, 0.1, 0.78), 'rust', 0.07, 4, 1, (math.radians(-6), 0, 0))
finish('bed')

# ---------------------------------------------------------------- bedside table with a lamp
rbox((0.45, 0.4, 0.5), (0, 0, 0.3), 'wood', 0.02, 3)
rbox((0.4, 0.015, 0.14), (0, -0.2, 0.42), 'oak', 0.005, 2); sphere(0.012, (0, -0.215, 0.42), 'brass', (1, 1, 1), 8)
for sx in (-1, 1):
    for sy in (-1, 1): cylinder(0.02, 0.1, (sx * 0.19, sy * 0.16, 0.04), 'dark', 8)
cylinder(0.07, 0.015, (0, 0, 0.56), 'brass', 20); cylinder(0.015, 0.22, (0, 0, 0.68), 'brass', 8)
cylinder(0.14, 0.2, (0, 0, 0.88), 'warm', 24, r2=0.1)
finish('bedside')

# ---------------------------------------------------------------- floor lamp
cylinder(0.14, 0.02, (0, 0, 0.01), 'dark', 24); tube([(0, 0, 0), (0, 0, 1.2), (0.12, 0, 1.55), (0.3, 0, 1.55)], 0.012, 'brass')
cylinder(0.17, 0.25, (0.32, 0, 1.44), 'warm', 24, r2=0.11)
finish('floor_lamp')

# ---------------------------------------------------------------- fiddle-leaf plant in a pot (big curved leaves)
def leaf(base, ang, tilt, length, width, m):
    bm = bmesh.new(); n = 7
    for i in range(n + 1):
        t = i / n; w = width * math.sin(math.pi * min(1, t * 0.9 + 0.05)) ** 0.7
        y = length * t; z = -0.5 * (length * t) ** 2 * 0.9 * math.radians(tilt) * 3
        bm.verts.new((-w / 2, y, z)); bm.verts.new((w / 2, y, z - 0.03 * w))
    bm.verts.ensure_lookup_table()
    for i in range(n): bm.faces.new((bm.verts[2 * i], bm.verts[2 * i + 1], bm.verts[2 * i + 3], bm.verts[2 * i + 2]))
    me = bpy.data.meshes.new('leaf'); bm.to_mesh(me); bm.free()
    o = bpy.data.objects.new('leaf', me); bpy.context.collection.objects.link(o)
    o.location = base; o.rotation_euler = (math.radians(90 - tilt), 0, ang)
    bpy.context.view_layer.objects.active = o; o.select_set(True)
    modifier(o, 'SOLIDIFY', thickness=0.006)
    return fin(o, m)
def plant(name, h, pot_r, leaves):
    cylinder(pot_r, h * 0.28, (0, 0, h * 0.14), 'pot', 28, r2=pot_r * 0.78, bev=0.012)
    cylinder(pot_r * 0.92, 0.02, (0, 0, h * 0.28 - 0.005), 'soil', 24)
    tube([(0, 0, h * 0.28), (0.02, 0.01, h * 0.55), (-0.01, 0, h * 0.8)], 0.016, 'wood')
    for i in range(leaves):
        a = i * 2.4 + random.random() * 0.5; r = i / leaves
        leaf((math.cos(a) * 0.03, math.sin(a) * 0.03, h * (0.5 + 0.45 * r)), a, 25 + 40 * (1 - r) + random.random() * 15, 0.3 + 0.1 * random.random(), 0.15, 'leaf' if i % 2 else 'leaf2')
    return finish(name)
plant('plant', 1.5, 0.22, 22)
plant('plant_small', 0.8, 0.14, 12)

# ---------------------------------------------------------------- pendant globe lamp
tube([(0, 0, 0.0), (0, 0, 0.9)], 0.006, 'dark', 3)
sphere(0.2, (0, 0, -0.18), 'warm', (1, 1, 1), 24)
cylinder(0.05, 0.03, (0, 0, 0.92), 'brass', 16)
finish('pendant')

# ---------------------------------------------------------------- chandelier for the lobby: brass ring with hanging orbs
for k in range(3):
    bpy.ops.mesh.primitive_torus_add(major_radius=0.35 + k * 0.28, minor_radius=0.012, major_segments=40, minor_segments=8, location=(0, 0, k * -0.15)); fin(bpy.context.object, 'brass')
for k in range(3):
    for i in range(6 + k * 4):
        a = i / (6 + k * 4) * math.tau; R = 0.35 + k * 0.28
        tube([(math.cos(a) * R, math.sin(a) * R, k * -0.15), (math.cos(a) * R, math.sin(a) * R, k * -0.15 - 0.25 - 0.1 * ((i + k) % 3))], 0.004, 'brass', 3)
        sphere(0.055, (math.cos(a) * R, math.sin(a) * R, k * -0.15 - 0.3 - 0.1 * ((i + k) % 3)), 'warm', (1, 1, 1), 10)
tube([(0, 0, 0), (0, 0, 0.9)], 0.01, 'brass', 4)
finish('chandelier')

# ---------------------------------------------------------------- TV and low console
rbox((2.0, 0.42, 0.5), (0, 0, 0.3), 'oak', 0.02, 3)
for i in range(3): rbox((0.62, 0.01, 0.38), (-0.66 + i * 0.66, -0.215, 0.32), 'wood', 0.004, 2)
for sx in (-1, 1): cylinder(0.02, 0.1, (sx * 0.9, 0, 0.04), 'dark', 8, r2=0.015)
rbox((1.35, 0.04, 0.78), (0, 0, 1.02), 'screen', 0.01, 2)
rbox((0.3, 0.1, 0.03), (0, 0, 0.58), 'dark', 0.01, 2)
finish('tv_console')

# ---------------------------------------------------------------- kitchen run: cabinets with handles, sink, hob, hood
W = 3.0
rbox((W, 0.6, 0.86), (0, 0, 0.46), 'white', 0.012, 2)
for i in range(5):
    x = -W / 2 + 0.3 + i * 0.6
    rbox((0.56, 0.012, 0.8), (x, -0.31, 0.46), 'cream', 0.006, 2); rbox((0.18, 0.02, 0.02), (x, -0.33, 0.8), 'brass', 0.005, 2)
rbox((W + 0.04, 0.64, 0.04), (0, -0.01, 0.91), 'stone', 0.008, 2)
rbox((0.7, 0.4, 0.015), (-0.7, 0, 0.935), 'steel', 0.004, 2); rbox((0.6, 0.3, 0.02), (-0.7, 0, 0.935), 'steel', 0.002, 2)
tube([(-0.7, 0.18, 0.93), (-0.7, 0.18, 1.12), (-0.7, 0.04, 1.2)], 0.012, 'steel')
rbox((0.62, 0.5, 0.012), (0.7, 0, 0.935), 'dark', 0.003, 2)
for i in range(4): cylinder(0.06, 0.008, (0.55 + (i % 2) * 0.3, -0.12 + (i // 2) * 0.25, 0.945), 'steel', 20)
rbox((W, 0.34, 0.7), (0, 0.13, 1.82), 'white', 0.012, 2); rbox((0.76, 0.36, 0.12), (0.7, -0.02, 1.45), 'steel', 0.01, 2, 0, (math.radians(-12), 0, 0))
finish('kitchen')

# ---------------------------------------------------------------- fridge with handles
rbox((0.8, 0.72, 1.9), (0, 0, 0.97), 'steel', 0.03, 3)
rbox((0.78, 0.01, 0.015), (0, -0.365, 0.66), 'dark', 0.003, 2)
for z in (0.5, 1.3): rbox((0.03, 0.04, 0.5), (0.3, -0.39, z), 'dark', 0.01, 2)
finish('fridge')

# ---------------------------------------------------------------- wardrobe: panelled doors with brass pulls
rbox((2.4, 0.6, 2.3), (0, 0, 1.18), 'wood', 0.015, 3)
for i in range(3):
    x = -0.8 + i * 0.8
    rbox((0.76, 0.012, 2.2), (x, -0.31, 1.18), 'oak', 0.006, 2)
    rbox((0.56, 0.01, 0.9), (x, -0.32, 1.7), 'wood', 0.004, 2); rbox((0.56, 0.01, 0.9), (x, -0.32, 0.65), 'wood', 0.004, 2)
    rbox((0.02, 0.03, 0.3), (x + 0.3, -0.34, 1.2), 'brass', 0.006, 2)
finish('wardrobe')

# ---------------------------------------------------------------- reception desk: a curved stone-top counter on a slatted base
def arc_desk(R, a0, a1, h, th, mtop, mbase):
    bm = bmesh.new(); n = 24
    def ring(r, z): return [bm.verts.new((r * math.sin(a0 + (a1 - a0) * i / n), -r * math.cos(a0 + (a1 - a0) * i / n), z)) for i in range(n + 1)]
    for r0, r1, z0, z1 in ((R, R + th, h - 0.06, h),):
        a, b, c, d = ring(r0, z0), ring(r1, z0), ring(r1, z1), ring(r0, z1)
        for i in range(n):
            for q in ((a[i], b[i], b[i + 1], a[i + 1]), (d[i + 1], c[i + 1], c[i], d[i]), (a[i], a[i + 1], d[i + 1], d[i]), (b[i + 1], b[i], c[i], c[i + 1])): bm.faces.new(q)
        bm.faces.new((a[0], d[0], c[0], b[0])); bm.faces.new((b[n], c[n], d[n], a[n]))
    me = bpy.data.meshes.new('d'); bm.to_mesh(me); bm.free()
    o = bpy.data.objects.new('d', me); bpy.context.collection.objects.link(o); bpy.context.view_layer.objects.active = o; o.select_set(True)
    bpy.ops.object.shade_smooth(); fin(o, mtop, False)
arc_desk(1.9, -0.9, 0.9, 1.08, 0.7, 'stone', 'wood')
for i in range(26):                                                              # oak slats on the front of the curve
    a = -0.88 + i * (1.76 / 25); r = 1.92
    rbox((0.07, 0.035, 1.0), (r * math.sin(a), -r * math.cos(a) + 0.0, 0.52), 'oak', 0.008, 2, 0, (0, 0, a))
bpy.ops.mesh.primitive_cylinder_add(vertices=48, radius=1.9, depth=0.06, location=(0, 0, 0.03)); o = bpy.context.object
fin(o, 'dark'); parts.pop()                                                       # (placeholder removed: base plinth is the slats)
bpy.data.objects.remove(o)
rbox((0.6, 0.04, 0.38), (0.1, -1.8, 1.32), 'screen', 0.008, 2)
finish('reception')

# ---------------------------------------------------------------- elevator door pair with brass frame and indicator
rbox((1.75, 0.1, 2.6), (0, 0, 1.3), 'brass', 0.012, 2)
for sx in (-1, 1): rbox((0.7, 0.03, 2.4), (sx * 0.36, -0.04, 1.22), 'steel', 0.006, 2)
rbox((0.02, 0.04, 2.4), (0, -0.05, 1.22), 'dark', 0.004, 2)
rbox((0.5, 0.05, 0.22), (0, -0.04, 2.78), 'dark', 0.01, 2)
finish('elevator')

# ---------------------------------------------------------------- bench / ottoman for the lounge
rbox((1.4, 0.5, 0.36), (0, 0, 0.3), 'fabric2', 0.08, 4, 1)
for sx in (-1, 1):
    for sy in (-1, 1): cylinder(0.025, 0.14, (sx * 0.6, sy * 0.18, 0.07), 'brass', 10, r2=0.018)
finish('bench')

# ---------------------------------------------------------------- exports
bpy.ops.object.select_all(action='SELECT')
bpy.ops.export_scene.gltf(filepath=os.path.join(out, 'florence_interior.glb'), export_format='GLB', use_selection=True,
                          export_apply=True, export_normals=True, export_texcoords=False, export_materials='EXPORT')
print('done')
