# Effekseer sample effects (.efkpkg, CC0) -> plain files the page can load.
#   python3 -I tools/efk_pack.py <effekseer-sample-effects> <effekseer-webgl 1.70 build> <out dir> name=Author/Effect ...
import sys, json, zipfile, shutil, os
samples, runtime, out, picks = sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4:]
os.makedirs(out, exist_ok=True)
for f in ('effekseer.min.js', 'effekseer.wasm'): shutil.copy(os.path.join(runtime, f), out)
total = 0
index = {}
for pick in picks:
    name, src = pick.split('=')
    z = zipfile.ZipFile(os.path.join(samples, 'effects', src + '.efkpkg'))
    files = json.loads(z.read('metafile.json'))['files']
    # the compiled effect asks for its files by their ids in the package, so save them
    # under those ids, with the extension the loader goes by
    for key, f in files.items():
        if f['type'] == 'Sound': continue
        ext = os.path.splitext(f['relative_path'])[1].lower()
        assert ext in ('', '.efkproj', '.efkefc', '.png', '.efkmodel', '.efkmat', '.efkcurve'), ext
        name_out = 'effect.bin' if f['type'] == 'Effect' else key + ('.png' if ext == '.png' else '.bin')
        assert key.replace('-', '').isalnum(), key
        dest = os.path.join(out, name, name_out)
        os.makedirs(os.path.dirname(dest), exist_ok=True)
        data = z.read(key); open(dest, 'wb').write(data); total += len(data)
        if f['type'] != 'Effect': index.setdefault(name, {})[key] = name_out
    kinds = sorted({f['type'] for f in files.values()})
    print(f'{name:12} {src:34} {kinds}')
json.dump(index, open(os.path.join(out, 'files.json'), 'w'), separators=(',', ':'))
print(f'{len(picks)} effects, {total // 1024} KB')
