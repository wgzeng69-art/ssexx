# Builds the game's person in Blender from the CC0 MakeHuman base body:
#   blender -b -P tools/blender/avatar.py -- <mpfb2/src/mpfb/data> <out dir> [preview.png]
# Body, jacket, jeans, sneakers, hair and a guard's cap and gear on one texture
# atlas (creases and soft shadows baked with Cycles), skinned to the game's
# skeleton with every bone unrotated at rest (arms straight down).
# Writes person.bin + person.json (see src/onfoot/person.js) and atlas PNGs.
import sys, os, json, math
import bpy, numpy as np
from mathutils import noise, Vector
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import mh
args = sys.argv[sys.argv.index('--') + 1:]
DATA, OUT = args[0], args[1]
os.makedirs(OUT, exist_ok=True)
FEM = os.environ.get('PERSON') == 'female'  # the female student: long hair, plain blouse
rs = np.random.RandomState(4)
m = 'macrodetails/'
def body_of(g):
    return mh.load(DATA, [(m + f'asian-{g}-young', 1), (m + f'universal-{g}-young-averagemuscle-averageweight', 1),
        (m + f'proportions/{g}-young-averagemuscle-averageweight-idealproportions', .7), (m + f'height/{g}-young-averagemuscle-averageweight-maxheight', .3)])
V, UV0, FACES, J, W = body_of('male')
if FEM:  # the same loose uniform body; the head and face are her own, set on the same neck
    VF, _, _, JF, _ = body_of('female'); k = np.zeros(len(V))
    for i, w in W.get('head', []): k[int(i)] = w
    helpers = [i for n_, f, _ in FACES if n_ != 'body' for i in f]
    k = np.maximum(k, (V[:, 1] > J['head'][1] - .03) * (np.arange(len(V)) >= 0)); k = np.clip(k, 0, 1)[:, None]
    V = V * (1 - k) + (VF - JF['head'] + J['head']) * k
    for name in J:
        if name.endswith('eye') or name == 'mouth': J[name] = JF[name] - JF['head'] + J['head']
SC = (1.65 if FEM else 1.76) / 1.845  # height in metres
V *= SC; J = {k: v * SC for k, v in J.items()}
N = len(V)

def normals(P, faces):
    n = np.zeros_like(P)
    for f in faces:
        a = P[f[2 % len(f)]] - P[f[0]]; b = P[f[-1]] - P[f[1]]
        c = np.cross(a, b); n[f] += c
    return n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9)
ss = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))

# ---- weights on the game's bones (fingers kept apart until the hand is curled)
BONES = ['body', 'chest', 'neck', 'head', 'armL', 'foreL', 'handL', 'armR', 'foreR', 'handR', 'thighL', 'shinL', 'footL', 'toeL', 'thighR', 'shinR', 'footR', 'toeR']
FB = []
for sd in 'lr':
    for f in ['thumb', 'index', 'middle', 'ring', 'pinky']:
        for k in (1, 2, 3): FB.append(f'{f}_0{k}_{sd}')
IX = {b: i for i, b in enumerate(BONES + FB)}
SK = np.zeros((N, len(IX)))
def add(src, dst, k=1):
    for i, w in W.get(src, []): SK[int(i), IX[dst]] += w * k
for s, d, k in [('Root', 'body', 1), ('pelvis', 'body', 1), ('spine_01', 'body', .5), ('spine_01', 'chest', .5), ('spine_02', 'chest', 1), ('spine_03', 'chest', 1), ('neck_01', 'neck', 1), ('head', 'head', 1)]: add(s, d, k)
for a, b in (('l', 'L'), ('r', 'R')):
    for s, d in [('clavicle', 'chest'), ('upperarm', 'arm'), ('lowerarm', 'fore'), ('hand', 'hand'), ('thigh', 'thigh'), ('calf', 'shin'), ('foot', 'foot'), ('ball', 'toe')]: add(f'{s}_{a}', d if d == 'chest' else d + b)
for f in FB: add(f, f)
z = SK.sum(1) < 1e-6
SK[z] = 0
SK /= np.maximum(SK.sum(1, keepdims=True), 1e-9)

groups = {}
for n, f, u in FACES: groups.setdefault(n, []).append((f, u))
body = groups['body']; tights = groups['helper-tights']
NB = normals(V, [f for f, _ in body + tights])
# helper verts without weights (eyes) follow the head
for g in ('helper-l-eye', 'helper-r-eye'):
    for f, _ in groups[g]: SK[f] = 0; SK[f, IX['head']] = 1

armw = SK[:, [IX[b] for b in ('armL', 'foreL', 'handL', 'armR', 'foreR', 'handR')]].sum(1)
hip, knee, ank, elb, wri, sho = (J['l-' + k] for k in ('upper-leg', 'knee', 'ankle', 'elbow', 'hand', 'shoulder'))
HEM, WAIST = hip[1] - .035, hip[1] + .06

# ---- the parts, as {name: [verts, faces, uv-or-None, source weights]}, still in the A pose
parts = {}
def part(name, P, faces, w, uv=None): parts[name] = dict(P=np.array(P, float), F=[list(f) for f in faces], W=np.array(w, float), uv=uv)
def pick(src, keep, off, name, uv=False):
    fs = [(f, u) for f, u in src if keep(V[f].mean(0), f)]
    ids = sorted({i for f, _ in fs for i in f}); mp = {i: k for k, i in enumerate(ids)}
    P = V[ids] + NB[ids] * off(V[ids], ids)[:, None]
    part(name, P, [[mp[i] for i in f] for f, _ in fs], SK[ids], [UV0[u] for _, u in fs] if uv else None)
    parts[name]['ids'] = ids
along = lambda P, a, b: ((P - a) @ (b - a)) / ((b - a) @ (b - a))
mirror = lambda P: P * [-1, 1, 1]
def fore_t(P):  # 0 at the elbow .. 1 at the wrist, on either arm
    Q = np.where(P[:, :1] < 0, mirror(P), P); return along(Q, elb, wri)
def arm_t(P):
    Q = np.where(P[:, :1] < 0, mirror(P), P); return along(Q, sho, elb)

headw = SK[:, [IX['head'], IX['neck']]].sum(1); handw = SK[:, [IX['handL'], IX['handR']] + [IX[b] for b in FB]].sum(1)
mouth_in = lambda c: abs(c[0]) < .03 and J['mouth'][1] - .02 < c[1] < J['mouth'][1] + .02 and c[2] < J['mouth'][2] - .012 and c[2] > .02
pick(body, lambda c, f: (headw[f].mean() > .25 and c[1] > J['neck'][1] - .05 and (abs(c[0]) < .078 or c[1] > J['neck'][1] + .03) and not mouth_in(c)) or (handw[f].mean() > .03 and fore_t(c[None])[0] > .93), lambda P, i: np.zeros(len(P)), 'skin', True)
for a, g in (('L', 'helper-l-eye'), ('R', 'helper-r-eye')): pick(groups[g], lambda c, f: c[2] > J['l-eye'][2] - .003, lambda P, i: np.zeros(len(P)), 'eye' + a)

def jacket(P, ids):
    aw = armw[ids]; ft = fore_t(P); torso = .016 + .012 * ss(HEM + .02, HEM + .09, P[:, 1]) - .010 * ss(1.38, 1.46, P[:, 1])
    sleeve = .008 + .009 * ss(.0, .75, ft) - .012 * ss(.86, .93, ft)
    collar = ss(J['neck'][1] - .055, J['neck'][1] - .01, P[:, 1]) * (np.abs(P[:, 0]) < .12)
    o = torso * (1 - aw) + sleeve * aw
    return o * (1 - collar) + .012 * collar
pick(tights, lambda c, f: (c[1] > HEM or armw[f].mean() > .5) and c[1] < J['neck'][1] + .012, jacket, 'top')
def jeans(P, ids):
    y = P[:, 1]; return .007 + .007 * ss(hip[1], hip[1] - .2, y) + .012 * ss(knee[1] + .05, .16, y) + .004 * ss(.2, .1, y)
pick(tights, lambda c, f: c[1] < WAIST and c[1] > ank[1] + .012 and armw[f].mean() < .3, jeans, 'pants')
def shoe(P, ids): return .008 + .004 * ss(.05, .0, P[:, 1]) + .003 * ss(.08, .2, P[:, 2])
pick(tights, lambda c, f: c[1] < ank[1] + .035 and armw[f].mean() < .3, shoe, 'shoes')

def boundary(F):
    e = {}
    for f in F:
        for a, b in zip(f, f[1:] + f[:1]): e[(a, b)] = 1
    return [(a, b) for a, b in e if (b, a) not in e]
def rim(name, depth):  # fold open edges inwards, so cloth has thickness
    p = parts[name]; E = boundary(p['F']); ids = sorted({i for e in E for i in e}); n = normals(p['P'], p['F'])
    mp = {i: len(p['P']) + k for k, i in enumerate(ids)}
    p['P'] = np.vstack([p['P'], p['P'][ids] - n[ids] * depth]); p['W'] = np.vstack([p['W'], p['W'][ids]])
    p['F'] += [[b, a, mp[a], mp[b]] for a, b in E]
def snap(name, y, lo, hi, width=9):  # a straight hem
    p = parts[name]
    for i in {i for e in boundary(p['F']) for i in e}:
        if lo < p['P'][i, 1] < hi and abs(p['P'][i, 0]) < width: p['P'][i, 1] = y
snap('top', HEM - .012, HEM - .06, HEM + .06, .2); snap('pants', ank[1] + .012, 0, .2)
p = parts['top']  # the collar's edge: level, dipping to the front
for i in {i for e in boundary(p['F']) for i in e}:
    if p['P'][i, 1] > J['neck'][1] - .06 and abs(p['P'][i, 0]) < .13: p['P'][i, 1] = J['neck'][1] + .012 - .14 * p['P'][i, 2]
q = parts['skin']['P']; k = ss(J['neck'][1] + .012, J['neck'][1] - .01, q[:, 1]) * (np.abs(q[:, 0]) < .13); q[:, 0] *= 1 - .1 * k; q[:, 2] -= (q[:, 2] - J['neck'][2]) * .1 * k  # the neck clears the collar
rim('top', .014); rim('pants', .012)

# ---- hair: a shell over the scalp with swept, tapering locks on top
eye = J['l-eye']; top = V[[i for f, _ in body for i in f], 1].max()
def hairline(P):
    x, y, z = np.abs(P[..., 0]), P[..., 1], P[..., 2]
    front, side, back = top - .047, eye[1] + .022, eye[1] - .062
    h = np.where(z > .035, side + (front - side) * ss(.05, .115, z), side + (back - side) * ss(.03, -.03, z))
    return y - h - .008 * ss(.045, .07, x) * ss(.03, .09, z)
def shell(P, ids):
    a = hairline(P); up = ss(eye[1] + .03, top - .01, P[:, 1])
    nz = np.array([noise.noise(Vector((p[0] * 60, p[1] * 60, p[2] * 25))) for p in P])
    return .002 + ss(0, .03, a) * (.004 + .013 * up) + .003 * nz * up
pick(body, lambda c, f: headw[f].mean() > .6 and hairline(c[None])[0] > 0 and not (abs(c[0]) > .078 * SC * 1.0 and c[1] < eye[1] + .03 and c[2] > -.02), shell, 'hair')
hp = parts['hair']; hn = normals(hp['P'], hp['F']); lp, lf = [], []
edge = {i for e in boundary(hp['F']) for i in e}
cand = [i for i, p in enumerate(hp['P']) if p[1] > top - .052] + [i for i in edge if hp['P'][i][2] > .07] * 5
for k in range(560):
    i = cand[rs.randint(len(cand))]; p = hp['P'][i] - hn[i] * .006 + rs.normal(0, .003, 3); n = hn[i]
    d = np.array([.55, .0, .8 if p[2] > -.03 else -.35]) if not FEM else np.array([.7 if p[0] > 0 else -.7, -.7, -.2]); d += rs.normal(0, .13, 3)
    d -= n * (d @ n) * .82; d /= np.linalg.norm(d); L = rs.uniform(.03, .052); w = rs.uniform(.0032, .0056)
    s = np.cross(n, d); s /= np.linalg.norm(s); b = len(lp)
    for q in range(4):
        t = q / 3; c = p + d * L * t + n * ((.009 if not FEM else .002) * math.sin(t * 2.3) - (.009 if not FEM else .001) * t * t) ; ww = w * (1 - .85 * t ** 1.6)
        lp += [c - s * ww, c + n * ww * .6, c + s * ww]
    for q in range(3):
        for a in range(2): x, y = b + q * 3 + a, b + q * 3 + a + 1; lf.append([x, y, y + 3, x + 3])
    lf.append([b + 9, b + 10, b + 11])
wh = np.zeros((len(lp), len(IX))); wh[:, IX['head']] = 1
part('locks', lp, lf, wh)

# ---- simple solids in the rest pose, added after posing: soles, guard's cap and gear
def grid(rows):  # rings of equal length -> closed tube
    P = [p for r in rows for p in r]; n = len(rows[0]); F = []
    for i in range(len(rows) - 1):
        for k in range(n): F.append([i * n + k, i * n + (k + 1) % n, (i + 1) * n + (k + 1) % n, (i + 1) * n + k])
    return P, F
def one(b, n): w = np.zeros((n, len(IX))); w[:, IX[b]] = 1; return w

# ---- pose: arms and legs straight down, fingers curled a little
def rot_to(a, b):
    a = a / np.linalg.norm(a); b = b / np.linalg.norm(b); v = np.cross(a, b); c = a @ b
    K = np.array([[0, -v[2], v[1]], [v[2], 0, -v[0]], [-v[1], v[0], 0]]); return np.eye(3) + K + K @ K / (1 + c)
def rz(t): return np.array([[math.cos(t), -math.sin(t), 0], [math.sin(t), math.cos(t), 0], [0, 0, 1]])
def ry(t): return np.array([[math.cos(t), 0, math.sin(t)], [0, 1, 0], [-math.sin(t), 0, math.cos(t)]])
R = {b: np.eye(3) for b in IX}; H0, H1 = {}, {}
DN = np.array([0, -1., 0])
for b, k in (('body', 'pelvis'), ('chest', 'spine-3'), ('neck', 'neck'), ('head', 'head')): H0[b] = H1[b] = J[k]
for a, S, sg in (('l', 'L', 1), ('r', 'R', -1)):
    j = lambda k: J[f'{a}-{k}']
    for up, lo, end, ks in (('arm', 'fore', 'hand', ('shoulder', 'elbow', 'hand')), ('thigh', 'shin', 'foot', ('upper-leg', 'knee', 'ankle'))):
        p, q, r_ = (j(k) for k in ks)
        H0[up + S], H0[lo + S], H0[end + S] = p, q, r_
        R[up + S] = rot_to(q - p, DN); R[lo + S] = rot_to(r_ - q, DN)
        p1 = p + [-.03 * sg, -.012, 0] if up == 'arm' else p
        H1[up + S] = p1; H1[lo + S] = p1 + DN * np.linalg.norm(q - p); H1[end + S] = H1[lo + S] + DN * np.linalg.norm(r_ - q)
    hd = j('finger-3-1') - j('hand'); R['hand' + S] = ry(sg * .15) @ rot_to(R['fore' + S] @ hd, np.array([-.06 * sg, -1, .06])) @ R['fore' + S]
    toe = j('foot-2') - j('ankle'); R['foot' + S] = ry(-math.atan2(toe[0], toe[2]) + sg * .1)
    H0['toe' + S] = j('toe-2-1') if f'{a}-toe-2-1' in J else j('foot-1'); R['toe' + S] = R['foot' + S]
    H1['toe' + S] = H1['foot' + S] + R['foot' + S] @ (H0['toe' + S] - H0['foot' + S])
    for fi, f in enumerate(['thumb', 'index', 'middle', 'ring', 'pinky']):
        pa, c = 'hand' + S, 0
        for k in (1, 2, 3):
            b = f'{f}_0{k}_{a}'; H0[b] = j(f'finger-{fi + 1}-{k}'); H1[b] = H1[pa] + R[pa] @ (H0[b] - H0[pa])
            c += (.08 if f == 'thumb' else [.2, .32, .28][k - 1] * (1 + .12 * fi)); R[b] = rz(-sg * c) @ R['hand' + S]; pa = b
def pose(P, w):
    out = np.zeros_like(P)
    for b, i in IX.items():
        k = w[:, i:i + 1]
        if k.any(): out += k * ((P - H0[b]) @ R[b].T + H1[b])
    return out
for p in parts.values():
    p['P'] = pose(p['P'], p['W'])
    for i, f in enumerate(FB): p['W'][:, IX['handL' if f.endswith('_l') else 'handR']] += p['W'][:, IX[f]]
    p['W'] = p['W'][:, :len(BONES)]
def relax(name, it):  # ease the bunched cloth over the shoulders
    p = parts[name]; P = p['P']; nb = [set() for _ in P]
    for f in p['F']:
        for a, b in zip(f, f[1:] + f[:1]): nb[a].add(b); nb[b].add(a)
    a = p['W'][:, [BONES.index('armL'), BONES.index('armR')]].sum(1); k = np.clip(4 * a * (1 - a), 0, 1) ** .5 * .5 * (P[:, 1] > 1.2) + .4 * ss(1.33, 1.41, P[:, 1]) * (np.abs(P[:, 0]) > .1)
    for _ in range(it): P += k[:, None] * (np.array([P[list(n)].mean(0) for n in nb]) - P)
relax('top', 8)
SOLE = .02  # the shoe's sole lifts the whole person
P = parts['shoes']['P']; low = P[:, 1].min(); lift = SOLE - max(low, 0) + .001
for p in parts.values(): p['P'][:, 1] += lift
for d in (H1,):
    for b in d: d[b] = d[b] + [0, lift, 0]
P = parts['shoes']['P']; P[:, 1] = np.maximum(P[:, 1], SOLE - .004)
from mathutils.geometry import convex_hull_2d
sp, sf, sw = [], [], []
for S, sg in (('L', 1), ('R', -1)):
    q = P[(P[:, 0] * sg > 0) & (P[:, 1] < .06)][:, [0, 2]]; h = [q[i] for i in convex_hull_2d([tuple(a) for a in q])]
    c = np.mean(h, 0); n = 28; ang = [math.atan2(a[1] - c[1], a[0] - c[0]) for a in h]; o = np.argsort(ang); h = np.array(h)[o]; ang = np.array(ang)[o]
    ring = []
    for k in range(n):
        t = -math.pi + 2 * math.pi * k / n; d = np.array([math.cos(t), math.sin(t)]); best = 0
        for a, b in zip(h, np.roll(h, -1, 0)):
            M = np.array([d, a - b]).T
            if abs(np.linalg.det(M)) > 1e-12:
                r_, u = np.linalg.solve(M, a - c)
                if -1e-6 <= u <= 1 + 1e-6 and r_ > best: best = r_
        ring.append(c + d * best)
    ring = np.array(ring); out = lambda k: c + (ring - c) * (1 + k / np.linalg.norm(ring - c, axis=1, keepdims=True))
    rows = [[(a[0], y, a[1]) for a in out(e)] for e, y in ((-.02, .0015), (-.001, 0.0), (.003, .008), (.003, .024), (-.004, .029))]
    pp, ff = grid(rows); b = len(sp); sp += pp; sf += [[b + i for i in f] for f in ff]; sf.append([b + i for i in range(n)][::-1])
    pp = np.array(pp); w = np.zeros((len(pp), len(BONES))); t = ss(H1['toe' + S][2] - .02, H1['toe' + S][2] + .02, pp[:, 2]); w[:, BONES.index('foot' + S)] = 1 - t; w[:, BONES.index('toe' + S)] = t; sw.append(w)
part('sole', sp, sf, np.vstack(sw))

# the guard's cap, badge, belt and radio
hv = parts['hair']['P']; cx, cz = 0, (hv[:, 2].max() + hv[:, 2].min()) / 2 - .002; rx, rz_ = np.abs(hv[:, 0]).max() + .005, (hv[:, 2].max() - hv[:, 2].min()) / 2 + .006
cy = eye[1] + lift + .038; n = 32
el = lambda kx, kz, y, tilt=0: [(cx + math.cos(t) * rx * kx, y + tilt * math.sin(t), cz + math.sin(t) * rz_ * kz) for t in np.linspace(0, 2 * math.pi, n, endpoint=False)]
cp, cf = grid([el(.98, .98, cy - .004), el(1, 1, cy), el(1, 1, cy + .034, .004), el(1.05, 1.06, cy + .038, .006), el(1.19, 1.2, cy + .066, .012), el(1.16, 1.17, cy + .073, .012), el(.6, .6, cy + .085, .008), el(.02, .02, cy + .088, .004)])
b = len(cp); vis = []
for r_ in range(4):
    for k in range(13): t = math.pi * (.16 + .68 * k / 12); e = 1 + .0 + .26 * r_ / 3 * math.sin((t / math.pi - .16) / .68 * math.pi) ** .5; vis.append((cx + math.cos(t) * rx * (1 + (e - 1) * .5), cy + .002 - .02 * (r_ / 3) ** 1.3, cz + math.sin(t) * rz_ * e))
cp += vis; cf += [[b + r_ * 13 + k, b + r_ * 13 + k + 1, b + (r_ + 1) * 13 + k + 1, b + (r_ + 1) * 13 + k][::-1] for r_ in range(3) for k in range(12)]
cf += [f[::-1] for f in cf[-36:]]
part('cap', cp, [f[::-1] if i < 7 * n else f for i, f in enumerate(cf)], np.tile(np.eye(len(BONES))[BONES.index('head')], (len(cp), 1)))
gp, gf, gw = [], [], []
def box(c, s, bone, bev=.2):
    b = len(gp)
    for sy in (-1, 1):
        for a, d in ((-1, -1), (1, -1), (1, 1), (-1, 1)): gp.append((c[0] + a * s[0] / 2, c[1] + sy * s[1] / 2, c[2] + d * s[2] / 2)); gw.append(np.eye(len(BONES))[BONES.index(bone)])
    for f in ((0, 1, 2, 3), (7, 6, 5, 4), (0, 4, 5, 1), (1, 5, 6, 2), (2, 6, 7, 3), (3, 7, 4, 0)): gf.append([b + i for i in f])
tp = parts['top']['P']; tw = parts['top']['W']; torso = tw[:, BONES.index('chest')] + tw[:, BONES.index('body')] > .9
def surf(x, y): q = tp[torso & (tp[:, 2] > 0)]; return q[np.argmin((q[:, 0] - x) ** 2 + (q[:, 1] - y) ** 2), 2]
yb_ = hip[1] + lift; box((.085, 1.36, surf(.085, 1.36) + .004), (.042, .05, .01), 'chest'); box((-.085, 1.35, surf(-.085, 1.35) + .003), (.07, .018, .008), 'chest')
q = tp[torso & (np.abs(tp[:, 1] - (HEM + lift + .035)) < .03)]; bx_, bz0, bz1 = np.abs(q[:, 0]).max() + .006, q[:, 2].min() - .006, q[:, 2].max() + .006
ring = lambda e, y: [((bx_ + e) * math.copysign(abs(math.cos(t)) ** .8, math.cos(t)), y, (bz0 + bz1) / 2 + ((bz1 - bz0) / 2 + e) * math.copysign(abs(math.sin(t)) ** .8, math.sin(t))) for t in np.linspace(0, 2 * math.pi, 28, endpoint=False)]
yb_ = HEM + lift + .035; pp, ff = grid([ring(-.01, yb_ - .02), ring(0, yb_ - .02), ring(0, yb_ + .02), ring(-.01, yb_ + .02)]); b = len(gp); gp += pp; gf += [[b + i for i in f][::-1] for f in ff]; gw += [np.eye(len(BONES))[0]] * len(pp)
box((0, yb_, bz1 + .004), (.05, .034, .012), 'body'); box((bx_ + .012, yb_ - .005, .02), (.03, .11, .055), 'body'); box((bx_ + .012, yb_ + .07, .03), (.01, .06, .01), 'body'); box((-bx_ - .01, yb_ - .13, .0), (.026, .3, .026), 'body')
part('gear', gp, gf, gw)
if FEM:  # long hair down the back to the shoulder blades
    rows = []
    for k, (dy, kx, kz, back) in enumerate(((.05, .99, .99, 0), (.0, 1.0, 1.03, 0), (-.065, .9, 1.0, .006), (-.13, .82, .86, .02), (-.21, .84, .62, .036), (-.29, .6, .5, .042))):
        rows.append([(math.cos(t) * rx * kx, eye[1] + lift + dy, cz + math.sin(t) * rz_ * kz - back) for t in np.linspace(math.pi * 1.04, math.pi * 1.96, 17)])
    hp_ = [p for r_ in rows for p in r_]; nn = 17; hf = [[i * nn + k, i * nn + k + 1, (i + 1) * nn + k + 1, (i + 1) * nn + k] for i in range(5) for k in range(16)]
    hf += [f[::-1] for f in hf]
    hw = np.zeros((len(hp_), len(BONES)))
    for i in range(len(hp_)): t = min(1, max(0, (i // nn - 2) / 3)); hw[i, BONES.index('head')] = 1 - t; hw[i, BONES.index('chest')] = t
    part('long', hp_, hf, hw)
# faces outward: fix winding of closed solids by volume
for k in ('sole', 'cap'):
    p = parts[k]; vol = sum(np.dot(p['P'][f[0]], np.cross(p['P'][f[1]], p['P'][f[2]])) for f in p['F'][:n * 3])
for k in ('locks',): parts[k]['F'] = [f for f in parts[k]['F']]

# ---- into Blender: one object per part, joined, unwrapped onto one atlas
bpy.ops.wm.read_factory_settings(use_empty=True)
B = lambda P: [(p[0], -p[2], p[1]) for p in P]
ORDER = ['skin', 'eyeL', 'eyeR', 'hair', 'locks', 'top', 'pants', 'shoes', 'sole', 'cap', 'gear'] + (['long'] if FEM else [])
def cloth(name, P, n):  # creases, metres along the normal
    out = np.zeros(len(P))
    for i, p in enumerate(P):
        x, y, z_ = p
        if name == 'top':
            arm = abs(x) > .165 * SC and y < 1.44
            if arm:
                near = math.exp(-((y - H1['foreL'][1]) / .09) ** 2) + .7 * math.exp(-((y - H1['handL'][1] - .07) / .05) ** 2) + .25
                r_ = noise.noise(Vector((x * 9, y * 42 + z_ * 14, z_ * 9 + 3))); out[i] = .0052 * near * (1 - abs(r_) * 2.6)
            else:
                near = .35 + .9 * math.exp(-((y - HEM - .1) / .06) ** 2) + .7 * max(0, (abs(x) - .1) / .06) * math.exp(-((y - 1.33) / .1) ** 2)
                r_ = noise.noise(Vector((x * 8 + 5, y * 24 + abs(x) * 26, z_ * 7))); out[i] = .0046 * near * (1 - abs(r_) * 2.4)
        elif name == 'pants':
            k = H1['shinL'][1]; near = .3 + math.exp(-((y - k) / .08) ** 2) + 1.2 * math.exp(-((y - .15) / .06) ** 2) + .8 * math.exp(-((y - hip[1] + .06) / .06) ** 2) * (z_ > 0)
            r_ = noise.noise(Vector((x * 9 + 9, y * 30 + z_ * 10, z_ * 9))); out[i] = .0048 * near * (1 - abs(r_) * 2.5)
    return out
objs, hobjs = [], []
for name in ORDER:
    p = parts[name]; me = bpy.data.meshes.new(name); me.from_pydata(B(p['P']), [], p['F']); me.validate()
    o = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(o)
    for b_, bn in enumerate(BONES):
        g = o.vertex_groups.new(name=bn)
        for i in np.nonzero(p['W'][:, b_] > .004)[0]: g.add([int(i)], float(p['W'][i, b_]), 'REPLACE')
    me.materials.append(bpy.data.materials.new(name)); me.polygons.foreach_set('use_smooth', [name not in ('gear',)] * len(me.polygons))
    uv = me.uv_layers.new(name='uv')
    if p['uv'] is not None:
        for poly, u in zip(me.polygons, p['uv']):
            for li, c in zip(poly.loop_indices, u): uv.data[li].uv = c
    objs.append(o)
def only(o, extra=()):
    bpy.ops.object.select_all(action='DESELECT')
    for x in (o, *extra): x.select_set(True)
    bpy.context.view_layer.objects.active = o
for o in objs:
    if o.name == 'skin': continue
    only(o); bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
    if o.name in ('cap', 'sole'): bpy.ops.mesh.normals_make_consistent(inside=False)
    bpy.ops.uv.smart_project(angle_limit=1.25, island_margin=.002); bpy.ops.object.mode_set(mode='OBJECT')
# high-poly copies for baking
for o in objs:
    h = o.copy(); h.data = o.data.copy(); bpy.context.collection.objects.link(h); hobjs.append(h)
    if o.name in ('top', 'pants', 'skin', 'shoes'):
        only(h); md = h.modifiers.new('s', 'SUBSURF'); md.levels = 3 if o.name in ('top', 'pants') else 1; bpy.ops.object.modifier_apply(modifier='s')
        if o.name in ('top', 'pants'):
            me = h.data; n_ = len(me.vertices); co = np.zeros(n_ * 3); me.vertices.foreach_get('co', co); no = np.zeros(n_ * 3); me.vertices.foreach_get('normal', no)
            co = co.reshape(-1, 3); no = no.reshape(-1, 3); co += no * cloth(o.name, np.c_[co[:, 0], co[:, 2], -co[:, 1]], no)[:, None]; me.vertices.foreach_set('co', co.ravel()); me.update()
only(objs[0], objs[1:]); bpy.ops.object.join(); low = objs[0]; low.name = 'low'
bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.uv.select_all(action='SELECT'); bpy.ops.uv.average_islands_scale(); bpy.ops.object.mode_set(mode='OBJECT')
me = low.data; uv = me.uv_layers.active.data; scale = {'skin': 1, 'eyeL': 3, 'eyeR': 3, 'locks': .45, 'hair': .8, 'top': .95, 'pants': .8, 'shoes': 1, 'sole': .7, 'cap': .7, 'gear': .7, 'long': .6}
for poly in me.polygons:
    k = scale[me.materials[poly.material_index].name.split('.')[0]]
    if k == 1 and me.materials[poly.material_index].name == 'skin' and sum(me.vertices[i].co.z for i in poly.vertices) / len(poly.vertices) > 1.4: k = 2.1
    for li in poly.loop_indices: uv[li].uv *= k
LK = me.materials.find('locks')  # every lock shares one strip down the right edge
for poly in me.polygons: poly.hide = poly.material_index == LK
bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.uv.select_all(action='SELECT'); bpy.ops.uv.pack_islands(margin=.003, rotate=True); bpy.ops.object.mode_set(mode='OBJECT')
v0 = min(i for poly in me.polygons if poly.material_index == LK for i in poly.vertices)
for poly in me.polygons:
    poly.hide = False
    for li, vi_ in zip(poly.loop_indices, poly.vertices):
        if poly.material_index == LK: j = (vi_ - v0) % 12; uv[li].uv = (.972 + .012 * (j % 3), .04 + .3 * (j // 3))
        else: uv[li].uv *= .962
for i in range(len(me.vertices)): me.vertices[i].hide = False
for e_ in me.edges: e_.hide = False
for h in [h for h in hobjs if h.name.split('.')[0] in ('cap', 'gear', 'long')]: hobjs.remove(h); bpy.data.objects.remove(h)  # must not leave shadows on the player
only(hobjs[0], hobjs[1:]); bpy.ops.object.join(); high = hobjs[0]; high.name = 'high'
sc = bpy.context.scene; sc.render.engine = 'CYCLES'; sc.cycles.use_denoising = False
SZ = 1024
def bake(kind, samples, **kw):
    img = bpy.data.images.new(kind, SZ, SZ, float_buffer=False); img.colorspace_settings.name = 'Non-Color'
    for mt in low.data.materials:
        mt.use_nodes = True; nd = mt.node_tree.nodes.new('ShaderNodeTexImage'); nd.image = img; mt.node_tree.nodes.active = nd
    sc.cycles.samples = samples; only(high); high.select_set(True); low.select_set(True); bpy.context.view_layer.objects.active = low
    bpy.ops.object.bake(type=kind, use_selected_to_active=True, cage_extrusion=.016, max_ray_distance=.05, margin=6, **kw)
    a = np.zeros(SZ * SZ * 4, np.float32); img.pixels.foreach_get(a); return a.reshape(SZ, SZ, 4)[:, :, :3]
w = bpy.data.worlds.new('w'); sc.world = w; w.light_settings.distance = .16
nrm = bake('NORMAL', 1)
high.hide_render = True
# soft shadows, per vertex: rays over the hemisphere, with the arms held away from the body
from mathutils.bvhtree import BVHTree
W4 = np.zeros((len(me.vertices), len(BONES))); gi_ = [BONES.index(g.name) for g in low.vertex_groups]
for v_ in me.vertices:
    for g in v_.groups: W4[v_.index, gi_[g.group]] = g.weight
W4 /= np.maximum(W4.sum(1, keepdims=True), 1e-9); Pg = np.array([v_.co for v_ in me.vertices]); Pg = np.c_[Pg[:, 0], Pg[:, 2], -Pg[:, 1]]; Pa = Pg.copy()
for S, sg in (('L', 1), ('R', -1)):
    k = W4[:, [BONES.index(b_ + S) for b_ in ('arm', 'fore', 'hand')]].sum(1)[:, None]; Pa += k * ((Pg - H1['arm' + S]) @ rz(sg * .7).T + H1['arm' + S] - Pg)
nm_ = [mt.name for mt in me.materials]; solid = [list(p_.vertices) for p_ in me.polygons if nm_[p_.material_index] not in ('cap', 'gear', 'locks', 'long')]
tree = BVHTree.FromPolygons([Vector(q) for q in Pa], solid); nv = normals(Pa, [list(p_.vertices) for p_ in me.polygons]); vao = np.ones(len(Pa))
dirs = rs.normal(0, 1, (40, 3)); dirs /= np.linalg.norm(dirs, axis=1, keepdims=True)
for i, (q, n_) in enumerate(zip(Pa, nv)):
    d_ = dirs * np.sign(dirs @ n_)[:, None]; c_ = d_ @ n_; o_ = Vector(q + n_ * .004); hit = 0
    for d, c in zip(d_, c_):
        r_ = tree.ray_cast(o_, Vector(d), .14)
        if r_[0] is not None: hit += c * (1 - r_[3] / .14) ** .5
    vao[i] = 1 - hit / max(c_.sum(), 1e-6)

# ---- paint: per texel rest position -> colour
me.calc_loop_triangles(); co = np.array([v.co for v in me.vertices]); co = np.c_[co[:, 0], co[:, 2], -co[:, 1]]
uva = np.array([l.uv for l in me.uv_layers.active.data]); tri = np.array([t.loops for t in me.loop_triangles]); lv = np.array([l.vertex_index for l in me.loops]); tm = np.array([t.material_index for t in me.loop_triangles])
ao = np.ones((SZ, SZ)); pos = np.zeros((SZ, SZ, 3)); pid = -np.ones((SZ, SZ), int)
for t, mi in zip(tri, tm):
    p = uva[t] * SZ; lo = np.maximum(np.floor(p.min(0)).astype(int) - 2, 0); hi = np.minimum(np.ceil(p.max(0)).astype(int) + 3, SZ)
    X, Y = np.meshgrid(np.arange(lo[0], hi[0]) + .5, np.arange(lo[1], hi[1]) + .5)
    d = (p[1][1] - p[2][1]) * (p[0][0] - p[2][0]) + (p[2][0] - p[1][0]) * (p[0][1] - p[2][1])
    if abs(d) < 1e-9: continue
    a = ((p[1][1] - p[2][1]) * (X - p[2][0]) + (p[2][0] - p[1][0]) * (Y - p[2][1])) / d; b = ((p[2][1] - p[0][1]) * (X - p[2][0]) + (p[0][0] - p[2][0]) * (Y - p[2][1])) / d; c = 1 - a - b
    ins = (a >= 0) & (b >= 0) & (c >= 0); e = max(2 / max(np.sqrt(abs(d)), 1e-6), .02); nearb = (a > -e) & (b > -e) & (c > -e)
    sub = pid[lo[1]:hi[1], lo[0]:hi[0]]; use = ins | (nearb & (sub < 0))
    q = co[lv[t]]; pos[lo[1]:hi[1], lo[0]:hi[0]][use] = (a[..., None] * q[0] + b[..., None] * q[1] + c[..., None] * q[2])[use]; sub[use] = mi; h_ = vao[lv[t]]; ao[lo[1]:hi[1], lo[0]:hi[0]][use] = (a * h_[0] + b * h_[1] + c * h_[2])[use]
names = [mt.name for mt in me.materials]; is_ = lambda *k: np.isin(pid, [names.index(q) for q in k])
x, y, z_ = pos[..., 0], pos[..., 1], pos[..., 2]; ax = np.abs(x); ey, ez = eye[1] + lift, eye[2]
col = np.full((SZ, SZ, 3), .75); rough = np.full((SZ, SZ), .85)
def mix(mask, c, k=1.): kk = (mask * k)[..., None]; col[:] = col * (1 - kk) + np.array(c) * kk
def fine(sx, sy, sz, amp, seed):  # cheap value noise at texel positions
    r = np.random.RandomState(seed); T = r.rand(32, 32, 32); q = np.stack([x * sx, y * sy, z_ * sz], -1) + 100; i = np.floor(q).astype(int); f = q - i; f = f * f * (3 - 2 * f); o = 0
    for a in (0, 1):
        for b in (0, 1):
            for c in (0, 1): o = o + T[(i[..., 0] + a) % 32, (i[..., 1] + b) % 32, (i[..., 2] + c) % 32] * np.abs(1 - a - f[..., 0]) * np.abs(1 - b - f[..., 1]) * np.abs(1 - c - f[..., 2])
    return (o - .5) * amp
S = is_('skin').astype(float)
mix(S, (.80, .585, .455)); col += (S * (fine(90, 90, 90, .05, 1) + fine(420, 420, 420, .05, 2)))[..., None] * [1, .9, .8]
face = S * (z_ > .04) * (y > ey - .13)
mix(face * np.exp(-(((ax - .045) / .022) ** 2 + ((y - ey + .042) / .024) ** 2)), (.82, .47, .38), .4)             # cheeks
mix(face * np.exp(-((x / .014) ** 2 + ((y - ey + .042) / .013) ** 2)), (.80, .47, .37), .35)                     # nose tip
mix(S * (y > ey - .06) * (ax > .068) * np.exp(-((z_ - .02) / .03) ** 2), (.80, .46, .37), .35)                    # ears
mo = J['mouth'] + [0, lift, 0]
from PIL import Image as PI  # lips from MakeHuman's own CC0 mask, looked up by position
mk = np.asarray(PI.open(os.path.join(DATA, 'textures/mpfb_lips.jpg')).convert('L')) / 255.
sk = parts['skin']; pts, val = [], []
for f, u in zip(sk['F'], sk['uv']):
    for i, c in zip(f, u): pts.append(sk['P'][i]); val.append(mk[min(2047, int((1 - c[1]) * 2048)), min(2047, int(c[0] * 2048))])
pts, val = np.array(pts), np.array(val); lipp = pts[val > .5]
print('lips', len(lipp), lipp.min(0) if len(lipp) else '', lipp.max(0) if len(lipp) else '')
if len(lipp):
    c = (lipp.min(0) + lipp.max(0)) / 2; h = (lipp.max(0) - lipp.min(0)) / 2; e = (x / (h[0] * 1.02)) ** 2 + ((y - c[1]) / (h[1] * 1.0 * np.sqrt(np.clip(1.05 - (x / h[0]) ** 2 * .55, .05, 1)))) ** 2
    mix(face * (z_ > c[2] - .02) * ss(1.12, .8, e), (.69, .37, .32), .85)
def eyez(s): return np.sqrt((x - s * eye[0]) ** 2 + (y - ey) ** 2 + (z_ - ez) ** 2)
er = np.linalg.norm(parts['eyeL']['P'] - (eye + [0, lift, 0]), axis=1).max(); print('eye r', er)
for s in (1, -1):
    d = eyez(s); mix(S * ss(er + .006, er + .001, d) * (z_ > ez), (.50, .31, .24), .45)
    mix(S * ss(er + .0022, er + .0006, d) * (y > ey - .001) * (z_ > ez), (.06, .04, .035), .95)
    u = (s * x - eye[0]) / .024; by = ey + .0215 + .004 * (1 - u * u) - .003 * np.maximum(u, 0) ** 2 * 2; th = .0042 * np.sqrt(np.clip(1 - np.abs(u) ** 3, 0, 1)) + 1e-5
    mix(face * (np.abs(u) < 1) * ss(1.15, .55, np.abs(y - by) / th), (.075, .055, .05), .82 + fine(500, 200, 200, .25, 5))
hl = hairline(np.stack([x, y - lift, z_], -1)); mix(S * (y > ey - .09) * ss(-.012, .006, hl), (.09, .07, .065), .85)  # shaved into the hairline
mix(face * ss(.085, .055, ax) * (y < ey - .075) * (y > ey - .125) , (.55, .43, .37), .10)
for k, s in (('eyeL', 1), ('eyeR', -1)):
    E = is_(k); c = np.array([s * eye[0], ey, ez]); d = pos - c; a = np.arctan2(np.hypot(d[..., 0], d[..., 1]), d[..., 2]); mix(E, (.90, .88, .86)); mix(E * ss(.8, 1.2, a), (.75, .5, .45), .5)
    mix(E * ss(.52, .47, a), (.17, .095, .05)); mix(E * (a < .46) * ss(.46, .3, a), (.27, .15, .08), .7); mix(E * ss(.23, .19, a), (.01, .01, .01)); mix(E * ss(.10, .06, np.hypot(a * np.cos(np.arctan2(d[..., 1], d[..., 0])) - .16, a * np.sin(np.arctan2(d[..., 1], d[..., 0])) - .2)), (1, 1, 1)); rough[E] = .15
HR = is_(*(['hair', 'locks'] + (['long'] if FEM else []))); mix(HR, (.085, .066, .06)); col += (HR * fine(700, 60, 60, .07, 7))[..., None]; rough[HR] = .55
# cloth is painted in greys and tinted in the game
T = is_('top'); mix(T, (.93,) * 3); col += (T * (fine(900, 900, 900, .07, 8)))[..., None]
rib = (T & ((y < HEM + lift + .045) & (ax < .2))) | (T & (y < H1['handL'][1] + .055) & (ax > .17)); mix(rib, (.80,) * 3); col += (rib * np.sin(np.where(ax > .17, np.arctan2(z_ - H1['handL'][2], ax - H1['handL'][0]) * 40, np.arctan2(z_, x) * 160)) * .06)[..., None]
zipm = T * (z_ > 0) * (y > HEM + lift + .0) * (not FEM); mix(zipm * (ax < .0085), (.12,) * 3); mix(zipm * (ax < .0028), (.75,) * 3); mix(zipm * (np.abs(ax - .0125) < .0012), (.62,) * 3)
pu = (ax - .115) * .5 + (y - HEM - lift - .13) * .87; pv = (ax - .115) * .87 - (y - HEM - lift - .13) * .5; pk = T * (not FEM) * (z_ > .03) * (np.abs(pu) < .058) * (ax < .165); mix(pk * (np.abs(pv) < .0028), (.15,) * 3); mix(pk * (np.abs(np.abs(pv) - .009) < .001), (.6,) * 3)
sh = T * (np.abs(y - 1.395 * 1 + ax * .0) < .0) ; mix(T * (np.abs(ax - .168) < .0014) * (y > 1.3), (.66,) * 3)
Q = is_('pants'); mix(Q, (.86,) * 3); col += (Q * (fine(1100, 260, 1100, .16, 9) + fine(260, 1100, 260, .08, 10)))[..., None]
fade = Q * np.exp(-((y - hip[1] + .2) / .15) ** 2) * (z_ > 0) * np.exp(-((ax - .1) / .05) ** 2); mix(fade, (1, 1, 1), .30); mix(Q * np.exp(-((y - H1['shinL'][1]) / .07) ** 2) * (z_ > 0), (1, 1, 1), .2)
leg = np.arctan2(z_ - hip[2], ax - hip[0]); mix(Q * (np.abs(leg) < .035) * (y < hip[1]), (.62,) * 3); mix(Q * (np.abs(np.abs(leg) - .07) < .012) * (y < hip[1]), (.98, .85, .62), .5)
mix(Q * (np.abs(y - lift - ank[1] - .035) < .0016), (.98, .85, .62), .6)
bp = Q * (z_ < 0) * (np.abs(ax - .075) < .048) * (np.abs(y - hip[1] - lift + .06) < .055); mix(bp * ((np.abs(np.abs(ax - .075) - .046) < .0018) | (np.abs(np.abs(y - hip[1] - lift + .06) - .053) < .0018)), (.98, .85, .62), .6)
K = is_('shoes'); mix(K, (.9,) * 3); col += (K * fine(700, 700, 700, .05, 11))[..., None]
fz = (z_ - H1['footL'][2]); fx = ax - H1['footL'][0] - fz * .1
for k in range(6): mix(K * (np.abs(fz - .035 - k * .017) < .0032) * (np.abs(fx) < .026) * (y > .05), (1, 1, 1))
mix(K * (fz > .15), (.7,) * 3); mix(K * (np.abs(fz - .15) < .0015), (.45,) * 3); mix(K * (fz < -.02) * (y > .05), (.7,) * 3)
mix(is_('sole'), (.92, .92, .90)); mix(is_('sole') * (np.abs(y - .016) < .0018), (.45,) * 3); mix(is_('sole') * (y < .003), (.35,) * 3)
C = is_('cap'); mix(C, (.10, .13, .20)); mix(C * (y < cy + .036), (.05, .055, .07)); front = C * (z_ > cz + rz_ * .8); mix(C * (z_ > cz + rz_ * 1.01) * (y < cy + .004), (.03, .03, .035)); rough[C & (y < cy + .004)] = .3
mix(front * ((x / .017) ** 2 + ((y - cy - .037) / .02) ** 2 < 1), (.86, .68, .28))
A = is_('gear'); mix(A, (.06, .06, .065)); mix(A * (x > .05) * (y > 1.3), (.86, .68, .28)); mix(A * (x < 0) * (y > 1.3), (.92, .92, .9)); mix(A * (ax < .026) * (z_ > .05) * (y < 1.2), (.75, .72, .65))
aok = np.where((pid >= 0) & (ao > -9), np.clip(ao, 0, 1), .8); aok = np.where(is_(*(['cap', 'gear', 'sole', 'locks'] + (['long'] if FEM else []))), 1, aok); aok = np.where(is_('eyeL', 'eyeR'), .6 + .4 * aok, aok)
cols = np.arange(SZ) / SZ > .965; g_ = np.linspace(0, 1, SZ)[:, None] * np.ones((1, SZ)); st = np.sin(np.arange(SZ) * 2.1) * .012
col[:, cols] = (np.array([.055, .043, .04]) + g_[..., None] * [.075, .058, .05] + st[None, :, None])[:, cols]; aok[:, cols] = 1; nrm[:, cols] = (.5, .5, 1)
col = np.clip(col, 0, 1) * (.45 + .55 * aok ** .9)[..., None]
def save(a, name):
    PI.fromarray((np.clip(a, 0, 1) * 255 + .5).astype(np.uint8)[::-1]).save(os.path.join(OUT, name))
nrm[~is_('skin', 'top', 'pants', 'shoes', 'hair')] = (.5, .5, 1)
save(col, 'person_col.png'); save(nrm, 'person_nrm.png'); save(np.dstack([rough] * 3), 'person_rgh.png')

# ---- export: one vertex per (vertex, uv), triangles grouped by part
me.calc_normals_split(); ln = np.array([l.normal for l in me.loops]); ln = np.c_[ln[:, 0], ln[:, 2], -ln[:, 1]]
gi = [g.name for g in low.vertex_groups]; keys, vi, idx, grp = {}, [], [], []
for mi, nm in enumerate(names):
    st = len(idx)
    for t in tri[tm == mi]:
        for l in t:
            k = (lv[l], round(uva[l][0], 5), round(uva[l][1], 5), *(np.round(ln[l], 1) if nm == 'gear' else ()))
            if k not in keys: keys[k] = len(vi); vi.append(l)
            idx.append(keys[k])
    grp.append([nm, st, len(idx) - st])
vi = np.array(vi); P = co[lv[vi]]; si = np.zeros((len(vi), 4), np.uint8); swt = np.zeros((len(vi), 4), np.uint8)
for a, l in enumerate(vi):
    g = sorted(((x_.weight, BONES.index(gi[x_.group])) for x_ in me.vertices[lv[l]].groups), reverse=True)[:4]; s = sum(w_ for w_, _ in g) or 1
    q = [int(round(w_ / s * 255)) for w_, _ in g]; q[0] += 255 - sum(q)
    for b, (w_, bi) in enumerate(g): si[a, b] = bi; swt[a, b] = q[b]
lo, hi = P.min(0), P.max(0)
buf = [((P - lo) / (hi - lo) * 65535 + .5).astype('<u2'), np.c_[(uva[vi] * 65535 + .5).clip(0, 65535).astype('<u2')], (ln[vi] * 127).round().astype('<i1'), si, swt, np.array(idx, '<u2')]
order = ['pos', 'uv', 'nrm', 'si', 'sw', 'idx']; off, out = {}, b''
for k, a in zip(order, buf):
    out += b'\0' * (-len(out) % 4); off[k] = [len(out), int(a.size)]; out += a.tobytes()
open(os.path.join(OUT, 'person.bin'), 'wb').write(out)
json.dump(dict(lo=lo.tolist(), hi=hi.tolist(), off=off, n=len(vi), groups=grp, bones={b: [round(float(c), 4) for c in H1[b]] for b in BONES}), open(os.path.join(OUT, 'person.json'), 'w'))
print('verts', len(vi), 'tris', len(idx) // 3, 'bytes', len(out), {g[0]: g[2] // 3 for g in grp}, {b: np.round(H1[b], 3).tolist() for b in BONES})

if len(args) > 2:  # preview: front, three-quarter face, back, guard
    bpy.data.objects.remove(high); mt = bpy.data.materials.new('pv'); mt.use_nodes = True; nt = mt.node_tree; bs = nt.nodes['Principled BSDF']; bs.inputs['Roughness'].default_value = .7
    im = nt.nodes.new('ShaderNodeTexImage'); im.image = bpy.data.images.load(os.path.join(OUT, 'person_col.png')); ni = nt.nodes.new('ShaderNodeTexImage'); ni.image = bpy.data.images.load(os.path.join(OUT, 'person_nrm.png')); ni.image.colorspace_settings.name = 'Non-Color'; nm = nt.nodes.new('ShaderNodeNormalMap')
    nt.links.new(ni.outputs[0], nm.inputs['Color']); nt.links.new(nm.outputs[0], bs.inputs['Normal'])
    def mat(tint):
        q = mt.copy(); t = q.node_tree; mx = t.nodes.new('ShaderNodeMixRGB'); mx.blend_type = 'MULTIPLY'; mx.inputs[0].default_value = 1; mx.inputs[2].default_value = (*[c ** 2.2 for c in tint], 1)
        t.links.new([n_ for n_ in t.nodes if n_.type == 'TEX_IMAGE' and 'col' in n_.image.name][0].outputs[0], mx.inputs[1]); t.links.new(mx.outputs[0], t.nodes['Principled BSDF'].inputs[0]); return q
    def look(o, tints, hide):
        for i, nm_ in enumerate(names): o.data.materials[i] = mat(tints.get(nm_, (1, 1, 1)))
        import bmesh; bm = bmesh.new(); bm.from_mesh(o.data); bmesh.ops.delete(bm, geom=[f for f in bm.faces if names[f.material_index] in hide], context='FACES'); bm.to_mesh(o.data)
    def dup(px, r_): o = low.copy(); o.data = low.data.copy(); bpy.context.collection.objects.link(o); o.location.x = px; o.rotation_euler.z = r_; return o
    PL = {'top': (.72, .13, .17), 'pants': (.25, .34, .50), 'shoes': (.2, .21, .24)}; GD = {'top': (.80, .86, .93), 'pants': (.12, .15, .22), 'shoes': (.08, .08, .09), 'sole': (.15, .15, .15)}
    a, b, c, f = dup(-1.5, .15), dup(-.8, 2.6), dup(-.1, .5), dup(0, .35)
    for o in (a, b): look(o, PL, ('cap', 'gear'))
    look(c, GD, ('locks',)); look(f, PL, ('cap', 'gear')); f.scale = (4.2,) * 3; f.location = (1.25, 0, -4.2 * 1.66 + .95); low.hide_render = True
    w.use_nodes = True; w.node_tree.nodes['Background'].inputs[0].default_value = (.62, .7, .8, 1); w.node_tree.nodes['Background'].inputs[1].default_value = .9
    for rot, e in (((.9, .25, .6), 3.2), ((1.1, 0, -1.9), .8)): l = bpy.data.lights.new('l', 'SUN'); l.energy = e; l.angle = .1; lo_ = bpy.data.objects.new('l', l); lo_.rotation_euler = rot; sc.collection.objects.link(lo_)
    cam = bpy.data.cameras.new('c'); cam.type = 'ORTHO'; cam.ortho_scale = 4.0; cob = bpy.data.objects.new('c', cam); cob.location = (.1, -8, .95); cob.rotation_euler = (math.pi / 2, 0, 0); sc.collection.objects.link(cob); sc.camera = cob
    sc.cycles.samples = 24; sc.view_settings.view_transform = 'Standard'; sc.render.resolution_x = 1400; sc.render.resolution_y = 720; sc.render.filepath = args[2]; bpy.ops.render.render(write_still=True)
