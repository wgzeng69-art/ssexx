"""Keep only N tuning shops, spread evenly over the city (farthest-point sampling,
starting from the one nearest the middle of the map). Usage: python3 tools/tune_thin.py [N]"""
import json, math, sys
N = int(sys.argv[1]) if len(sys.argv) > 1 else 17
P = 'public/world/tune.json'
S = json.load(open(P))
cx = sum(s[0] for s in S) / len(S); cz = sum(s[1] for s in S) / len(S)
keep = [min(S, key=lambda s: math.hypot(s[0] - cx, s[1] - cz))]
while len(keep) < min(N, len(S)):
    keep.append(max(S, key=lambda s: min(math.hypot(s[0] - k[0], s[1] - k[1]) for k in keep)))
json.dump(keep, open(P, 'w'), separators=(',', ':'))
print(len(S), '->', len(keep), 'min spacing', round(min(math.hypot(a[0]-b[0], a[1]-b[1]) for i, a in enumerate(keep) for b in keep[i+1:])), 'm')
