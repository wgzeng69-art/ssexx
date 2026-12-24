"""The real school campuses, from OpenStreetMap: outline, buildings, pitches,
pools and gates. Usage: python3 tools/campus_build.py <dir with the Overpass json>
-> src/world/campusData.js and public/world/schools.json, icons.json (school pins).
A footprint is cut into rectangles (world x, z centre, direction, length, width)
so that the game can put corridors, rooms and stairs in it."""
import json, math, sys
import numpy as np
from shapely.geometry import Polygon, Point, box
from shapely import affinity, contains_xy
D = sys.argv[1]
M = json.load(open('public/world/metro.json')); LAT0, LON0 = M['origin']
KX = 111320 * math.cos(math.radians(LAT0)); KZ = 110574
xz = lambda p: ((p['lon'] - LON0) * KX, -(p['lat'] - LAT0) * KZ)
# file, outline id, name, [wall, trim, roof] (estimated from the school colours), usual floors
C = [
 ('AC', 22751059, 'Assumption College', ['#f3efe6', '#b08d3c', '#8f8b83'], 3),
 ('LSGH', 27788537, 'La Salle Green Hills', ['#f1f3ec', '#12633a', '#2f7d4a'], 4),
 ('XS', 29509901, 'Xavier School', ['#f2ede0', '#1f3f7d', '#9a3a2c'], 3),
 ('ICA', 29509982, 'Immaculate Conception Academy', ['#f4f3ee', '#2f6fae', '#5b86ad'], 4),
 ('JCA', 197319614, 'Jubilee Christian Academy', ['#efe9dc', '#274b8f', '#8f8b83'], 4),
 ('JCA2', 802356189, 'Jubilee Christian Academy - E. Rodriguez', ['#efe9dc', '#274b8f', '#8f8b83'], 6),
]
HALL = {264429613, 559977940}                 # gyms (mapped as such)
GATE = {'XS': (-596, -3666), 'JCA': (-1053, -5094), 'LSGH': (991, -2853), 'ICA': (-437, -3654)}  # main entrances; ICA's is on Grant Street

def best_rect(P, a):
    """largest rectangle at angle a inside P: 0.5 m raster, histogram method"""
    Q = affinity.rotate(P, -a, origin=(0, 0), use_radians=True)
    x0, y0, x1, y1 = Q.bounds; g = 0.5
    nx, ny = int((x1 - x0) / g), int((y1 - y0) / g)
    if nx < 4 or ny < 4: return None
    X, Y = np.meshgrid(x0 + (np.arange(nx) + .5) * g, y0 + (np.arange(ny) + .5) * g)
    G = contains_xy(Q.buffer(0.3), X, Y); h = np.zeros(nx + 1, int); B = (0,)
    for j in range(ny):
        h[:nx] = np.where(G[j], h[:nx] + 1, 0); st = []
        for i in range(nx + 1):
            s = i
            while st and st[-1][1] >= h[i]:
                s, hh = st.pop(); ar = hh * (i - s)
                if ar > B[0]: B = (ar, s, i, j + 1 - hh, j + 1)
            st.append((s, h[i]))
    if not B[0]: return None
    _, i0, i1, j0, j1 = B
    R = box(x0 + i0 * g, y0 + j0 * g, x0 + i1 * g, y0 + j1 * g)
    return R.area, affinity.rotate(R, a, origin=(0, 0), use_radians=True), a, (i1 - i0) * g, (j1 - j0) * g

def rects(P):
    out = []; left = P
    while len(out) < 7 and left.area > max(20, 0.05 * P.area):
        cs = [g for g in getattr(left, 'geoms', [left]) if g.geom_type == 'Polygon' and g.area > 12]
        if not cs: break
        q = max(cs, key=lambda g: g.area); e = list(P.exterior.coords); an = {}
        for a, b in zip(e, e[1:]):
            t = round(math.atan2(b[1] - a[1], b[0] - a[0]) % (math.pi / 2), 2); an[t] = an.get(t, 0) + math.dist(a, b)
        r = [best_rect(q, a) for a in sorted(an, key=an.get, reverse=True)[:4]]
        r = [x for x in r if x]
        if not r: break
        ar, R, a, L, W = max(r, key=lambda x: x[0])
        if min(L, W) < 2.5: left = left.difference(q); continue
        if W > L: L, W, a = W, L, a + math.pi / 2
        c = R.centroid; out.append([round(c.x, 1), round(c.y, 1), round(a, 3), L, W]); left = left.difference(R.buffer(0.2))
    return out

data = []; schools = []; pins = []
for key, oid, name, pal, F in C:
    els = json.load(open(f'{D}/{key}.json'))['elements']; by = {e['id']: e for e in els}
    S = Polygon([xz(p) for p in by[oid]['geometry']]).buffer(0)
    if S.geom_type != 'Polygon': S = max(S.geoms, key=lambda g: g.area)
    S = S.simplify(0.8); ring = [(round(x), round(z)) for x, z in S.exterior.coords[:-1]]
    c = dict(name=name, pal=pal, b=[], fields=[], pools=[], gates=[], main=GATE.get(key))
    tot = cov = 0
    for e in els:
        t = e['tags']
        if e['type'] == 'node':
            x, z = xz(e)
            if t.get('barrier') == 'gate' and S.exterior.distance(Point(x, z)) < 9 and S.buffer(9).contains(Point(x, z)): c['gates'].append([round(x, 1), round(z, 1), t.get('name', '').replace('Xavier School ', '')])
            continue
        g = e.get('geometry')
        if not g or len(g) < 4 or not ('building' in t or 'leisure' in t): continue
        P = Polygon([xz(p) for p in g]).buffer(0)
        if P.geom_type != 'Polygon' or not S.buffer(3).contains(P.centroid): continue
        if 'building' not in t:
            r = list(P.minimum_rotated_rectangle.exterior.coords); a, b = math.dist(r[0], r[1]), math.dist(r[1], r[2])
            d = (r[1][0] - r[0][0], r[1][1] - r[0][1]) if a > b else (r[2][0] - r[1][0], r[2][1] - r[1][1])
            q = [round(P.centroid.x, 1), round(P.centroid.y, 1), round(math.atan2(d[1], d[0]), 3), round(max(a, b), 1), round(min(a, b), 1)]
            if t['leisure'] == 'swimming_pool': c['pools'].append(q + [1 if t.get('covered') else 0])
            elif t['leisure'] == 'pitch': c['fields'].append(q + [t.get('sport', '')])
            continue
        k = 'hall' if e['id'] in HALL else 'church' if t.get('amenity') == 'place_of_worship' else 'park' if t['building'] == 'parking' else 'roof' if t['building'] == 'roof' else 'class'
        fl = int(t.get('building:levels', 0)) or (F if P.area > 380 else 2 if P.area > 90 else 1)
        R = rects(P); tot += P.area; cov += sum(r[3] * r[4] for r in R)
        c['b'].append(dict(k=k, F=fl, r=R, **({'n': t['name']} if t.get('name') else {})))
    flat = [name, *ring[0]]
    for a, b in zip(ring, ring[1:]): flat += [b[0] - a[0], b[1] - a[1]]
    schools.append(flat); data.append(c)
    pins.append([round(S.centroid.x), round(S.centroid.y), 1])
    print(name, 'buildings', len(c['b']), 'covered %.0f%%' % (100 * cov / tot), 'fields', len(c['fields']), 'pools', len(c['pools']), 'gates', len(c['gates']))
json.dump(schools, open('public/world/schools.json', 'w'), separators=(',', ':'), ensure_ascii=False)
ic = [i for i in json.load(open('public/world/icons.json')) if i[2] != 1] + pins
json.dump(ic, open('public/world/icons.json', 'w'), separators=(',', ':'))
open('src/world/campusData.js', 'w').write('// Generated by tools/campus_build.py from OpenStreetMap (c) OpenStreetMap contributors, ODbL.\n// r: rectangles [x, z, direction, length, width]; F: floors\nexport const CAMPUSES = ' + json.dumps(data, separators=(',', ':'), ensure_ascii=False).replace('{"name"', '\n{"name"') + ';\n')
