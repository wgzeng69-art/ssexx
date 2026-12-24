# The schools' building kit, modelled in Blender: arcade bays, railings, windows,
# cornices and gates in one style per school, plus shared pieces.
#   blender -b -P tools/blender/school_kit.py -- <out dir> [preview.png]
# Axes as in the game: x along the wall, y up, z into the school (gates) or
# into the building (bays, windows). Colours are slots, filled from each school's
# palette in the game; soft shadows are baked into the vertices.
import sys, os, json, math
import bpy, bmesh, numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
args = sys.argv[sys.argv.index('--') + 1:]; OUT = args[0]; os.makedirs(OUT, exist_ok=True)
WALL, TRIM, ROOF, STEEL, CONC, GLASS, WHITE, WOOD, GOLD, STONE, LEAF, YEL = range(12)
pi = math.pi

class Piece:
    def __init__(s): s.bm = bmesh.new(); s.sl = s.bm.faces.layers.int.new('slot')
    def _take(s, fs, slot):
        for f in fs: f[s.sl] = slot
    def box(s, x0, x1, y0, y1, z0, z1, slot, bev=0.0):
        t = bmesh.new(); v = [t.verts.new((x, y, z)) for x in (x0, x1) for y in (y0, y1) for z in (z0, z1)]
        for f in ((0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)): t.faces.new([v[i] for i in f])
        if bev: bmesh.ops.bevel(t, geom=t.edges[:], offset=bev, segments=1, affect='EDGES')
        s.merge(t, slot)
    def merge(s, t, slot):
        bmesh.ops.recalc_face_normals(t, faces=t.faces[:]); mp = {v: s.bm.verts.new(v.co) for v in t.verts}
        s._take([s.bm.faces.new([mp[v] for v in f.verts]) for f in t.faces], slot); t.free()
    def cyl(s, x, z, y0, y1, r0, r1, slot, n=8, cap=True):
        t = bmesh.new(); a = [t.verts.new((x + math.cos(2 * pi * (k + .5) / n) * r0, y0, z + math.sin(2 * pi * (k + .5) / n) * r0)) for k in range(n)]
        b = [t.verts.new((x + math.cos(2 * pi * (k + .5) / n) * r1, y1, z + math.sin(2 * pi * (k + .5) / n) * r1)) for k in range(n)]
        for k in range(n): t.faces.new([a[k], a[(k + 1) % n], b[(k + 1) % n], b[k]])
        if cap: t.faces.new(b)
        s.merge(t, slot)
    def lathe(s, x, z, prof, slot, n=8):  # [(y, r)...]
        for (y0, r0), (y1, r1) in zip(prof, prof[1:]): s.cyl(x, z, y0, y1, r0, max(r1, .002), slot, n, cap=(y1, r1) == prof[-1])
    def poly(s, pts, z0, z1, slot):  # an outline in the wall's plane, extruded
        t = bmesh.new(); a = [t.verts.new((x, y, z0)) for x, y in pts]; b = [t.verts.new((x, y, z1)) for x, y in pts]; n = len(pts)
        t.faces.new(a); t.faces.new(b[::-1])
        for k in range(n): t.faces.new([a[k], a[(k + 1) % n], b[(k + 1) % n], b[k]])
        bmesh.ops.triangulate(t, faces=[f for f in t.faces if len(f.verts) > 4]); s.merge(t, slot)
    def side(s, pts, x0, x1, slot):  # an outline across the wall (z, y), extruded along it
        t = bmesh.new(); a = [t.verts.new((x0, y, z)) for z, y in pts]; b = [t.verts.new((x1, y, z)) for z, y in pts]; n = len(pts)
        t.faces.new(a); t.faces.new(b[::-1])
        for k in range(n): t.faces.new([a[k], a[(k + 1) % n], b[(k + 1) % n], b[k]])
        bmesh.ops.triangulate(t, faces=[f for f in t.faces if len(f.verts) > 4]); s.merge(t, slot)
    def arch(s, x0, x1, spring, rise, top, z0, z1, slot, kind='round', n=10):  # the wall over an arched opening
        C = curve(x0, x1, spring, rise, kind, n); t = bmesh.new(); L = [[t.verts.new((x, y, z)) for x, y in C] for z in (z0, z1)]; U = [[t.verts.new((x, top, z)) for x, _ in C] for z in (z0, z1)]
        for k in range(len(C) - 1):
            t.faces.new([L[0][k], L[0][k + 1], U[0][k + 1], U[0][k]]); t.faces.new([L[1][k + 1], L[1][k], U[1][k], U[1][k + 1]]); t.faces.new([L[0][k + 1], L[0][k], L[1][k], L[1][k + 1]]); t.faces.new([U[0][k], U[0][k + 1], U[1][k + 1], U[1][k]])
        bmesh.ops.recalc_face_normals(t, faces=t.faces[:]); s.merge(t, slot)
    def rib(s, x0, x1, spring, rise, w, z0, z1, slot, kind='round', n=10, legs=0):  # a moulding along an arch
        C = curve(x0, x1, spring, rise, kind, n); D = curve(x0 - w, x1 + w, spring, rise + w * (1.35 if kind == 'point' else 1), kind, n)
        if legs: C = [(x0, spring - legs)] + C + [(x1, spring - legs)]; D = [(x0 - w, spring - legs)] + D + [(x1 + w, spring - legs)]
        t = bmesh.new(); V = [[t.verts.new((x, y, z)) for x, y in Q] for Q in (C, D) for z in (z0, z1)]
        for k in range(len(C) - 1):
            for a, b in ((0, 1), (1, 3), (3, 2), (2, 0)): t.faces.new([V[a][k], V[a][k + 1], V[b][k + 1], V[b][k]])
        for k in (0, len(C) - 1): t.faces.new([V[0][k], V[1][k], V[3][k], V[2][k]])
        s.merge(t, slot)
    def bars(s, x0, x1, y0, y1, step=.16, r=.016, spear=True, z=0):
        for k in range(int((x1 - x0) / step) + 1):
            x = x0 + k * step; s.box(x - r, x + r, y0, y1, z - r, z + r, STEEL)
            if spear: s.cyl(x, z, y1, y1 + .14, .035, .002, GOLD if spear == 2 else STEEL, 4, False)
        for y in (y0 + .02, y1 - .28): s.box(x0 - .06, x1 + .06, y, y + .06, z - .03, z + .03, STEEL)
        for x in (x0 - .05, x1 + .05): s.box(x - .035, x + .035, y0 - .03, y1, z - .035, z + .035, STEEL)
def curve(x0, x1, spring, rise, kind, n):
    c, h = (x0 + x1) / 2, (x1 - x0) / 2
    if kind == 'point':  # two arcs meeting in a point
        out = []
        for k in range(n + 1):
            t = k / n; u = abs(2 * t - 1); out.append((c + (h * u if t > .5 else -h * u), spring + rise * (.6 * math.sqrt(1 - u * u) + .4 * (1 - u))))
        return out
    return [(c - h * math.cos(pi * k / n), spring + rise * math.sin(pi * k / n)) for k in range(n + 1)]

K = {}
ENDS, POST = (-2.0,), False
def piece(name):
    def d(fn):
        global ENDS, POST
        p = Piece(); fn(p); K[name] = p
        if name.endswith('_bay'): ENDS, POST = (0,), True; q = Piece(); fn(q); K[name[:-3] + 'post'] = q; ENDS, POST = (-2.0,), False
        return fn
    return d
W2, T = 2.0, 3.18  # half a bay, wall height

# ================= Assumption: pointed arcades, clustered shafts, tracery
def g_col(p, x, y0=0, y1=2.0, z=.2):
    p.box(x - .25, x + .25, y0, y0 + .22, z - .25, z + .25, STONE, .02); p.box(x - .2, x + .2, y0 + .22, y1, z - .2, z + .2, WALL, .015)
    for a, b in ((-1, 0), (1, 0), (0, -1)): p.cyl(x + a * .19, z + b * .19, y0 + .22, y1, .055, .055, STONE, 6, False)
    p.box(x - .26, x + .26, y1, y1 + .07, z - .26, z + .26, STONE); p.box(x - .29, x + .29, y1 + .07, y1 + .15, z - .28, z + .28, TRIM, .015)
@piece('ac_bay')
def _(p):
    for x in ENDS: g_col(p, x, 0, 1.75)
    for x in ENDS: p.box(x - .22, x + .22, 1.9, T, .0, .4, WALL)
    if POST: return
    p.arch(-W2 + .22, W2 - .22, 1.9, 1.05, T, .06, .32, WALL, 'point', 12); p.rib(-W2 + .24, W2 - .24, 1.9, 1.03, .09, -.0, .38, STONE, 'point', 12)
    p.box(-W2, W2, T - .1, T, -.04, .38, TRIM)
@piece('ac_rail')
def _(p):
    p.box(-W2, W2, .93, 1.05, -.05, .22, STONE, .02); p.box(-W2, W2, 0, .12, -.03, .18, STONE)
    for k in range(6): x = -W2 + .33 + k * .667; p.rib(x - .2, x + .2, .52, .24, .05, -.03, .02, STONE, 'point', 6, legs=.4)
@piece('ac_win')
def _(p):  # opening: x +-1.4, y .9..2.4, the wall's face at z = 0, outside is -z
    p.box(-1.55, 1.55, .78, .9, -.16, .1, STONE, .02)
    for x in (-1.4, 0, 1.4): p.box(x - .06, x + .06, .9, 2.4, -.07, .06, STONE)
    for c in (-.7, .7): p.arch(c - .64, c + .64, 1.75, .6, 2.42, -.05, .05, STONE, 'point', 8); p.box(c - .02, c + .02, .9, 2.3, -.02, .02, STEEL); p.box(c - .64, c + .64, 1.5, 1.54, -.02, .02, STEEL)
    p.rib(-1.46, 1.46, 2.42, .38, .08, -.14, .02, TRIM, 'point', 10)
@piece('ac_cornice')
def _(p):
    p.box(-W2, W2, .72, .92, -.16, .12, STONE); p.box(-W2, W2, .62, .72, -.08, .1, TRIM)
    for k in range(4): x = -1.5 + k; p.box(x - .28, x + .28, .92, 1.3, -.1, .1, WALL); p.box(x - .32, x + .32, 1.3, 1.36, -.13, .13, STONE)
def pinn(p, x, y, r=.2, h=1.0): p.box(x - r, x + r, y, y + .3, -r, r, STONE, .03); p.cyl(x, 0, y + .3, y + .3 + h, r * 1.2, .01, STONE, 4, False); p.cyl(x, 0, y + h + .24, y + h + .36, .07, .07, GOLD, 6)
@piece('ac_main')
def _(p):
    for x in (-3.6, -1.1, 4.6):
        p.box(x - .42, x + .42, -.3, .5, -.42, .42, STONE, .03); p.box(x - .34, x + .34, .5, 3.42, -.34, .34, WALL, .06); p.box(x - .4, x + .4, 3.3, 3.45, -.4, .4, STONE)
        for a in (-1, 1): p.cyl(x + a * .33, -.33, .5, 3.3, .05, .05, STONE, 6, False)
        if x != -1.1: pinn(p, x, 4.1, .24, 1.3)
    p.box(-4, 5, 3.38, 4.14, -.2, .2, TRIM); p.box(-4.05, 5.05, 4.1, 4.2, -.26, .26, STONE)
    p.arch(-.78, 4.28, 2.45, .85, 3.42, -.14, .14, WALL, 'point', 14); p.rib(-.76, 4.26, 2.45, .83, .1, -.2, .2, STONE, 'point', 14)
    p.arch(-3.28, -1.42, 2.3, .85, 3.42, -.14, .14, WALL, 'point', 10); p.rib(-3.26, -1.44, 2.3, .83, .08, -.2, .2, STONE, 'point', 10)
    p.poly([(-1.9, 5.15), (2.9, 5.15), (2.9, 5.3), (.5, 6.7), (-1.9, 5.3)], -.14, .14, WALL); p.box(.44, .56, 6.6, 7.4, -.05, .05, GOLD); p.box(.25, .75, 7.0, 7.1, -.05, .05, GOLD)
    p.rib(.1, .9, 5.55, .5, .07, -.18, .18, STONE, 'point', 8, legs=.25)
    p.bars(-.72, 4.2, .05, 2.1, .16, .016, 2)
@piece('ac_sideA')
def _(p):
    for x in (-3, 3): p.box(x - .34, x + .34, -.3, .4, -.34, .34, STONE, .03); p.box(x - .27, x + .27, .4, 3.0, -.27, .27, WALL, .05); p.box(x - .33, x + .33, 3.0, 3.12, -.33, .33, STONE); pinn(p, x, 3.12, .2, .9)
    p.arch(-2.76, 2.76, 2.1, 1.05, 3.4, -.13, .13, WALL, 'point', 14); p.rib(-2.74, 2.74, 2.1, 1.03, .1, -.18, .18, STONE, 'point', 14); p.box(-2.4, 2.4, 3.34, 3.44, -.18, .18, STONE)
    p.bars(-2.66, .5, .05, 1.9, .17, .016, 2)
@piece('ac_sideB')
def _(p):  # a lychgate: timber roof on stone
    for x in (-3, 3): p.box(x - .36, x + .36, -.3, 1.0, -.9, .9, STONE, .04); [p.box(x - .1, x + .1, 1.0, 2.9, z - .1, z + .1, WOOD) for z in (-.7, .7)]
    for z in (-.7, .7): p.box(-3.2, 3.2, 2.8, 2.98, z - .09, z + .09, WOOD); p.rib(-2.86, 2.86, 2.1, .62, .12, z - .05, z + .05, WOOD, 'point', 10)
    p.side([(-1.3, 2.95), (1.3, 2.95), (0, 3.4)], -3.5, 3.5, ROOF); p.bars(-2.66, .5, .05, 1.7, .17, .016, False)

# ================= La Salle: white concrete, green fins and sun louvres
@piece('ls_bay')
def _(p):
    for x in ENDS: p.box(x - .24, x + .24, 0, T, -.0, .42, WALL, .02); p.box(x - .07, x + .07, .0, T, -.38, .02, TRIM, .01); p.box(x - .28, x + .28, 0, .18, -.04, .46, CONC)
    if POST: return
    for k in range(4): p.side([(-.32, 2.42 + k * .17), (-.06, 2.5 + k * .17), (-.06, 2.53 + k * .17), (-.32, 2.45 + k * .17)], -W2 + .07, W2 - .07, WHITE)
    p.box(-W2, W2, T - .08, T, -.4, .4, TRIM)
@piece('ls_rail')
def _(p):
    p.box(-W2, W2, 1.0, 1.08, -.06, .2, TRIM, .01); p.box(-W2, W2, .02, .14, -.04, .18, WHITE)
    for k in range(20): x = -1.9 + k * .2; p.box(x - .025, x + .025, .14, 1.0, -.045, .02, TRIM if k % 5 == 2 else WHITE)
@piece('ls_win')
def _(p):
    p.box(-1.56, 1.56, .72, .88, -.42, .04, WALL, .015); p.box(-1.56, 1.56, 2.42, 2.56, -.62, .04, WALL, .015)
    for x in (-1.5, 1.5): p.box(x - .06, x + .06, .72, 2.56, -.42, .04, WALL)
    p.box(-1.56, 1.56, 2.36, 2.42, -.62, -.56, TRIM)
    for x in (-1.4, -.47, .47, 1.4): p.box(x - .03, x + .03, .9, 2.4, -.05, .03, WHITE)
    for y in (.93, 1.9, 2.37): p.box(-1.4, 1.4, y - .025, y + .025, -.05, .03, WHITE)
    for k in range(5): y = 1.02 + k * .17; p.side([(-.09, y), (.0, y + .1), (.0, y + .12), (-.09, y + .02)], -.44, .44, WHITE)
@piece('ls_cornice')
def _(p): p.box(-W2, W2, .86, 1.04, -.3, .12, TRIM, .02); p.box(-W2, W2, .56, .62, -.13, .1, WHITE); p.box(-W2, W2, .4, .46, -.13, .1, WHITE)
@piece('ls_main')
def _(p):
    p.box(-4.3, -3.0 - .05, -.3, 6.9, -.35, .35, WALL, .03); p.box(-4.38, -4.18, -.3, 7.3, -.5, .5, TRIM, .02); p.box(-3.98, -3.86, 1.0, 6.4, -.42, .42, TRIM); p.box(-3.6, -3.48, 1.6, 6.4, -.42, .42, TRIM)
    for x in (-1.1, 4.6): p.box(x - .36, x + .36, -.3, 3.4, -.36, .36, WALL, .03); p.box(x - .1, x + .1, .2, 3.4, -.42, .42, TRIM)
    p.box(-4.1, 5.3, 3.38, 4.12, -.2, .2, TRIM); p.side([(-1.7, 5.12), (1.4, 5.12), (1.4, 5.24), (-1.7, 5.36)], -4.2, 5.6, WALL); p.box(-4.2, 5.6, 5.1, 5.38, -1.78, -1.68, TRIM)
    for x in (-1.75, 2.75): p.box(x - .08, x + .08, 4.1, 5.15, -.12, .12, STEEL)
    for k in range(9): y = .15 + k * .22; p.box(-.76, 4.26, y, y + .13, -.03, .03, WHITE)
    for x in (-.7, .95, 2.6, 4.2): p.box(x - .05, x + .05, .05, 2.12, -.05, .05, TRIM)
@piece('ls_sideA')
def _(p):
    for x in (-3, 3): p.box(x - .3, x + .3, -.3, 3.3, -.3, .3, WALL, .03); p.box(x - .08, x + .08, -.2, 4.6, -.4, -.26, TRIM)
    p.box(-3.4, 3.4, 2.9, 3.42, -.22, .22, TRIM, .02); p.box(-3.6, 3.6, 4.42, 4.56, -.9, .5, WALL, .02)
    for x in (-3, 3): p.box(x - .06, x + .06, 3.4, 4.42, -.06, .06, STEEL)
    for k in range(8): y = .15 + k * .22; p.box(-2.72, .56, y, y + .12, -.03, .03, WHITE)
    for x in (-2.68, .52): p.box(x - .05, x + .05, .04, 1.95, -.05, .05, TRIM)
@piece('ls_sideB')
def _(p):  # one leaning blade and a floating green ring
    p.poly([(-3.3, -.3), (-2.75, -.3), (-2.75, 3.4), (-3.3, 5.4)], -.28, .28, TRIM); p.box(2.75, 3.28, -.3, 3.0, -.28, .28, WALL, .03)
    p.box(-3.0, 3.28, 2.9, 3.4, -.2, .2, WALL, .02); p.box(-3.0, 4.2, 4.42, 4.54, -.6, .6, TRIM); p.cyl(4.0, 0, -.3, 4.42, .06, .06, STEEL, 8)
    p.bars(-2.66, .5, .05, 1.95, .12, .02, False)

# ================= Xavier: red tile, white segmental arches, low eaves
def tiles(p, x0, x1, zl, zr, ye, yr, slot=ROOF):  # a gable along the wall with ribs of tile
    m = (zl + zr) / 2; p.side([(zl, ye), (zr, ye), (m, yr)], x0, x1, slot); n = max(2, int((x1 - x0) / .32))
    for k in range(n + 1):
        x = x0 + (x1 - x0) * k / n
        for a in (zl, zr): p.side([(a, ye + .0), (a + (.06 if a > m else -.06), ye + .05), (m, yr + .07), (m, yr - .02)], x - .035, x + .035, slot)
    p.box(x0 - .05, x1 + .05, yr - .02, yr + .12, m - .09, m + .09, slot, .02)
@piece('xs_bay')
def _(p):
    for x in ENDS: p.box(x - .24, x + .24, 0, .5, -.05, .44, TRIM, .03); p.box(x - .21, x + .21, .5, 2.5, -.01, .41, WALL, .03); p.box(x - .25, x + .25, 2.5, 2.62, -.06, .46, TRIM, .02); p.box(x - .2, x + .2, 2.62, T, .0, .4, WALL)
    if POST: return
    p.arch(-W2 + .19, W2 - .19, 2.62, .36, T, .06, .34, WALL, 'round', 10); p.rib(-W2 + .2, W2 - .2, 2.62, .34, .07, .0, .38, WHITE, 'round', 10); p.box(-.12, .12, 2.9, T, -.03, .1, TRIM, .02)
@piece('xs_rail')
def _(p):
    p.box(-W2, W2, .98, 1.1, -.06, .22, TRIM, .02)
    for k in range(5): x = -1.6 + k * .8; p.box(x - .3, x + .3, .28, .8, -.025, .02, WHITE, .02); p.box(x - .22, x + .22, .36, .72, -.04, -.02, TRIM); p.box(x - .025, x + .025, .36, .72, -.05, -.02, WHITE)
@piece('xs_win')
def _(p):
    p.box(-1.55, 1.55, .76, .9, -.18, .05, WHITE, .02); p.side([(.02, 2.95), (-.62, 2.5), (-.62, 2.44), (.02, 2.6)], -1.62, 1.62, ROOF)
    for k in range(11): x = -1.6 + k * .32; p.side([(.02, 2.99), (-.64, 2.54), (-.64, 2.48), (.02, 2.93)], x - .03, x + .03, ROOF)
    for x in (-1.4, 1.4): p.side([(.0, 2.5), (-.5, 2.46), (.0, 2.1)], x - .04, x + .04, WHITE)
    for x in (-1.4, -.7, 0, .7, 1.4): p.box(x - .03, x + .03, .9, 2.4, -.04, .03, WHITE)
    for y in (.92, 1.4, 1.9, 2.38): p.box(-1.4, 1.4, y - .02, y + .02, -.035, .03, WHITE)
@piece('xs_cornice')
def _(p):
    p.box(-W2, W2, .84, 1.0, -.2, .12, WHITE, .02); p.side([(-.5, .98), (.2, .98), (.2, 1.36)], -W2, W2, ROOF)
    for k in range(12): x = -1.84 + k * .333; p.side([(-.53, 1.0), (.2, 1.42), (.2, 1.34), (-.5, .97)], x - .04, x + .04, ROOF)
@piece('xs_main')
def _(p):
    for x in (-3.6, -1.1, 4.6): p.box(x - .42, x + .42, -.3, .7, -.42, .42, TRIM, .03); p.box(x - .34, x + .34, .7, 3.4, -.34, .34, WALL, .05); p.box(x - .42, x + .42, 3.24, 3.4, -.42, .42, WHITE, .02)
    p.box(-4.1, 5.1, 3.38, 4.12, -.2, .2, TRIM)
    for x in (-3.6, 4.6): p.box(x - .22, x + .22, 4.1, 5.15, -.22, .22, WALL)
    for x in (-3.6, -1.75, 2.75, 4.6):
        for sd in (-1, 1): p.side([(sd * .2, 5.0), (sd * 1.15, 5.12), (sd * 1.15, 5.2), (sd * .2, 5.2)], x - .07, x + .07, WOOD)
    p.box(-4.2, 5.2, 5.08, 5.2, -.24, .24, WOOD); tiles(p, -4.7, 5.7, -1.5, 1.5, 5.18, 6.15)
    for e in (-4.7, 5.7): p.poly([(e - .1, 5.95), (e + .1, 5.95), (e + (.35 if e > 0 else -.35), 6.55), (e, 6.35)], -.08, .08, ROOF)
    p.bars(-.72, 4.2, .05, 2.1, .16, .018, False); [p.box(x - .3, x + .3, .85, 1.45, -.04, .04, TRIM, .02) for x in (.5, 3)]
@piece('xs_sideA')
def _(p):
    for x in (-3, 3): p.box(x - .32, x + .32, -.3, .6, -.32, .32, TRIM, .03); p.box(x - .26, x + .26, .6, 2.92, -.26, .26, WALL, .05)
    p.box(-3.4, 3.4, 2.9, 3.42, -.17, .17, TRIM); [p.box(x - .1, x + .1, 3.4, 4.5, -.1, .1, WALL) for x in (-2.6, 2.6)]; tiles(p, -3.8, 3.8, -.95, .95, 4.44, 5.0); p.bars(-2.66, .5, .05, 1.95, .17, .018, False)
@piece('xs_sideB')
def _(p):  # a covered gatehouse you walk through
    for x in (-3, 3):
        for z in (-.0, 3.2): p.box(x - .25, x + .25, -.3, 2.9, z - .25, z + .25, WALL, .04); p.box(x - .3, x + .3, -.3, .6, z - .3, z + .3, TRIM, .03)
        p.box(x - .08, x + .08, 2.6, 2.9, 0, 3.2, WOOD)
    p.box(-3.3, 3.3, 2.88, 3.42, -.18, .18, TRIM); p.box(-3.3, 3.3, 2.88, 3.1, 3.05, 3.35, WOOD); tiles(p, -3.9, 3.9, -.0 + .3, 4.2, 3.08, 4.3); p.bars(-2.66, .5, .05, 1.95, .17, .018, False)

# ================= ICA: white round arches, blue mouldings, turned balusters
@piece('ic_bay')
def _(p):
    for x in ENDS: p.box(x - .25, x + .25, 0, .2, -.05, .45, WHITE, .02); p.lathe(x, .2, [(.2, .3), (.3, .28), (.36, .262), (1.6, .258), (1.66, .29), (1.72, .27)], WHITE, 12); p.box(x - .27, x + .27, 1.72, 1.86, -.07, .47, WHITE, .02); p.box(x - .2, x + .2, 1.86, T, -.0, .4, WALL)
    if POST: return
    p.arch(-W2 + .2, W2 - .2, 1.86, 1.05, T, .05, .35, WALL, 'round', 14); p.rib(-W2 + .21, W2 - .21, 1.86, 1.04, .1, -.02, .4, TRIM, 'round', 14); p.poly([(-.1, 2.86), (.1, 2.86), (.16, T), (-.16, T)], -.08, .3, WHITE)
@piece('ic_rail')
def _(p):
    p.box(-W2, W2, .95, 1.08, -.08, .22, WHITE, .02); p.box(-W2, W2, 0, .12, -.06, .2, WHITE)
    for k in range(10): x = -1.8 + k * .4; p.lathe(x, -.04, [(.12, .06), (.3, .085), (.5, .04), (.72, .06), (.95, .05)], WHITE, 6)
@piece('ic_win')
def _(p):
    p.box(-1.58, 1.58, .76, .9, -.18, .05, WHITE, .02); p.rib(-1.42, 1.42, 2.4, .34, .11, -.1, .02, WHITE, 'round', 10)
    p.poly([(-1.42 * math.cos(pi * k / 10), 2.4 + .34 * math.sin(pi * k / 10)) for k in range(11)], -.02, .02, TRIM)
    for x in (-1.4, -.5, .5, 1.4): p.box(x - .035, x + .035, .9, 2.4, -.05, .03, WHITE)
    p.box(-1.4, 1.4, 1.82, 1.88, -.05, .03, WHITE)
    for e in (-1, 1):
        a, b = sorted((e * 1.47, e * 1.95)); p.box(a, b, .9, 2.4, -.07, -.02, TRIM)
        for k in range(7): p.box(a + .05, b - .05, 1.0 + k * .19, 1.09 + k * .19, -.095, -.06, TRIM)
@piece('ic_cornice')
def _(p):
    p.box(-W2, W2, .84, 1.02, -.26, .12, WHITE, .02); p.box(-W2, W2, .58, .66, -.14, .1, TRIM)
    for k in range(8): x = -1.75 + k * .5; p.box(x - .07, x + .07, .66, .84, -.2, .02, WHITE)
@piece('ic_main')
def _(p):
    for x in (-3.6, -1.1, 4.6): p.box(x - .42, x + .42, -.3, .35, -.42, .42, WHITE, .03); p.box(x - .33, x + .33, .35, 3.4, -.33, .33, WALL, .03); p.box(x - .22, x + .22, .6, 3.0, -.36, .36, WHITE, .02); p.box(x - .42, x + .42, 3.24, 3.42, -.42, .42, WHITE, .02)
    p.box(-4.05, 5.05, 3.38, 4.12, -.2, .2, TRIM); p.box(-4.15, 5.15, 4.08, 4.2, -.3, .3, WHITE, .02)
    for x in (-3.6, 4.6): p.lathe(x, 0, [(4.2, .16), (4.34, .3), (4.6, .34), (4.86, .22), (4.95, .06), (5.2, .02)], WHITE, 12)
    p.arch(-1.8, 2.8, 5.1, .02, 5.12, -.1, .1, WHITE, 'round', 2); C = curve(-1.9, 2.9, 5.1, 1.3, 'round', 16); p.poly(C, -.13, .13, WALL); p.rib(-1.9, 2.9, 5.1, 1.3, .14, -.22, .22, TRIM, 'round', 16)
    p.lathe(.5, 0, [(6.5, .12), (6.62, .16), (6.7, .06)], WHITE, 8); p.box(.45, .55, 6.68, 7.5, -.04, .04, GOLD); p.box(.25, .75, 7.12, 7.22, -.04, .04, GOLD)
    p.rib(.08, .92, 5.5, .42, .06, -.17, .17, WHITE, 'round', 10, legs=.22)
    p.bars(-.72, 4.2, .05, 2.1, .16, .016, 2); [p.rib(x - .5, x + .5, 1.0, .5, .035, -.03, .03, STEEL, 'round', 10) for x in (.45, 3.0)]
@piece('ic_sideA')
def _(p):
    for x in (-3, 3): p.box(x - .34, x + .34, -.3, .3, -.34, .34, WHITE, .03); p.box(x - .26, x + .26, .3, 3.3, -.26, .26, WALL, .03); p.box(x - .34, x + .34, 3.26, 3.44, -.34, .34, WHITE, .02); p.lathe(x, 0, [(3.44, .12), (3.55, .24), (3.75, .26), (3.95, .1), (4.1, .02)], WHITE, 10)
    p.arch(-2.76, 2.76, 2.2, .75, 3.4, -.13, .13, WALL, 'round', 16); p.rib(-2.75, 2.75, 2.2, .74, .1, -.18, .18, TRIM, 'round', 16); p.box(-2.7, 2.7, 3.34, 3.44, -.18, .18, WHITE); p.bars(-2.66, .5, .05, 1.9, .17, .016, 2)
@piece('ic_sideB')
def _(p):  # a small portico with four round columns
    for x in (-3, 3):
        for z in (0, 2.4): p.box(x - .32, x + .32, -.3, .2, z - .32, z + .32, WHITE, .03); p.lathe(x, z, [(.2, .26), (.3, .22), (2.6, .19), (2.7, .27), (2.8, .24)], WHITE, 12)
    p.box(-3.35, 3.35, 2.78, 3.42, -.2, .2, TRIM); p.box(-3.35, 3.35, 2.78, 3.1, 2.15, 2.6, WHITE); [p.box(x - .2, x + .2, 2.78, 3.1, 0, 2.4, WHITE) for x in (-3, 3)]
    p.box(-3.5, 3.5, 3.08, 3.24, .1, 2.8, WHITE, .03); p.bars(-2.66, .5, .05, 1.9, .17, .016, 2)

# ================= JCA: raw concrete frames, deep fins, glass railings
@piece('jc_bay')
def _(p):
    for x in ENDS: p.box(x - .2, x + .2, 0, T, -.0, .42, CONC, .015); p.side([(-.55, 0), (.02, 0), (.02, T), (-.2, T)], x - .06, x + .06, WALL)
    if POST: return
    p.box(-W2, W2, T - .34, T, -.3, .1, CONC, .015); p.box(-.7, -.62, 2.25, T, -.12, .06, TRIM); p.box(.9, .98, 2.25, T, -.12, .06, TRIM)
@piece('jc_rail')
def _(p):
    p.box(-W2, W2, 1.02, 1.08, -.1, .18, STEEL); p.box(-W2, W2, 0, .1, -.08, .16, CONC)
    for x in (-1.95, -.98, 0, .98, 1.95): p.box(x - .025, x + .025, .1, 1.02, -.08, -.03, STEEL)
    for x in (-1.46, -.49, .49, 1.46): p.box(x - .43, x + .43, .16, .96, -.065, -.045, GLASS)
@piece('jc_win')
def _(p):
    p.box(-1.62, 1.62, 2.4, 2.54, -.5, .05, CONC, .01); p.box(-1.62, 1.62, .76, .9, -.5, .05, CONC, .01); p.box(-1.62, -1.48, .76, 2.54, -.5, .05, CONC); p.box(.35, .49, .9, 2.4, -.5, .05, TRIM)
    for x in (-1.4, .37, 1.4): p.box(x - .03, x + .03, .9, 2.4, -.05, .03, STEEL)
    p.box(-1.4, 1.4, 1.95, 1.99, -.05, .03, STEEL)
    for k in range(5): x = .62 + k * .18; p.box(x - .02, x + .02, .9, 2.4, -.34, -.12, WALL)
@piece('jc_cornice')
def _(p): p.box(-W2, W2, .3, 1.06, -.24, .1, CONC, .02); p.box(-W2, W2, .5, .58, -.28, -.2, TRIM)
@piece('jc_main')
def _(p):
    p.box(-4.2, -3.2, -.3, 5.5, -.6, 1.4, CONC, .03); p.box(-1.4, -.82, -.3, 3.4, -.35, .35, WALL, .02); p.box(4.3, 5.2, -.3, 5.5, -.6, 1.4, CONC, .03); p.box(-4.2, 5.2, 5.14, 5.7, -1.3, 1.6, CONC, .03)
    p.box(-3.3, 4.4, 3.38, 4.12, -.2, .2, TRIM); p.box(-3.2, 4.3, 5.08, 5.14, -1.0, -.9, WHITE)
    for k in range(7): x = -.55 + k * .75; p.box(x - .04, x + .04, .05, 2.1, -.1, .1, TRIM)
    for k in range(6): y = .2 + k * .34; p.box(-.76, 4.26, y, y + .06, -.03, .03, STEEL)
@piece('jc_sideA')
def _(p):
    p.box(-3.4, -2.76, -.3, 4.7, -.5, .5, CONC, .03); p.box(2.76, 3.4, -.3, 4.7, -.5, .5, CONC, .03); p.box(-3.4, 3.4, 4.44, 4.9, -.7, .7, CONC, .03); p.box(-2.76, 2.76, 2.95, 3.42, -.15, .15, TRIM)
    for k in range(6): y = .2 + k * .3; p.box(-2.74, .56, y, y + .06, -.03, .03, STEEL)
    for k in range(5): x = -2.65 + k * .78; p.box(x - .04, x + .04, .05, 1.95, -.08, .08, TRIM)
K['jc_sideB'] = K['jc_sideA']

# ================= shared
@piece('deck')
def _(p):  # the way into a car-park building
    for x in (-3, 3):
        p.box(x - .3, x + .3, -.3, 3.0, -.3, .3, CONC, .02)
        for k in range(4): p.box(x - .31, x + .31, .1 + k * .3, .25 + k * .3, -.31, .31, YEL)
    p.box(-3.4, 3.4, 2.9, 3.42, -.3, 1.0, CONC, .02); p.box(-2.7, 2.7, 2.62, 2.74, -.36, -.28, YEL); [p.box(x - .015, x + .015, 2.7, 2.92, -.33, -.31, STEEL) for x in (-2.4, 2.4)]
    for k in range(9): y = .1 + k * .2; p.box(-2.74, .56, y, y + .16, -.03, .03, STEEL)
@piece('portal')
def _(p):  # wide open doors into a building, +-2.8 m, wall face at z = 0
    for x in (-2.8, 2.8): p.box(x - .14, x + .14, 0, 2.75, -.2, .3, TRIM, .02)
    p.box(-2.94, 2.94, 2.6, 2.85, -.2, .3, TRIM, .02); p.box(-3.2, 3.2, 2.85, 2.97, -1.2, .2, WALL, .02)
    for e in (-1, 1):
        for q in (0, 1):
            x = e * (2.62 - q * .07); z0, z1 = .3, 1.25; p.box(x - .025, x + .025, .04, .14, z0, z1, STEEL); p.box(x - .025, x + .025, 2.45, 2.55, z0, z1, STEEL); p.box(x - .025, x + .025, .04, 2.55, z0, z0 + .07, STEEL); p.box(x - .025, x + .025, .04, 2.55, z1 - .07, z1, STEEL); p.box(x - .008, x + .008, .14, 2.45, z0, z1, GLASS)
@piece('desk')
def _(p):
    p.box(-1.3, 1.3, 0, 1.0, -.3, .1, WOOD, .02); p.box(-1.4, 1.4, 1.0, 1.06, -.42, .3, STONE, .01); p.box(-1.1, 1.1, .2, .8, -.33, -.29, TRIM, .02); p.box(-.35, .15, 1.2, 1.55, .06, .1, STEEL); p.box(-.13, -.07, 1.06, 1.2, .06, .1, STEEL); p.box(.5, .8, 1.06, 1.1, -.2, .1, WHITE)
@piece('pot')
def _(p):
    p.lathe(0, 0, [(0, .16), (.42, .26), (.46, .28), (.4, .24)], CONC, 10)
    for k in range(11):
        a = k * 2.4; L = .55 + .3 * ((k * 7) % 5) / 5; t = bmesh.new(); d = Vector((math.cos(a), 0, math.sin(a))); s_ = Vector((-d.z, 0, d.x)) * .06; c = [Vector((0, .42, 0)) + d * (L * .6 * u ** 1.3) + Vector((0, L * (1.25 * u - .45 * u * u), 0)) for u in (0, .35, .7, 1)]
        V = [(t.verts.new(q - s_ * w), t.verts.new(q + s_ * w)) for q, w in zip(c, (.4, 1, .8, .1))]; [t.faces.new([V[i][0], V[i][1], V[i + 1][1], V[i + 1][0]]) for i in range(3)]; r = bmesh.ops.duplicate(t, geom=t.faces[:]); bmesh.ops.reverse_faces(t, faces=[f for f in r['geom'] if isinstance(f, bmesh.types.BMFace)])
        mp = {v: p.bm.verts.new(v.co) for v in t.verts}; p._take([p.bm.faces.new([mp[v] for v in f.verts]) for f in t.faces], LEAF); t.free()
@piece('acu')
def _(p):  # an air-conditioner's outdoor unit on brackets
    p.box(-.42, .42, .06, .66, -.42, -.1, WHITE, .02); p.cyl(-.1, -.43, .1, .1, .1, .1, STEEL, 3)
    t = bmesh.new(); vs = [t.verts.new((-.1 + math.cos(k * pi / 6) * .24, .36 + math.sin(k * pi / 6) * .24, -.425)) for k in range(12)]; t.faces.new(vs); mp = {v: p.bm.verts.new(v.co) for v in vs}; f = p.bm.faces.new([mp[v] for v in vs]); f.normal_update(); f.normal_flip() if f.normal.z > 0 else None; p._take([f], STEEL); t.free()
    for k in range(3): p.box(-.32, .12, .22 + k * .13, .235 + k * .13, -.45, -.43, WHITE)
    [p.box(x - .02, x + .02, .0, .06, -.4, .0, STEEL) for x in (-.3, .3)]; p.box(.3, .33, -.7, .3, -.08, -.02, WHITE)
@piece('pipe')
def _(p): p.cyl(0, -.09, 0, 3.4, .055, .055, WHITE, 8, False); [p.box(-.08, .08, y, y + .05, -.15, .0, STEEL) for y in (.5, 2.6)]

# ---------------- soft shadows, smooth normals, export
rs = np.random.RandomState(3); D = rs.normal(0, 1, (48, 3)); D /= np.linalg.norm(D, axis=1, keepdims=True)
blob, meta, geo = b'', {}, {}
for name, p in K.items():
    bm = p.bm if name != 'jc_sideB' else None
    if bm is None: meta[name] = meta['jc_sideA']; geo[name] = geo['jc_sideA']; continue
    bmesh.ops.triangulate(bm, faces=bm.faces[:]); bm.normal_update(); bm.verts.index_update(); bm.verts.ensure_lookup_table()
    tree = BVHTree.FromBMesh(bm); pos, nrm, col, idx, keys = [], [], [], [], {}
    at = {}
    for f in bm.faces:
        for v in f.verts: at.setdefault(tuple(round(c, 4) for c in v.co), []).append(f)
    for f in bm.faces:
        slot = f[p.sl]; A = f.normal
        if f.calc_area() < 1e-7: continue
        for v in f.verts:
            n = Vector(); [n.__iadd__(g.normal * g.calc_area()) for g in at[tuple(round(c, 4) for c in v.co)] if g.normal.dot(A) > .72 and g[p.sl] == slot]; n = n.normalized() if n.length > 1e-9 else A
            k = (*[round(c, 4) for c in v.co], *[round(c, 2) for c in n], slot)
            if k not in keys:
                keys[k] = len(pos); o = v.co.lerp(f.calc_center_median(), .04) + A * .012; hit = tot = 0
                for d in D:
                    d = Vector(d); d = d if d.dot(A) > 0 else -d; c = d.dot(A); tot += c; r = tree.ray_cast(o, d, .7)
                    if r[0] is not None: hit += c * (1 - r[3] / .7) ** .6
                ao = max(.35, 1 - .85 * hit / tot); pos.append(v.co[:]); nrm.append(n[:]); col.append((slot, ao))
            idx.append(keys[k])
    P = np.array(pos, '<f4'); buf = [(P * 1000).round().astype('<i2'), (np.array(nrm) * 127).round().astype('i1'), np.array([[s, int(a * 255)] for s, a in col], 'u1'), np.array(idx, '<u2')]; e = {'n': len(P)}
    for k, a in zip(('p', 'q', 'c', 'i'), buf): blob += b'\0' * (-len(blob) % 4); e[k] = [len(blob), int(a.size)]; blob += a.tobytes()
    meta[name] = e; geo[name] = (P, np.array(col), np.array(idx).reshape(-1, 3), np.array(nrm))
open(os.path.join(OUT, 'kit.bin'), 'wb').write(blob); json.dump(meta, open(os.path.join(OUT, 'kit.json'), 'w'), separators=(',', ':'))
print('bytes', len(blob), {k: m['i'][1] // 3 for k, m in meta.items()})

if len(args) > 1:  # contact sheet in five palettes
    PAL = {'ac': ('#f3efe6', '#b08d3c', '#8f8b83'), 'ls': ('#f4f4ee', '#1f7a43', '#2f6f4a'), 'xs': ('#f2ece0', '#a8322a', '#a33a2c'), 'ic': ('#f5f3ec', '#2f5fa8', '#3a5f94'), 'jc': ('#d9d7d0', '#3a4a5c', '#5a6068')}
    FIX = {3: '#3b3f45', 4: '#a09c94', 5: '#6f8c9c', 6: '#f4f2ec', 7: '#8a5c34', 8: '#d9ac45', 9: '#d8cfbc', 10: '#4a7d3c', 11: '#e8b820'}
    hx = lambda h: np.array([(int(h[i:i + 2], 16) / 255) ** 2.2 for i in (1, 3, 5)])
    sc = bpy.context.scene; [bpy.data.objects.remove(o) for o in list(bpy.data.objects)]; mt = bpy.data.materials.new('k'); mt.use_nodes = True; nt = mt.node_tree; at = nt.nodes.new('ShaderNodeVertexColor'); at.layer_name = 'c'; nt.links.new(at.outputs[0], nt.nodes['Principled BSDF'].inputs[0]); nt.nodes['Principled BSDF'].inputs['Roughness'].default_value = .85
    def put(name, x, y, st, z=0):
        P, C, I, Nn = geo[name]; me = bpy.data.meshes.new(name); me.from_pydata([(q[0] + x, q[2] + z, q[1] + y) for q in P], [], I[:, ::-1].tolist()); L = me.color_attributes.new('c', 'FLOAT_COLOR', 'POINT'); pal = dict(enumerate(PAL[st])); pal.update(FIX); L.data.foreach_set('color', np.array([[*(hx(pal[int(s)]) * a), 1] for s, a in C]).ravel()); me.materials.append(mt); me.polygons.foreach_set('use_smooth', [False] * len(I)); o = bpy.data.objects.new(name, me); sc.collection.objects.link(o)
    def block(x0, x1, y0, y1, z0, z1, c): bpy.ops.mesh.primitive_cube_add(size=1, location=((x0 + x1) / 2, (z0 + z1) / 2, (y0 + y1) / 2)); o = bpy.context.object; o.scale = (x1 - x0, z1 - z0, y1 - y0); m_ = bpy.data.materials.new('b'); m_.use_nodes = True; m_.node_tree.nodes['Principled BSDF'].inputs[0].default_value = (*hx(c), 1); o.data.materials.append(m_)
    for i, st in enumerate(PAL):
        y = -i * 9.6
        for a in range(2):
            for f in range(2): put(f'{st}_bay', a * 4, y + f * 3.4, st); (f and put(f'{st}_rail', a * 4, y + f * 3.4, st)); block(a * 4 - 2, a * 4 + 2, y + f * 3.4 + 3.18, y + f * 3.4 + 3.4, 0, 2.5, PAL[st][0])
            put(f'{st}_cornice', a * 4, y + 6.2, st)
        block(-2, 6, y, y + 6.8, 2.5, 2.6, '#b9b2a4')
        for f in range(2):
            for e in (0, 1): bx = 8.6 + e * 3.6; put(f'{st}_win', bx, y + f * 3.4, st)
            block(6.9, 14, y + f * 3.4, y + f * 3.4 + .9, 0, .2, PAL[st][0]); block(6.9, 14, y + f * 3.4 + 2.4, y + f * 3.4 + 3.4, 0, .2, PAL[st][0]); block(6.9, 14, y + f * 3.4 + .9, y + f * 3.4 + 2.4, .1, .2, '#4a6472')
        for k, g in enumerate(('main', 'sideA', 'sideB')): put(f'{st}_{g}', 19.5 + k * 9 + (k > 0) * .5, y, st)
        block(-3, 43, y - .1, y - .02, -4, 5, '#77756f')
    for k, g in enumerate(('deck', 'portal', 'desk', 'pot', 'acu', 'pipe')): put(g, (0, 8, 14, 18, 21, 24)[k], -5 * 9.6, 'xs')
    w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True; w.node_tree.nodes['Background'].inputs[0].default_value = (.6, .72, .9, 1); w.node_tree.nodes['Background'].inputs[1].default_value = .7
    l = bpy.data.lights.new('s', 'SUN'); l.energy = 3.4; l.angle = .02; o = bpy.data.objects.new('s', l); o.rotation_euler = (.85, .35, .5); sc.collection.objects.link(o)
    c = bpy.data.cameras.new('c'); c.type = 'ORTHO'; c.ortho_scale = 60; o = bpy.data.objects.new('c', c); o.location = (20 - 14, -60, -20 + 14); o.rotation_euler = (Vector((14, 60, -14))).to_track_quat('-Z', 'Y').to_euler(); sc.collection.objects.link(o); sc.camera = o
    sc.render.engine = 'CYCLES'; sc.cycles.samples = 12; sc.cycles.use_denoising = False; sc.view_settings.view_transform = 'Standard'; sc.render.resolution_x = 1500; sc.render.resolution_y = 1500; sc.render.filepath = args[1]; bpy.ops.render.render(write_still=True)
