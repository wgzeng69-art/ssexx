"""NAIA (Manila airport) from OpenStreetMap -> public/world/airport.json

Usage: python3 tools/airport_extract.py <ph.pbf>

Output, in game metres (+x east, +z south, origin lat 14.57 lon 121.046), whole or tenth metres:
  fence:     outline of the aerodrome   [[x, z], ...]
  runways:   [{ref, w, p: [[x, z], ...]}]
  taxiways:  [{w, p}]
  aprons:    [[[x, z], ...], ...]
  terminals: [{name, p: outline}]           (aeroway=terminal)
  hangars:   [outline, ...]
  gates:     [[x, z, ref], ...]             (aeroway=gate / parking_position near a terminal)
  stands:    [[x, z], ...]                  (aeroway=parking_position)
"""
import json, math, re, sys
import osmium

LAT0, LON0 = 14.57, 121.046
KX = 111320 * math.cos(math.radians(LAT0)); KZ = 110574
S, W, N, E = 14.478, 120.975, 14.545, 121.05
P = lambda la, lo: [round((lo - LON0) * KX, 1), round(-(la - LAT0) * KZ, 1)]
inb = lambda la, lo: S <= la <= N and W <= lo <= E


def width(t, d):
    try: return float(str(t.get('width', '')).split()[0])
    except Exception: return d


class H(osmium.SimpleHandler):
    def __init__(s):
        super().__init__()
        s.o = {'fence': None, 'runways': [], 'taxiways': [], 'aprons': [], 'terminals': [], 'hangars': [], 'gates': [], 'stands': []}
        s.fa = 0

    def node(s, n):
        a = n.tags.get('aeroway')
        if a not in ('gate', 'parking_position') or not n.location.valid() or not inb(n.location.lat, n.location.lon): return
        p = P(n.location.lat, n.location.lon)
        if a == 'gate': s.o['gates'].append(p + [n.tags.get('ref', '')])
        else: s.o['stands'].append(p)

    def way(s, w):
        a = w.tags.get('aeroway')
        if a not in ('runway', 'taxiway', 'parking_position'): return
        try: pts = [(n.lat, n.lon) for n in w.nodes]
        except Exception: return
        if not any(inb(*q) for q in pts): return
        p = [P(*q) for q in pts]
        if a == 'runway': s.o['runways'].append({'ref': w.tags.get('ref', ''), 'w': width(w.tags, 60), 'p': p})
        elif a == 'taxiway': s.o['taxiways'].append({'w': width(w.tags, 23), 'p': p})
        else: s.o['stands'].append(p[-1])

    def area(s, ar):
        t = ar.tags; a = t.get('aeroway')
        if a not in ('aerodrome', 'apron', 'terminal', 'hangar') and t.get('building') not in ('terminal', 'hangar'): return
        for ring in ar.outer_rings():
            pts = [(n.lat, n.lon) for n in ring if n.location.valid()]
            if len(pts) < 4 or not any(inb(*q) for q in pts): continue
            p = [P(*q) for q in pts]
            if a == 'aerodrome':
                A = abs(sum(p[i][0] * p[i - 1][1] - p[i - 1][0] * p[i][1] for i in range(len(p)))) / 2
                if A > s.fa: s.fa = A; s.o['fence'] = p; s.o['name'] = t.get('name', '')
            elif a == 'apron': s.o['aprons'].append(p)
            elif a == 'terminal' or t.get('building') == 'terminal': s.o['terminals'].append({'name': t.get('name', ''), 'p': p})
            else: s.o['hangars'].append(p)


h = H()
h.apply_file(sys.argv[1], locations=True, idx='flex_mem')
o = h.o
print('aerodrome', o.get('name'), round(h.fa), 'm2; runways', [(r['ref'], r['w'], len(r['p'])) for r in o['runways']],
      'taxiways', len(o['taxiways']), 'aprons', len(o['aprons']), 'terminals', [(t['name'], len(t['p'])) for t in o['terminals']],
      'hangars', len(o['hangars']), 'gates', len(o['gates']), 'stands', len(o['stands']))
# terminals that touch (Terminal 2's wings and middle) become one building; outlines simplified to 1 m
from shapely.geometry import Polygon
from shapely.ops import unary_union
polys = [(t['name'], Polygon(t['p']).buffer(0)) for t in o['terminals']]
merged = unary_union([p.buffer(1.5, join_style=2) for _, p in polys])
merged = list(merged.geoms) if hasattr(merged, 'geoms') else [merged]
terms = []
for g in merged:
    g = g.buffer(-1.5, join_style=2).simplify(1.0)
    if g.geom_type != 'Polygon':
        g = max(g.geoms, key=lambda q: q.area)
    names = [n for n, p in polys if p.intersects(g)]
    name = min(names, key=len) if names else 'Terminal'
    if len(names) > 1: name = re.sub(r'\s*(North|South) Wing.*', '', name)
    if not name.startswith('NAIA'): name = 'NAIA ' + name
    terms.append({'name': name, 'p': [[round(x, 1), round(z, 1)] for x, z in list(g.exterior.coords)[:-1]]})
o['terminals'] = terms
print('terminals after merging', [(t['name'], len(t['p'])) for t in terms])
json.dump(o, open('public/world/airport.json', 'w'), separators=(',', ':'))
