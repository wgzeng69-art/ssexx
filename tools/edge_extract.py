import osmium, json, sys
S,W,N,E = 14.30, 120.70, 15.00, 121.45
def inb(lat,lon): return S<=lat<=N and W<=lon<=E
class H(osmium.SimpleHandler):
    def __init__(s): super().__init__(); s.coast=[]; s.water=[]
    def way(s,w):
        if w.tags.get('natural')=='coastline':
            try: p=[(n.lat,n.lon) for n in w.nodes]
            except osmium.InvalidLocationError: return
            if any(inb(a,b) for a,b in p): s.coast.append(p)
    def area(s,a):
        t=a.tags
        if not (t.get('natural')=='water' or t.get('landuse') in ('reservoir','basin') or t.get('water')): return
        try:
            for o in a.outer_rings():
                p=[(n.lat,n.lon) for n in o]
                if not any(inb(x,y) for x,y in p[::max(1,len(p)//50)]+[p[0]]): 
                    # big polygon may still overlap: check bbox
                    la=[x for x,y in p]; lo=[y for x,y in p]
                    if max(la)<S or min(la)>N or max(lo)<W or min(lo)>E: continue
                inner=[[(n.lat,n.lon) for n in r] for r in a.inner_rings(o)]
                s.water.append({'k':t.get('water') or t.get('natural') or t.get('landuse'),'n':t.get('name',''),'o':p,'i':inner})
        except Exception as e: pass
h=H(); h.apply_file(sys.argv[1], locations=True, idx='flex_mem')
json.dump({'coast':h.coast,'water':h.water},open('edge_raw.json','w'))
print(len(h.coast),len(h.water))
