# Motion capture -> the game's skeleton, looped:
#   blender -b -P tools/blender/anims.py -- <cmu-mocap/data> <person.json> <out.json>
# Clips from the CMU Graphics Lab Motion Capture Database (mocap.cs.cmu.edu,
# free to use), BVH conversion by B. Hahne. Each clip starts on the left heel strike.
import sys, json, math, base64
import bpy, numpy as np
from mathutils import Matrix, Quaternion, Vector
args = sys.argv[sys.argv.index('--') + 1:]
person = json.load(open(args[1])); B = {k: np.array(v) for k, v in person['bones'].items()}
MAP = dict(body='Hips', chest='Spine1', neck='Neck1', head='Head', armL='LeftArm', foreL='LeftForeArm', handL='LeftHand', armR='RightArm', foreR='RightForeArm', handR='RightHand',
           thighL='LeftUpLeg', shinL='LeftLeg', footL='LeftFoot', toeL='LeftToeBase', thighR='RightUpLeg', shinR='RightLeg', footR='RightFoot', toeR='RightToeBase')
PAR = dict(chest='body', neck='chest', head='neck', armL='chest', foreL='armL', handL='foreL', armR='chest', foreR='armR', handR='foreR', thighL='body', shinL='thighL', footL='shinL', toeL='footL', thighR='body', shinR='thighR', footR='shinR', toeR='footR')
ORDER = list(MAP)
G = Matrix(((1, 0, 0), (0, 0, 1), (0, -1, 0)))  # Blender's axes -> the game's
DN = Vector((0, -1, 0))

def load(path):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.preferences.addon_enable(module='io_anim_bvh')
    bpy.ops.import_anim.bvh(filepath=path, axis_forward='-Z', axis_up='Y', rotate_mode='NATIVE', use_fps_scale=False)
    ob = bpy.context.object; ac = ob.animation_data.action; f0, f1 = map(int, ac.frame_range)
    rest = {k: G @ ob.data.bones[v].matrix_local.to_3x3() for k, v in MAP.items()}
    rdir = {k: (G @ (ob.data.bones[v].tail_local - ob.data.bones[v].head_local)).normalized() for k, v in MAP.items()}
    fix = {}
    for k in ORDER:
        if k[:-1] in ('thigh', 'shin'): fix[k] = DN.rotation_difference(rdir[k]).to_matrix()
        elif k[:-1] in ('arm', 'fore', 'hand'): fix[k] = Matrix.Rotation(math.pi / 2 * (1 if k[-1] == 'L' else -1), 3, 'Z')
        else: fix[k] = Matrix.Identity(3)
    rot, pos = [], []
    leg = sum((ob.data.bones[b].tail_local - ob.data.bones[b].head_local).length for b in ('LeftUpLeg', 'LeftLeg'))
    for f in range(f0 + 1, f1 + 1):  # the first frame is the T pose
        bpy.context.scene.frame_set(f)
        rot.append({k: (G @ ob.pose.bones[v].matrix.to_3x3()) @ rest[k].inverted() @ fix[k] for k, v in MAP.items()})
        pos.append({k: np.array(G @ ob.pose.bones[v].head) for k, v in MAP.items()})
    return rot, pos, leg

LEG = B['thighL'][1] - B['footL'][1]
def fk(q, loc):  # lowest point of either foot, body origin at 0
    R = {}; low = 9
    for k in ORDER: R[k] = q[k].to_matrix() if k == 'body' else R[PAR[k]] @ q[k].to_matrix()
    for s in 'LR':
        p = R['body'] @ Vector(B['thigh' + s] - B['body']) + R['thigh' + s] @ Vector(B['shin' + s] - B['thigh' + s]) + R['shin' + s] @ Vector(B['foot' + s] - B['shin' + s])
        for o in ((0, -B['foot' + s][1], -.06), (0, -B['foot' + s][1], .13)): low = min(low, (p + R['foot' + s] @ Vector(o)).y)
    return low
def clip(path, n, mode, span=None):
    rot, pos, leg = load(path); k = LEG / leg; hips = np.array([p['body'] for p in pos])
    if mode == 'cycle':
        ahead = hips[-1] - hips[0]; yaw = math.atan2(ahead[0], ahead[2]); Y = Matrix.Rotation(-yaw, 3, 'Y'); f = np.array([math.sin(yaw), 0, math.cos(yaw)])
        d = np.array([(p['footL'] - p['body']) @ f for p in pos]); pk = [i for i in range(12, len(d) - 12) if d[i] == d[i - 12:i + 13].max()]
        def diff(a, b): return sum(rot[a][x].to_quaternion().rotation_difference(rot[b][x].to_quaternion()).angle for x in ORDER)
        a, b = min(((x, y) for x, y in zip(pk, pk[1:])), key=lambda t: diff(*t)); print(path[-9:], 'peaks', pk, 'loop', a, b, 'gap', round(diff(a, b), 2))
    else:
        fw = rot[len(rot) // 2]['body'] @ Vector((0, 0, 1)); Y = Matrix.Rotation(-math.atan2(fw.x, fw.z), 3, 'Y'); W = int(span * 120); best = None
        def diff(a, b): return sum(rot[a][x].to_quaternion().rotation_difference(rot[b][x].to_quaternion()).angle for x in ORDER)
        for x in range(240, len(rot) - W - 10, 60):
            mv = np.ptp(np.array([pos[i]['footL'] for i in range(x, x + W, 30)] ), 0).sum() + np.ptp(np.array([pos[i]['footR'] for i in range(x, x + W, 30)]), 0).sum(); c = diff(x, x + W) + mv * 25 * k + 30 * sum(max(0, pos[i]['handL'][1] - pos[i]['body'][1] + 0.0) + max(0, pos[i]['handR'][1] - pos[i]['body'][1]) for i in range(x, x + W, 30)) * k / (W / 30) * 4
            if best is None or c < best[0]: best = (c, x)
        a = best[1]; b = a + W; print(path[-9:], 'idle from', a, 'cost', round(best[0], 2))
    def local(i):
        g = {x: Y @ rot[i][x] for x in ORDER}
        return {x: (g[x] if x == 'body' else g[PAR[x]].inverted() @ g[x]).to_quaternion() for x in ORDER}
    F = []
    for t in range(n):
        x = a + (b - a) * t / n; i = int(x); u = x - i; p, q = local(i), local(min(i + 1, len(rot) - 1)); F.append({j: p[j].slerp(q[j], u) for j in ORDER})
    A, Z = local(a), local(b)
    for t in range(n):  # spread what is left of the seam over the last part of the loop
        w = max(0, (t / n - .45) / .55); w = w * w * (3 - 2 * w)
        for j in ORDER: F[t][j] = F[t][j] @ Quaternion().slerp(Z[j].inverted() @ A[j], w)
    for s in 'LR':  # feet flat when planted: remove the capture's constant foot pitch
        pit = []
        for t in range(n):
            R_ = Matrix.Identity(3)
            for j in ('body', 'thigh' + s, 'shin' + s, 'foot' + s): R_ = R_ @ F[t][j].to_matrix()
            v = R_ @ Vector((0, 0, 1)); pit.append(math.asin(max(-1, min(1, v.y))))
        c0 = 0 if s == 'L' else .5; st = [pit[int((c0 + c) * n) % n] for c in (np.linspace(.15, .35, 7) if mode == 'cycle' and 'run' not in mode else np.linspace(0, .95, 20))]
        off = float(np.median(st)); 
        for t in range(n): F[t]['foot' + s] = F[t]['foot' + s] @ Quaternion((1, 0, 0), off)
    cyc = (b - a) / 120; adv = np.linalg.norm((hips[b] - hips[a])[[0, 2]]) * k if mode == 'cycle' else 0
    base = np.array([Y @ Vector(hips[a + int((b - a) * t / n)]) for t in range(n)]); side = base[:, 0] - np.linspace(base[0, 0], (Y @ Vector(hips[b]))[0], n, endpoint=False)
    side = (side - side.mean()) * k; low = np.array([base[t, 1] * k + fk(F[t], None) for t in range(n)]); low = low - low.min() if mode == 'cycle' else low * 0
    a16 = np.array([[c for j in ORDER for c in (F[t][j].x, F[t][j].y, F[t][j].z, F[t][j].w)] for t in range(n)])
    for t in range(1, n):
        for j in range(len(ORDER)):
            if a16[t, j * 4:j * 4 + 4] @ a16[t - 1, j * 4:j * 4 + 4] < 0: a16[t, j * 4:j * 4 + 4] *= -1
    print('  dur', round(cyc, 2), 'stride', round(float(adv), 2), 'speed', round(float(adv / cyc), 2), 'lift', np.round(low[::max(1, n // 8)], 3), 'foot off', round(off, 2))
    return dict(n=n, dur=round(cyc, 3), stride=round(float(adv), 3), side=np.round(side, 4).tolist(), lift=np.round(low, 4).tolist(), q=base64.b64encode((a16 * 32767).round().astype('<i2').tobytes()).decode())
D = args[0]; RUN = args[3] if len(args) > 3 else '/035/35_17.bvh'
out = dict(bones=ORDER, walk=clip(D + '/035/35_01.bvh', 32, 'cycle'), run=clip(D + RUN, 28, 'cycle'), idle=clip(D + '/137/137_28.bvh', 72, 'idle', 7))
json.dump(out, open(args[2], 'w'), separators=(',', ':'))
