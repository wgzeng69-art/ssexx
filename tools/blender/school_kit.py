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

# ================= shared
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

# ================= the ways in: an entrance front with doors, a porch behind it
def leaf(p, x, sgn):  # a glazed door standing open, swung inward
    a, b = sorted((x, x + sgn * .05)); z0, z1 = .16, 1.16
    for y0, y1 in ((.04, .2), (1.0, 1.08), (2.42, 2.54)): p.box(a, b, y0, y1, z0, z1, WOOD)
    for z in (z0, z1 - .09): p.box(a, b, .04, 2.54, z, z + .09, WOOD)
    p.box(a + .018, b - .018, .2, 2.42, z0, z1, GLASS); p.box(a - .04, b + .04, 1.0, 1.04, z1 - .28, z1 - .2, GOLD)
def pane(p, x0, x1, y0, y1, st):  # a window in the closed part of the front, in the school's manner
    frame = {'ac': STONE, 'ls': TRIM, 'xs': WHITE, 'ic': WHITE, 'jc': STEEL}[st]
    p.box(x0, x1, y0, y1, -.14, .14, GLASS)
    p.box(x0 - .08, x1 + .08, y0 - .1, y0, -.2, .2, frame); p.box((x0 + x1) / 2 - .03, (x0 + x1) / 2 + .03, y0, y1, -.16, .16, frame)
    for x in (x0 - .08, x1): p.box(x, x + .08, y0, y1, -.17, .17, frame)
    p.box(x0, x1, y0 + (y1 - y0) * .68, y0 + (y1 - y0) * .68 + .05, -.16, .16, frame)
    if st in ('ac', 'ic'):
        kind = 'point' if st == 'ac' else 'round'
        p.rib(x0, x1, y1, .34, .08, -.18, .18, frame if st == 'ac' else TRIM, kind, 10)
        p.poly(curve(x0, x1, y1, .34, kind, 10), -.13, .13, GLASS)
    else: p.box(x0 - .12, x1 + .12, y1, y1 + .1, -.3 if st in ('ls', 'jc') else -.2, .2, frame)
def front(p, st, x0, x1, d0, d1, wins):
    wall = CONC if st == 'jc' else WALL
    # the closed part of the front, windows let into it
    edges = [x0] + [v for a, b in wins for v in (a - .08, b + .08)] + [x1]
    def solid(a, b):
        if b - a > .02:
            for u, v in ((a, min(b, d0)), (max(a, d1), b)):
                if v - u > .02: p.box(u, v, -.3, 3.0, -.11, .11, wall); p.box(u, v, 0, .45, -.15, .13, TRIM if st != 'jc' else STEEL)
    for a, b in zip(edges[::2], edges[1::2]): solid(a, b)
    for a, b in wins:
        p.box(a - .08, b + .08, -.3, .9, -.11, .11, wall); p.box(a - .08, b + .08, 2.75, 3.0, -.11, .11, wall); p.box(a - .08, b + .08, 0, .45, -.15, .13, TRIM if st != 'jc' else STEEL)
        pane(p, a, b, 1.0, 2.3, st)
    # the doorway
    for x in (d0 - .14, d1): p.box(x, x + .14, -.02, 2.62, -.2, .2, TRIM if st in ('xs', 'jc') else STONE if st == 'ac' else WHITE, .02)
    p.box(d0 - .14, d1 + .14, 2.56, 2.72, -.22, .22, TRIM if st != 'ac' else STONE)
    p.box(d0, d1, 2.72, 3.0, -.1, .1, GLASS); p.box((d0 + d1) / 2 - .03, (d0 + d1) / 2 + .03, 2.72, 3.0, -.13, .13, WHITE)
    if st == 'ac': p.arch(d0, d1, 2.66, .5, 3.34, -.19, -.11, WALL, 'point', 10); p.rib(d0, d1, 2.66, .5, .09, -.24, -.14, STONE, 'point', 10)
    if st == 'ic': p.arch(d0, d1, 2.66, .46, 3.34, -.19, -.11, WALL, 'round', 12); p.rib(d0, d1, 2.66, .46, .09, -.24, -.14, TRIM, 'round', 12)
    leaf(p, d0, 1); leaf(p, d1, -1)
    p.box(d0 - .3, d1 + .3, 0, .035, -.75, .5, STONE)  # step
def porch(p, st, x0, x1, depth):  # side walls and a roof behind the front
    wall = CONC if st == 'jc' else WALL
    for x in (x0, x1):
        a, b = x - .1, x + .1
        p.box(a, b, -.3, 1.0, .1, depth, wall); p.box(a + .06, b - .06, 1.0, 2.4, .1, depth, GLASS); p.box(a, b, 2.4, 3.2, .1, depth, wall)
        for z in (depth * .5, depth - .08): p.box(a - .02, b + .02, 1.0, 2.4, z - .07, z + .07, TRIM)
    p.box(x0 - .15, x1 + .15, 3.24, 3.4, .0, depth + .15, wall)
    p.box(x0 - .1, x1 + .1, 3.2, 3.24, .1, depth, WHITE)
    for x in ((x0 + x1) / 2 - 1.4, (x0 + x1) / 2 + 1.4): p.box(x - .5, x + .5, 3.17, 3.2, 1.0, 1.25, YEL)
def crown(p, st, x0, x1, big, alt):  # what rises above the sign: each school its own roofline
    m = (x0 + x1) / 2
    if st == 'ac':
        for x in (x0, x1): pinn(p, x, 3.4, .2, 1.2)
        if big: p.poly([(m - 2.4, 5.1), (m + 2.4, 5.1), (m + 2.4, 5.25), (m, 6.7), (m - 2.4, 5.25)], -.12, .12, WALL); p.box(m - .06, m + .06, 6.6, 7.4, -.05, .05, GOLD); p.box(m - .25, m + .25, 7.0, 7.1, -.05, .05, GOLD)
        elif alt: p.side([(-.5, 4.45), (.9, 4.45), (.2, 5.15)], x0 + .4, x1 - .4, ROOF)
        else:
            for k in range(7): x = x0 + .6 + (x1 - x0 - 1.2) * k / 6; p.box(x - .2, x + .2, 4.4, 4.75, -.12, .12, STONE)
    elif st == 'ls':
        p.box(x0 - .2, x1 + .4, 4.46, 4.62, -1.1 if not alt else -.5, .6, WALL, .02); p.box(x0 - .2, x1 + .4, 4.46, 4.56, -1.16 if not alt else -.56, -1.08 if not alt else -.48, TRIM)
        p.box(x0 - .28, x0 - .06, 3.0, 5.9 if big else 5.1, -.3, .3, TRIM, .03)
        if alt: p.box(x1 + .06, x1 + .28, 3.0, 5.1, -.3, .3, TRIM, .03)
    elif st == 'xs':
        ye = 4.95 if big else 4.55
        tiles(p, x0 - (.9 if big else .5), x1 + (.9 if big else .5), -.7 if big else -1.3 if not alt else -.9, 1.3 if not alt else .9, ye, 5.95 if big else 5.1)
        for x in (x0, x1): p.box(x - .12, x + .12, 3.4, ye + .05, -.12, .12, WOOD)
    elif st == 'ic':
        p.box(x0 - .2, x1 + .2, 4.42, 4.56, -.3, .3, WHITE, .02)
        for x in (x0, x1): p.lathe(x, 0, [(3.4, .14), (4.55, .14), (4.66, .28), (4.9, .3), (5.12, .1), (5.3, .02)], WHITE, 10)
        if big or not alt:
            h = 1.3 if big else .7; C = curve(m - 2.2, m + 2.2, 4.56, h, 'round', 14); p.poly(C, -.12, .12, WALL); p.rib(m - 2.2, m + 2.2, 4.56, h, .12, -.2, .2, TRIM, 'round', 14)
            p.box(m - .05, m + .05, 4.56 + h, 5.3 + h, -.04, .04, GOLD); p.box(m - .25, m + .25, 4.98 + h, 5.08 + h, -.04, .04, GOLD)
    else:
        p.box(x0 - .3, x1 + .3, 4.6, 5.05 if big else 4.9, -1.2 if not alt else -.6, 1.0, CONC, .03)
        for x in (x0, x1): p.box(x - .25, x + .25, 3.0, 4.6, -.3, .3, CONC, .02)
def entry(p, st, kind):
    big, alt = kind == 'main', kind == 'sideB'
    if big:
        x0, x1 = -3.6, 4.6; front(p, st, x0, -1.1, -3.3, -1.4, [])
        # the school's front doors: tall glass, shut
        for x in (-1.1, 4.6): p.box(x - .3, x + .3, -.3, 3.4, -.3, .3, CONC if st == 'jc' else WALL, .03); p.box(x - .37, x + .37, -.3, .5, -.37, .37, TRIM, .02)
        p.box(-.8, 4.3, .04, 3.0, -.05, .05, GLASS); p.box(-.82, 4.32, -.02, .08, -.2, .2, STONE)
        for k in range(5): x = -.8 + k * 1.275; p.box(x - .06, x + .06, .04, 3.0, -.11, .11, WOOD)
        for y in (.04, 2.4, 2.92): p.box(-.8, 4.3, y, y + .1, -.1, .1, WOOD)
        for x in (.36, .57, 2.91, 3.12): p.box(x - .025, x + .025, .85, 1.45, -.18, -.1, GOLD)
        p.box(-.8, 4.3, 0, .035, -.8, -.1, STONE)
    else:
        x0, x1 = -3.0, 3.0
        front(p, st, -2.75, 2.75, .65, 2.75, [(-2.3, -1.3), (-.8, .2)] if not alt else [(-2.2, .1)])
        for x in (x0, x1): p.box(x - .27, x + .27, -.3, 3.4, -.3, .3, CONC if st == 'jc' else WALL, .03); p.box(x - .33, x + .33, -.3, .5, -.36, .36, TRIM, .02)
    p.box(x0 - .35, x1 + .35, 3.0 if big else 2.98, 3.4, -.14, .14, TRIM); p.box(x0 - .4, x1 + .4, 3.34, 3.44, -.19, .19, WHITE if st != 'jc' else CONC)
    if big: p.box(x0, x1, 3.4, 4.12, -.16, .16, TRIM); p.box(x0 - .1, x1 + .1, 4.1, 4.2, -.22, .22, WHITE if st != 'jc' else CONC)
    porch(p, st, x0, x1, 2.4)
    crown(p, st, x0, x1, big, alt)
for _st in ('ac', 'ls', 'xs', 'ic', 'jc'):
    for _k in ('main', 'sideA', 'sideB'):
        K.pop(f'{_st}_{_k}', None); _p = Piece(); entry(_p, _st, _k); K[f'{_st}_{_k}'] = _p

# ---------------- soft shadows, smooth normals, export
rs = np.random.RandomState(3); D = rs.normal(0, 1, (48, 3)); D /= np.linalg.norm(D, axis=1, keepdims=True)
blob, meta, geo = b'', {}, {}
for name, p in K.items():
    bm = p.bm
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
    for k, g in enumerate(('portal', 'desk', 'pot', 'acu', 'pipe')): put(g, (8, 14, 18, 21, 24)[k], -5 * 9.6, 'xs')
    w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True; w.node_tree.nodes['Background'].inputs[0].default_value = (.6, .72, .9, 1); w.node_tree.nodes['Background'].inputs[1].default_value = .7
    l = bpy.data.lights.new('s', 'SUN'); l.energy = 3.4; l.angle = .02; o = bpy.data.objects.new('s', l); o.rotation_euler = (.85, .35, .5); sc.collection.objects.link(o)
    c = bpy.data.cameras.new('c'); c.type = 'ORTHO'; c.ortho_scale = 60; o = bpy.data.objects.new('c', c); o.location = (20 - 14, -60, -20 + 14); o.rotation_euler = (Vector((14, 60, -14))).to_track_quat('-Z', 'Y').to_euler(); sc.collection.objects.link(o); sc.camera = o
    sc.render.engine = 'CYCLES'; sc.cycles.samples = 12; sc.cycles.use_denoising = False; sc.view_settings.view_transform = 'Standard'; sc.render.resolution_x = 1500; sc.render.resolution_y = 1500; sc.render.filepath = args[1]; bpy.ops.render.render(write_still=True)
