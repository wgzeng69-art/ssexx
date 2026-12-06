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
from PIL import ImageFilter
rng=np.random.default_rng(7)
def smooth_noise(cell):
    a=rng.random((H//cell+3,W//cell+3))
    im=Image.fromarray((a*255).astype(np.uint8)).resize(((W//cell+3)*cell,(H//cell+3)*cell),Image.BICUBIC)
    return np.array(im)[:H,:W]/255.0
nz=smooth_noise(60)*0.6+smooth_noise(16)*0.4
base=dilate(road,int(500/R))
bl=np.array(Image.fromarray((base*255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(26)))/255.0
island=(bl+(nz-0.5)*0.9)>0.35
island|=dilate(road,int(250/R))
# keep only the land joined to the streets (no stray islets)
keep=np.zeros_like(island); js,is_=np.nonzero(road)
q=deque(zip(js.tolist(),is_.tolist()))
for j,i in q: keep[j,i]=True
while q:
    j,i=q.popleft()
    for dj,di in ((1,0),(-1,0),(0,1),(0,-1)):
        a,b=j+dj,i+di
        if 0<=a<H and 0<=b<W and island[a,b] and not keep[a,b]: keep[a,b]=True; q.append((a,b))
island=keep
xs=X0+np.arange(W)*R; zs=Z0+np.arange(H)*R
XX=np.broadcast_to(xs,(H,W)); ZZ=np.broadcast_to(zs[:,None],(H,W))
east=(XX>BX1-3500+(nz-0.5)*3000)&(XX<BX1+4300+(nz-0.5)*1500)&(ZZ>BZ0-3000+(nz-0.5)*1500)&(ZZ<BZ1+3000+(nz-0.5)*1500)
# value: 0 city land, 1 water, 2 mountain land
v=np.where(island,0,np.where(east,2,1)).astype(np.uint8)
v[(sea|lake)]=1
v[nearRoad]=0  # streets never under water (bridges excepted)
print('water',(v==1).mean(),'mount',(v==2).mean())
Image.fromarray(v*100).save('edge_preview.png')
Image.fromarray(v*127).save('/home/user/ssexx/public/world/edge.png',optimize=True)
json.dump({'x0':X0,'z0':Z0,'r':R,'w':W,'h':H},open('edge_meta.json','w'))
print(X0,Z0,R,W,H)
