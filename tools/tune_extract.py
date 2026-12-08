import osmium, json, math, sys
D=json.load(open('/home/user/ssexx/public/world/metro.json'))
BX0,BZ0,BX1,BZ1=D['bounds']; LAT0,LON0=D['origin']
KX=111320*math.cos(LAT0*math.pi/180); KZ=110574
out=[]
class H(osmium.SimpleHandler):
    def add(self,tags,lat,lon):
        if tags.get('shop') not in ('car_repair','tyres','car_parts','car'): return
        x=(lon-LON0)*KX; z=-(lat-LAT0)*KZ
        if BX0<x<BX1 and BZ0<z<BZ1: out.append([round(x,1),round(z,1),tags.get('brand') or tags.get('name') or ''])
    def node(self,n): self.add(n.tags,n.location.lat,n.location.lon)
    def area(self,a):
        try:
            ring=next(a.outer_rings()); pts=[(p.lat,p.lon) for p in ring]
            self.add(a.tags,sum(p[0] for p in pts)/len(pts),sum(p[1] for p in pts)/len(pts))
        except Exception: pass
H().apply_file('osm/ph.pbf',locations=True)
# drop duplicates (node + area of the same station)
keep=[]
for s in out:
    if all(math.hypot(s[0]-k[0],s[1]-k[1])>700 for k in keep): keep.append(s)
from collections import Counter
print(len(out),len(keep),Counter(k[2] for k in keep).most_common(8))
json.dump(keep,open('/home/user/ssexx/public/world/tune.json','w'),separators=(',',':'))
# then: python3 tools/tune_thin.py 17
