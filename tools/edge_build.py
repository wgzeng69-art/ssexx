import json, math, numpy as np
from PIL import Image, ImageDraw
D=json.load(open('/home/user/ssexx/public/world/metro.json'))
BX0,BZ0,BX1,BZ1=D['bounds']; LAT0,LON0=D['origin']
KX=111320*math.cos(LAT0*math.pi/180); KZ=110574
proj=lambda la,lo:((lo-LON0)*KX,-(la-LAT0)*KZ)
M=6000; R=25
X0,Z0=BX0-M,BZ0-M; W=int((BX1-BX0+2*M)/R)+1; H=int((BZ1-BZ0+2*M)/R)+1
print(W,H)
px=lambda x,z:((x-X0)/R,(z-Z0)/R)
raw=json.load(open('edge_raw.json'))
# --- sea from coastline: barrier + flood fill
bar=Image.new('L',(W,H),0); bd=ImageDraw.Draw(bar)
for c in raw['coast']:
    pts=[px(*proj(a,b)) for a,b in c]
    bd.line(pts,fill=1,width=3)
B=np.array(bar)>0
sea=np.zeros((H,W),bool)
sx,sz=px(*proj(14.56,120.90)); sx,sz=int(sx),int(sz)
assert not B[sz,sx]
from collections import deque
q=deque([(sz,sx)]); sea[sz,sx]=True
while q:
    j,i=q.popleft()
    for dj,di in ((1,0),(-1,0),(0,1),(0,-1)):
        a,b=j+dj,i+di
        if 0<=a<H and 0<=b<W and not sea[a,b] and not B[a,b]: sea[a,b]=True; q.append((a,b))
print('sea frac',sea.mean())
# barrier cells adjacent to sea count as sea
sh=np.zeros_like(sea)
sh[1:]|=sea[:-1]; sh[:-1]|=sea[1:]; sh[:,1:]|=sea[:,:-1]; sh[:,:-1]|=sea[:,1:]
sea|=(B&sh)
# --- lakes / reservoirs / fishponds
def area(p):
    return abs(sum(p[i][0]*p[i+1][1]-p[i+1][0]*p[i][1] for i in range(len(p)-1)))/2
lk=Image.new('L',(W,H),0); ld=ImageDraw.Draw(lk)
n=0
for o in raw['water']:
    if o['k'] in ('river','stream','canal','wastewater','riverbank','drain','ditch'): continue
    pts=[proj(a,b) for a,b in o['o']]
    if area(pts)<30000 and o['k'] not in ('lake','reservoir'): continue
    ld.polygon([px(*p) for p in pts],fill=1); n+=1
    for r in o['i']:
        if len(r)>2: ld.polygon([px(*proj(a,b)) for a,b in r],fill=0)
lake=np.array(lk)>0
print('lakes',n,lake.mean())
# --- road land: within 1200 m of a road = the island
rl=Image.new('L',(W,H),0); rd=ImageDraw.Draw(rl)
near=Image.new('L',(W,H),0); nd=ImageDraw.Draw(near)
for r in D['roads']:
    p=r['p']; pts=[px(p[k],p[k+1]) for k in range(0,len(p),2)]
    if len(pts)<2: continue
    rd.line(pts,fill=1,width=3)
    if not r.get('b'): nd.line(pts,fill=1,width=max(2,int((r['w']*0.5+18)*2/R)+1))
road=np.array(rl)>0; nearRoad=np.array(near)>0
def dilate(m,steps):
    m=m.copy()
    for s in range(steps):
        n=m.copy()
        n[1:]|=m[:-1]; n[:-1]|=m[1:]; n[:,1:]|=m[:,:-1]; n[:,:-1]|=m[:,1:]
        if s%2:
            n[1:,1:]|=m[:-1,:-1]; n[:-1,:-1]|=m[1:,1:]; n[1:,:-1]|=m[:-1,1:]; n[:-1,1:]|=m[1:,:-1]
        m=n
    return m

from scipy import ndimage as ndi
from skimage import measure
from shapely.geometry import Polygon, MultiPolygon
from shapely.ops import unary_union
rng=np.random.default_rng(11)
def smooth_noise(cell):
    a=rng.random((H//cell+3,W//cell+3))
    im=Image.fromarray((a*255).astype(np.uint8)).resize(((W//cell+3)*cell,(H//cell+3)*cell),Image.BICUBIC)
    return np.array(im)[:H,:W]/255.0
def sstep(a,b,x): t=np.clip((x-a)/(b-a),0,1); return t*t*(3-2*t)
xs=X0+np.arange(W)*R; zs=Z0+np.arange(H)*R
XX=np.broadcast_to(xs,(H,W)); ZZ=np.broadcast_to(zs[:,None],(H,W))
nz=smooth_noise(60)*0.6+smooth_noise(16)*0.4
# the hills east of the last streets
ne=smooth_noise(110)
east=(XX>BX1-3500+(nz-0.5)*3000)&(XX<BX1+4000+(ne-0.5)*2400)&(ZZ>BZ0-3200+(ne-0.5)*2000)&(ZZ<BZ1+3200+(ne-0.5)*2000)
droad=ndi.distance_transform_edt(~road)*R
# the airport (airport.json) is flat city land, whatever the coast data says
am=Image.new('L',(W,H),0)
ImageDraw.Draw(am).polygon([px(x,z) for x,z in json.load(open('/home/user/ssexx/public/world/airport.json'))['fence']],fill=1)
air=ndi.binary_dilation(np.array(am)>0,iterations=4)
must=((droad<320)&~sea)|east|air
dmust=ndi.distance_transform_edt(~must)*R
n1=smooth_noise(150); n2=smooth_noise(45); n3=smooth_noise(12)
# headlands where n1 is high, a ragged coast everywhere else
reach=80+4200*sstep(0.45,0.8,n1)+1500*sstep(0.35,0.85,n2)+350*n3
reach=reach*np.where(XX>BX1-1000,0.3,1.0)  # the hills are wide already
land=must|(dmust<reach)
land&=~(sea&~nearRoad)
land[:32]=land[-32:]=False; land[:,:32]=land[:,-32:]=False  # stay clear of the edge of the grid
# blocky: 100 m blocks, then straight-edged outlines
B=4; h2,w2=H//B,W//B
co=land[:h2*B,:w2*B].reshape(h2,B,w2,B).mean((1,3))>0.5
co=ndi.binary_closing(co,iterations=1); co=ndi.binary_opening(co,iterations=1)
lab,nl=ndi.label(co); sizes=ndi.sum(co,lab,range(1,nl+1)); co=lab==(1+int(np.argmax(sizes)))
# fill holes smaller than 0.25 km2 (big lakes stay as cut-outs)
hl,nh=ndi.label(~co); hs=ndi.sum(~co,hl,range(1,nh+1))
for k,sz in enumerate(hs,1):
    if sz<25 and not (hl==k)[0].any() and not (hl==k)[-1].any(): co[hl==k]=True
pad=np.pad(co.astype(float),1)
polys=[]
for c in measure.find_contours(pad,0.5):
    pts=[(X0+(p[1]-1+0.5)*B*R, Z0+(p[0]-1+0.5)*B*R) for p in c]
    if len(pts)>3: polys.append(Polygon(pts).buffer(0))
polys.sort(key=lambda p:-p.area)
shape=polys[0]
for p in polys[1:]:
    if shape.contains(p.representative_point()): shape=shape.difference(p)
shape=shape.simplify(85,preserve_topology=True)
if isinstance(shape,MultiPolygon): shape=max(shape.geoms,key=lambda p:p.area)
rings=[list(shape.exterior.coords)]+[list(i.coords) for i in shape.interiors if Polygon(i).area>250000]
print('rings',len(rings),'verts',sum(len(r) for r in rings),'area km2',shape.area/1e6)
# back onto the 25 m raster for the 3D world
mk=Image.new('L',(W,H),0); md=ImageDraw.Draw(mk)
md.polygon([px(x,z) for x,z in rings[0]],fill=1)
for r in rings[1:]: md.polygon([px(x,z) for x,z in r],fill=0)
land25=np.array(mk)>0
print('roads outside', (road&~land25).sum(), 'of', road.sum())
mount=land25&(east|(droad>900))
v=np.where(land25,np.where(mount,2,0),1).astype(np.uint8)
v[(lake|sea)&~nearRoad]=1  # the real bay shore and lakes stay exact
v[nearRoad|air]=0
print('water',(v==1).mean(),'mount',(v==2).mean())
Image.fromarray(v*100).resize((W//4,H//4)).save('prev2.png')
Image.fromarray(v*127).save('/home/user/ssexx/public/world/edge.png',optimize=True)
json.dump({'rings':[[round(c,1) for p in r for c in p] for r in rings]},open('/home/user/ssexx/public/world/coast.json','w'),separators=(',',':'))
