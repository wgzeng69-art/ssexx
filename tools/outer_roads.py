"""Map-only roads for the land between the playable road network (metro.json bounds)
and the coastline (coast.json): so the minimap and full map show streets all the way
to the edge of the island instead of stopping at a rectangle. Nothing here is drivable.
Usage: python3 tools/outer_roads.py <ph.pbf>   ->  public/world/outer.json
Output: {"c": [class per line], "p": [[x0, z0, dx1, dz1, ...] per line]} in whole metres,
classes as in the game (0 expressway ... 5 lane, 6 ramp)."""
import json, math, sys
import osmium
from shapely.geometry import Polygon, Point
from shapely.prepared import prep

M = json.load(open('public/world/metro.json'))
BX0, BZ0, BX1, BZ1 = M['bounds']; LAT0, LON0 = M['origin']
KX = 111320 * math.cos(math.radians(LAT0)); KZ = 110574
rings = json.load(open('public/world/coast.json'))['rings']
land = [prep(Polygon(list(zip(r[0::2], r[1::2]))).buffer(0)) for r in rings]
xs = [v for r in rings for v in r[0::2]]; zs = [v for r in rings for v in r[1::2]]
EX0, EZ0, EX1, EZ1 = min(xs), min(zs), max(xs), max(zs)
CLS = {'motorway': 0, 'trunk': 0, 'primary': 1, 'secondary': 2, 'tertiary': 3, 'unclassified': 4, 'residential': 4, 'living_street': 5,
       'motorway_link': 6, 'trunk_link': 6, 'primary_link': 6, 'secondary_link': 6, 'tertiary_link': 6}
IN = 150  # overlap into the playable area so the two networks meet without a gap

def keep(x, z):
    if BX0 + IN < x < BX1 - IN and BZ0 + IN < z < BZ1 - IN: return False
    if not (EX0 < x < EX1 and EZ0 < z < EZ1): return False
    p = Point(x, z)
    return any(l.contains(p) for l in land)

def simplify(pts, tol):
    if len(pts) < 3: return pts
    a, b = pts[0], pts[-1]; dx, dz = b[0] - a[0], b[1] - a[1]; L = math.hypot(dx, dz) or 1e-9
    i, dm = 0, -1
    for k in range(1, len(pts) - 1):
        d = abs((pts[k][0] - a[0]) * dz - (pts[k][1] - a[1]) * dx) / L
        if d > dm: i, dm = k, d
    if dm < tol: return [a, b]
    return simplify(pts[:i + 1], tol)[:-1] + simplify(pts[i:], tol)

out_c, out_p = [], []
class H(osmium.SimpleHandler):
    def way(self, w):
        c = CLS.get(w.tags.get('highway'))
        if c is None: return
        run = []
        def flush():
            if len(run) >= 2:
                q = simplify(run, 3.0 if c <= 3 else 5.0)
                flat = [round(q[0][0]), round(q[0][1])]
                for k in range(1, len(q)): flat += [round(q[k][0]) - round(q[k - 1][0]), round(q[k][1]) - round(q[k - 1][1])]
                out_c.append(c); out_p.append(flat)
        try:
            for n in w.nodes:
                x = (n.lon - LON0) * KX; z = -(n.lat - LAT0) * KZ
                if keep(x, z): run.append((x, z))
                else: flush(); run.clear()
        except osmium.InvalidLocationError:
            return
        flush()
H().apply_file(sys.argv[1], locations=True, idx='flex_mem')
json.dump({'c': out_c, 'p': out_p}, open('public/world/outer.json', 'w'), separators=(',', ':'))
print(len(out_c), 'lines', sum(len(p) // 2 for p in out_p), 'points')
