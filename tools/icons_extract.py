"""Places that get an icon on the minimap / full map: malls, schools, clothing and
shoe stores, the airport. Usage: python3 tools/icons_extract.py <ph.pbf> -> public/world/icons.json
as [[x, z, type], ...] with type 0 mall, 1 school, 2 clothes, 3 shoes, 4 airport."""
import json, math, sys
import osmium
M = json.load(open('public/world/metro.json'))
BX0, BZ0, BX1, BZ1 = M['bounds']; LAT0, LON0 = M['origin']
KX = 111320 * math.cos(math.radians(LAT0)); KZ = 110574
out = []
def typ(t):
    if t.get('shop') == 'mall' or t.get('shop') == 'department_store' and t.get('building'): return 0
    if t.get('amenity') in ('school', 'college', 'university') and t.get('name'): return 1
    if t.get('shop') == 'clothes': return 2
    if t.get('shop') == 'shoes': return 3
    if t.get('aeroway') == 'aerodrome' and t.get('iata'): return 4
    return None
class H(osmium.SimpleHandler):
    def add(self, t, lat, lon):
        k = typ(t)
        if k is None: return
        x = (lon - LON0) * KX; z = -(lat - LAT0) * KZ
        if BX0 < x < BX1 and BZ0 < z < BZ1: out.append([round(x), round(z), k])
    def node(self, n): self.add(n.tags, n.location.lat, n.location.lon)
    def area(self, a):
        if typ(a.tags) is None: return
        try:
            ring = next(a.outer_rings()); pts = [(p.lat, p.lon) for p in ring]
            self.add(a.tags, sum(p[0] for p in pts) / len(pts), sum(p[1] for p in pts) / len(pts))
        except Exception: pass
H().apply_file(sys.argv[1], locations=True, idx='flex_mem')
# the same place mapped as a node and an area (or a campus of several buildings): keep one per 120 m (400 m for malls, schools)
keep = []
for s in sorted(out, key=lambda s: s[2]):
    r = {0: 400, 1: 250, 4: 3000}.get(s[2], 60)
    if all(k[2] != s[2] or math.hypot(s[0] - k[0], s[1] - k[1]) > r for k in keep): keep.append(s)
# NAIA, if the aerodrome didn't come through the tag filter
if not any(k[2] == 4 for k in keep): keep.append([round((121.0197 - LON0) * KX), round(-(14.5086 - LAT0) * KZ), 4])
from collections import Counter
print(len(out), '->', len(keep), Counter(k[2] for k in keep))
json.dump(keep, open('public/world/icons.json', 'w'), separators=(',', ':'))
