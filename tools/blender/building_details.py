# Building details for Apex Horizon, modelled in Blender and exported as glTF.
#   blender -b --factory-startup --python tools/blender/building_details.py -- <outdir>
# Each piece is low-poly (the game stamps thousands of them), has its origin
# where it attaches (base centre, or the wall for wall-mounted parts) and
# faces glTF +Z (Blender -Y) away from the wall.
import bpy, bmesh, math, sys, os

out = sys.argv[sys.argv.index('--') + 1] if '--' in sys.argv else '.'
os.makedirs(out, exist_ok=True)

def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)

def mat(name, rgb, rough=0.7, metal=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*rgb, 1)
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal
    return m

def add(obj, m):
    obj.data.materials.append(m)
    for p in obj.data.polygons: p.use_smooth = False
    return obj

def cube(name, size, loc, m, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc, rotation=rot)
    o = bpy.context.object; o.name = name; o.scale = size
    bpy.ops.object.transform_apply(scale=True, rotation=True)
    return add(o, m)

def cyl(name, r, h, loc, m, verts=12, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=r, depth=h, location=loc, rotation=rot)
    o = bpy.context.object; o.name = name
    bpy.ops.object.transform_apply(rotation=True)
    return add(o, m)

def export(name):
    # join into one mesh (keeps a primitive per material) and write it
    bpy.ops.object.select_all(action='SELECT')
    bpy.context.view_layer.objects.active = bpy.context.selected_objects[0]
    bpy.ops.object.join()
    o = bpy.context.object; o.name = name
    bpy.ops.object.shade_flat()
    bpy.ops.export_scene.gltf(filepath=os.path.join(out, name + '.glb'), export_format='GLB', use_selection=True,
                              export_apply=True, export_normals=True, export_texcoords=False, export_materials='EXPORT')
    tris = sum(len(p.vertices) - 2 for p in o.data.polygons)
    print('exported', name, tris, 'tris')

# ---------------------------------------------------------------- water tank
# a plastic rooftop tank (the body takes the game's colour) on a steel stand
reset()
body = mat('body', (1, 1, 1), 0.55)
steel = mat('steel', (0.42, 0.44, 0.46), 0.5, 0.6)
H0 = 1.0  # stand height
for sx in (-0.42, 0.42):
    for sy in (-0.42, 0.42):
        cube('leg', (0.07, 0.07, H0), (sx, sy, H0 / 2), steel)
for sy in (-0.42, 0.42):
    cube('railx', (0.92, 0.06, 0.06), (0, sy, H0 - 0.03), steel)
    cube('bracex', (1.12, 0.04, 0.04), (0, sy, H0 * 0.45), steel, rot=(0, math.radians(38), 0))
for sx in (-0.42, 0.42):
    cube('raily', (0.06, 0.92, 0.06), (sx, 0, H0 - 0.03), steel)
cyl('tank', 0.56, 1.25, (0, 0, H0 + 0.625), body, 16)
for k in range(3):
    cyl('rib', 0.585, 0.06, (0, 0, H0 + 0.22 + k * 0.4), body, 16)
bpy.ops.mesh.primitive_uv_sphere_add(segments=16, ring_count=4, radius=0.56, location=(0, 0, H0 + 1.25))
dome = bpy.context.object; dome.scale = (1, 1, 0.32); bpy.ops.object.transform_apply(scale=True)
bm = bmesh.new(); bm.from_mesh(dome.data)
bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.co.z < -0.001], context='VERTS')
bm.to_mesh(dome.data); bm.free(); add(dome, body)
cyl('lid', 0.18, 0.1, (0, 0, H0 + 1.25 + 0.2), body, 10)
cyl('pipe', 0.04, 0.5, (0.5, 0, H0 - 0.1), steel, 6)
export('water_tank')

# ---------------------------------------------------------------- wall AC unit
reset()
casing = mat('casing', (0.86, 0.86, 0.83), 0.6)
dark = mat('grille', (0.16, 0.17, 0.18), 0.8)
metal = mat('bracket', (0.35, 0.36, 0.38), 0.5, 0.5)
W, Hh, D = 0.82, 0.56, 0.32
cube('box', (W, D, Hh), (0, -D / 2 - 0.08, Hh / 2), casing)
cyl('fan', 0.21, 0.02, (0.12, -D - 0.08 - 0.005, Hh / 2), dark, 14, rot=(math.radians(90), 0, 0))
cyl('hub', 0.05, 0.03, (0.12, -D - 0.08 - 0.02, Hh / 2), casing, 8, rot=(math.radians(90), 0, 0))
for k in range(5):
    cube('slat', (0.2, 0.012, 0.025), (-0.26, -D - 0.085, 0.12 + k * 0.075), dark)
for sx in (-0.3, 0.3):
    cube('arm', (0.04, 0.42, 0.04), (sx, -0.21, -0.03), metal)
    cube('strut', (0.035, 0.035, 0.5), (sx, -0.2, -0.2), metal, rot=(math.radians(-40), 0, 0))
cube('drip', (0.03, 0.03, 0.3), (0.36, -0.1, -0.12), dark)
export('ac_unit')

# ---------------------------------------------------------------- balcony
# 3 m wide, 1.1 m deep: slab, a solid lower panel and a steel railing
reset()
conc = mat('slab', (0.78, 0.77, 0.74), 0.9)
rail = mat('rail', (0.22, 0.23, 0.25), 0.4, 0.7)
BW, BD = 3.0, 1.1
cube('slab', (BW, BD, 0.16), (0, -BD / 2, 0.08), conc)
cube('lip', (BW, 0.08, 0.06), (0, -BD + 0.04, 0.19), conc)
cube('panel', (BW, 0.06, 0.5), (0, -BD + 0.03, 0.41), conc)
for sx in (-BW / 2 + 0.03, BW / 2 - 0.03):
    cube('panelside', (0.06, BD, 0.5), (sx, -BD / 2, 0.41), conc)
cube('toprail', (BW, 0.05, 0.05), (0, -BD + 0.03, 1.02), rail)
for sx in (-BW / 2 + 0.03, BW / 2 - 0.03):
    cube('siderail', (0.05, BD, 0.05), (sx, -BD / 2, 1.02), rail)
n = 13
for k in range(n):
    x = -BW / 2 + 0.03 + k * (BW - 0.06) / (n - 1)
    cube('baluster', (0.025, 0.025, 0.36), (x, -BD + 0.03, 0.84), rail)
export('balcony')

# The artifact host serves JSON but not .glb: convert to self-contained glTF JSON and drop the .glb files.
import subprocess, glob
glbs = glob.glob(os.path.join(out, '*.glb'))
subprocess.run([sys.executable if 'python' in os.path.basename(sys.executable) else 'python3',
                os.path.join(os.path.dirname(os.path.abspath(__file__)), 'glb2json.py'), *glbs], check=True)
for g in glbs: os.remove(g)
