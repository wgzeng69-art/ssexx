# Clips from Quaternius's Universal Animation Library (CC0) -> the game's skeleton.
#   python3 -I tools/ual_retarget.py <AnimationLibrary_Godot_Standard.gltf> <person.json> <out.json>
import sys, json, base64
import numpy as np

gltf_path, person_path, out_path = sys.argv[1:4]
g = json.load(open(gltf_path))
blob = open(gltf_path.rsplit('.', 1)[0] + '.bin', 'rb').read()
ours = {k: np.array(v) for k, v in json.load(open(person_path))['bones'].items()}

SRC = dict(body='hips', chest='spine.003', neck='neck', head='head', armL='upper_arm.L', foreL='forearm.L', handL='hand.L', armR='upper_arm.R', foreR='forearm.R', handR='hand.R',
           thighL='thigh.L', shinL='shin.L', footL='foot.L', toeL='toe.L', thighR='thigh.R', shinR='shin.R', footR='foot.R', toeR='toe.R')
PAR = dict(chest='body', neck='chest', head='neck', armL='chest', foreL='armL', handL='foreL', armR='chest', foreR='armR', handR='foreR',
           thighL='body', shinL='thighL', footL='shinL', toeL='footL', thighR='body', shinR='thighR', footR='shinR', toeR='footR')
ORDER = list(SRC)
# the child that shows which way a limb points at rest
AIM = dict(armL='forearm.L', foreL='hand.L', handL='f_middle.01.L', armR='forearm.R', foreR='hand.R', handR='f_middle.01.R',
           thighL='shin.L', shinL='foot.L', thighR='shin.R', shinR='foot.R')
# name -> (source clips played one after another, first and last second used, where the blow lands 0..1)
CLIPS = dict(jab=['Punch_Jab'], cross=['Punch_Cross'], bolt=['Spell_Simple_Enter', 'Spell_Simple_Shoot'], hurt=['Hit_Chest'], hurtHead=['Hit_Head'],
             takeoff=['Jump_Start'], land=['Jump_Land'], death=['Death01'], sprint=['Sprint_Loop'])

nodes = g['nodes']
name_of = {i: n.get('name', '').replace('DEF-', '') for i, n in enumerate(nodes)}
index = {v: k for k, v in name_of.items()}
parent = {c: i for i, n in enumerate(nodes) for c in n.get('children', [])}

def accessor(i):
    a = g['accessors'][i]; v = g['bufferViews'][a['bufferView']]
    k = {'SCALAR': 1, 'VEC3': 3, 'VEC4': 4}[a['type']]
    assert a['componentType'] == 5126 and v.get('byteStride', 4 * k) == 4 * k
    return np.frombuffer(blob, '<f4', a['count'] * k, v.get('byteOffset', 0) + a.get('byteOffset', 0)).reshape(a['count'], k).astype(float)

def qmul(a, b):
    ax, ay, az, aw = a; bx, by, bz, bw = b
    return np.array([aw * bx + ax * bw + ay * bz - az * by, aw * by - ax * bz + ay * bw + az * bx, aw * bz + ax * by - ay * bx + az * bw, aw * bw - ax * bx - ay * by - az * bz])
def qinv(q): return q * np.array([-1, -1, -1, 1])
def qrot(q, v): return qmul(qmul(q, np.append(v, 0)), qinv(q))[:3]
def between(a, b):
    a = a / np.linalg.norm(a); b = b / np.linalg.norm(b); q = np.append(np.cross(a, b), 1 + a @ b)
    return q / np.linalg.norm(q)
def slerp(a, b, u):
    d = a @ b
    if d < 0: b, d = -b, -d
    if d > 0.9995: q = a + (b - a) * u
    else:
        t = np.arccos(d); q = (np.sin((1 - u) * t) * a + np.sin(u * t) * b) / np.sin(t)
    return q / np.linalg.norm(q)

def world(local):  # local: node -> (translation, rotation); returns node -> (position, rotation)
    done = {}
    def get(i):
        if i not in done:
            t, r = local[i]
            if i in parent:
                p, q = get(parent[i]); done[i] = (p + qrot(q, t), qmul(q, r))
            else: done[i] = (t, r)
        return done[i]
    for i in local: get(i)
    return done

REST = {i: (np.array(n.get('translation', [0, 0, 0]), float), np.array(n.get('rotation', [0, 0, 0, 1]), float)) for i, n in enumerate(nodes)}
rest = world(REST)
P = lambda name: rest[index[name]][0]
assert P('upper_arm.L')[0] > 0 and P('toe.L')[2] > P('foot.L')[2], 'source does not face the same way as the game'
DOWN = np.array([0.0, -1, 0])
FIX = {k: between(DOWN, P(AIM[k]) - P(SRC[k])) if k in AIM else np.array([0.0, 0, 0, 1]) for k in ORDER}
leg_src = P('thigh.L')[1] - P('foot.L')[1]
scale = (ours['thighL'][1] - ours['footL'][1]) / leg_src

def read(clip):
    a = next(x for x in g['animations'] if x['name'] == clip)
    tracks = {}
    for c in a['channels']:
        s = a['samplers'][c['sampler']]
        assert s.get('interpolation', 'LINEAR') in ('LINEAR', 'STEP')
        tracks[(c['target']['node'], c['target']['path'])] = (accessor(s['input'])[:, 0], accessor(s['output']))
    return tracks, max(t[-1] for t, _ in tracks.values())

def pose(tracks, at):
    local = dict(REST)
    for (node, path), (t, v) in tracks.items():
        if path == 'scale': continue
        j = int(np.searchsorted(t, at, 'right')); i = max(0, j - 1); j = min(j, len(t) - 1)
        u = 0 if j == i or t[j] <= t[i] else min(1, max(0, (at - t[i]) / (t[j] - t[i])))
        tr, ro = local[node]
        if path == 'translation': local[node] = (v[i] + (v[j] - v[i]) * u, ro)
        else: local[node] = (tr, slerp(v[i] / np.linalg.norm(v[i]), v[j] / np.linalg.norm(v[j]), u))
    return world(local)

out = dict(bones=ORDER, clips={})
for name, parts in CLIPS.items():
    frames, lift, fwd = [], [], []
    total = 0
    for clip in parts:
        tracks, dur = read(clip)
        n = max(2, int(round(dur * 30)))
        for f in range(n):
            w = pose(tracks, dur * f / (n if name == 'sprint' else n - 1))
            W = {k: qmul(qmul(w[index[SRC[k]]][1], qinv(rest[index[SRC[k]]][1])), FIX[k]) for k in ORDER}
            frames.append([W[k] if k == 'body' else qmul(qinv(W[PAR[k]]), W[k]) for k in ORDER])
            hip = w[index['hips']][0] - P('hips')
            lift.append(hip[1] * scale); fwd.append(hip[2] * scale)
        total += dur
    a = np.array(frames)
    for t in range(1, len(a)):
        for j in range(len(ORDER)):
            if a[t, j] @ a[t - 1, j] < 0: a[t, j] *= -1
    fwd = np.array(fwd) - fwd[0]
    # when the blow lands: the frame a hand is furthest ahead of the chest, or the bottom of the crouch before a leap
    reach = []
    for f in a:
        W = {}
        for j, k in enumerate(ORDER): W[k] = f[j] if k == 'body' else qmul(W[PAR[k]], f[j])
        hand = {}
        for s_ in 'LR':
            hand[s_] = (qrot(W['chest'], ours['arm' + s_] - ours['chest']) + qrot(W['arm' + s_], ours['fore' + s_] - ours['arm' + s_]) + qrot(W['fore' + s_], ours['hand' + s_] - ours['fore' + s_]))[2]
        reach.append((hand['L'], hand['R']))
    reach = np.array(reach)
    at, side = np.unravel_index(np.argmax(reach), reach.shape)
    if name == 'takeoff': at = int(np.argmin(lift))
    out['clips'][name] = dict(hit=round(float(at / (len(a) - 1)), 3), side='LR'[side], n=len(a), dur=round(float(total), 3), lift=np.round(lift, 3).tolist(), fwd=np.round(fwd, 3).tolist(),
                              q=base64.b64encode((a.reshape(-1) * 32767).round().astype('<i2').tobytes()).decode())
    print(f'{name:9} {len(a):3} frames {total:.2f} s  lift {min(lift):+.2f}..{max(lift):+.2f}  fwd {fwd.min():+.2f}..{fwd.max():+.2f}  hit {out["clips"][name]["hit"]} {out["clips"][name]["side"]}')
json.dump(out, open(out_path, 'w'), separators=(',', ':'))
