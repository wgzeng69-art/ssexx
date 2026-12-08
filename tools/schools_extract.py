"""School campuses for the enterable schools: amenity=school areas inside the
metro, 1,200 to 40,000 m2 (smaller ones are a single building, bigger ones are
universities). Usage: python3 tools/schools_extract.py <ph.pbf>
-> public/world/schools.json as [[name, x0, z0, dx1, dz1, ...], ...] in metres
(outline simplified to 1 m, first point absolute, the rest relative)."""
import json, math, sys
import osmium
from shapely.geometry import Polygon
M = json.load(open('public/world/metro.json'))
BX0, BZ0, BX1, BZ1 = M['bounds']; LAT0, LON0 = M['origin']
KX = 111320 * math.cos(math.radians(LAT0)); KZ = 110574
out = []
class H(osmium.SimpleHandler):
    def area(self, a):
        if a.tags.get('amenity') != 'school': return
        try: ring = next(a.outer_rings())
        except StopIteration: return
        pts = [((p.lon - LON0) * KX, -(p.lat - LAT0) * KZ) for p in ring]
        if len(pts) < 4: return
        P = Polygon(pts)
        if not P.is_valid: P = P.buffer(0)
        if P.geom_type != 'Polygon' or not 1200 <= P.area <= 40000: return
        # room for at least a two-classroom building inside the wall
        r = P.minimum_rotated_rectangle.exterior.coords
        ra, rb = math.dist(r[0], r[1]), math.dist(r[1], r[2])
        if min(ra, rb) < 20 or max(ra, rb) < 28: return
        c = P.centroid
        if not (BX0 < c.x < BX1 and BZ0 < c.y < BZ1): return
        P = P.simplify(1.0)
        q = [(round(x), round(z)) for x, z in P.exterior.coords[:-1]]
        flat = [q[0][0], q[0][1]]
        for i in range(1, len(q)): flat += [q[i][0] - q[i - 1][0], q[i][1] - q[i - 1][1]]
        out.append([a.tags.get('name', ''), *flat])
H().apply_file(sys.argv[1], locations=True, idx='flex_mem')
# one per campus (the same school mapped twice)
keep = []
for s in out:
    if all(math.hypot(s[1] - k[1], s[2] - k[2]) > 40 for k in keep): keep.append(s)
print(len(out), '->', len(keep), 'named', sum(1 for k in keep if k[0]))
json.dump(keep, open('public/world/schools.json', 'w'), separators=(',', ':'), ensure_ascii=False)
# the school pins on the maps: one per campus that gets a school
ic = [i for i in json.load(open('public/world/icons.json')) if i[2] != 1]
for k in keep:
    xs, zs, x, z = [], [], k[1], k[2]
    xs.append(x); zs.append(z)
    for i in range(3, len(k), 2): x += k[i]; z += k[i + 1]; xs.append(x); zs.append(z)
    ic.append([round(sum(xs) / len(xs)), round(sum(zs) / len(zs)), 1])
json.dump(ic, open('public/world/icons.json', 'w'), separators=(',', ':'))
