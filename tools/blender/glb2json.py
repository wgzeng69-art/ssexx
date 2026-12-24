"""Convert .glb files to self-contained glTF JSON (.json) so static hosts that only serve JSON can carry them."""
import base64, json, struct, sys, pathlib
for p in map(pathlib.Path, sys.argv[1:]):
    b = p.read_bytes(); off = 12; js = bin_ = None
    while off < len(b):
        ln, kind = struct.unpack_from('<II', b, off); chunk = b[off + 8: off + 8 + ln]; off += 8 + ln
        if kind == 0x4E4F534A: js = json.loads(chunk)
        elif kind == 0x004E4942: bin_ = chunk
    js['buffers'][0]['uri'] = 'data:application/octet-stream;base64,' + base64.b64encode(bin_).decode()
    p.with_suffix('.json').write_text(json.dumps(js, separators=(',', ':')))
