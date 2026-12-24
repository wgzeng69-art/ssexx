# Loads the CC0 MakeHuman base body (makehumancommunity/mpfb2) as numpy arrays,
# in the game's axes: metres, x to the person's left, y up, z forward.
import gzip, json, os
import numpy as np

def load(data, targets):
    V, UV, faces = [], [], []
    g = None
    for l in open(os.path.join(data, '3dobjs/base.obj')):
        t = l.split()
        if not t: continue
        if t[0] == 'v': V.append([float(a) for a in t[1:4]])
        elif t[0] == 'vt': UV.append([float(a) for a in t[1:3]])
        elif t[0] == 'g': g = t[1]
        elif t[0] == 'f':
            q = [a.split('/') for a in t[1:]]
            faces.append((g, [int(a[0]) - 1 for a in q], [int(a[1]) - 1 if len(a) > 1 and a[1] else 0 for a in q]))
    V = np.array(V); UV = np.array(UV)
    for name, w in targets:
        for l in gzip.open(os.path.join(data, 'targets', name + '.target.gz'), 'rt'):
            t = l.split()
            if len(t) == 4 and t[0][0] != '#': V[int(t[0])] += w * np.array([float(a) for a in t[1:]])
    J = {}
    for name, f, _ in faces:
        if name.startswith('joint-'): J.setdefault(name[6:], set()).update(f)
    J = {k: V[list(s)].mean(0) for k, s in J.items()}
    y0 = V[[i for n, f, _ in faces if n == 'body' for i in f], 1].min()
    fix = lambda a: (a - [0, y0, 0]) * 0.1
    W = json.load(open(os.path.join(data, 'rigs/standard/weights.game_engine.json')))['weights']
    return fix(V), UV, faces, {k: fix(v) for k, v in J.items()}, W
