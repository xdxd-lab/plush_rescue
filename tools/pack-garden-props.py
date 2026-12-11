#!/usr/bin/env python3
"""Build garden-prop-data.js: inline indexed meshes for the static scenery props.

Run outside the browser:
  python3 tools/pack-garden-props.py OUTPUT.js PROPS_DIRECTORY PREVIOUS_DATA.js

Dependencies: Python 3 standard library only (no Draco, NumPy or Pillow).

PROPS_DIRECTORY is plush_rescue/props in the project's own 3D_Assets repository
(xdxd-lab/3D_Assets, commit e2276c7). Three uncompressed, original GLB files
are read from these exact version directories:
  midway-spiral-lollipop/standard-poly/midway-spiral-lollipop__Dot-3__20261207-042213__v01/
  midway-sky-balloon/standard-poly/midway-sky-balloon__Dot-2__20261207-061125__v01/
  greenhouse-workbench-pot/standard-poly/greenhouse-workbench-pot__Dot-1__20261204-193004__v01/

The street lamp is still the 3DGarden Vintage Street Light. Its packed entry is
copied unchanged from PREVIOUS_DATA.js (normally the current garden-prop-data.js),
which an earlier revision of this script built from the Draco download; the
copy is checked against a fixed SHA-256 so it cannot drift silently.

Each own asset becomes one part (one draw call): every primitive's solid
baseColorFactor is baked into vertex colours, so per-material differences such
as the lollipop's clearcoat are not carried over. maps.js placements are not
changed; a uniform scale per asset matches the previous model's height instead.
"""
import array
import base64
import hashlib
import json
import math
from pathlib import Path
import struct
import sys

ASSETS = {
    # id: (GLB inside PROPS_DIRECTORY, height in prop units, material key)
    # Heights equal the replaced 3DGarden meshes, so maps.js scales still fit.
    'plant': ('greenhouse-workbench-pot/standard-poly/greenhouse-workbench-pot__Dot-1__20261204-193004__v01/greenhouse-workbench-pot.glb', .635, 'pot'),
    'spiral': ('midway-spiral-lollipop/standard-poly/midway-spiral-lollipop__Dot-3__20261207-042213__v01/midway-spiral-lollipop.glb', .88, 'candy'),
    'balloon': ('midway-sky-balloon/standard-poly/midway-sky-balloon__Dot-2__20261207-061125__v01/midway-sky-balloon.glb', 5.918, 'balloon'),
}
LAMP_SHA256 = '2d772d26d9a5ae1b0b54b8487c2c51ffcc979805995b3bd3b8ad14f62b20a81d'


def parse_glb(data):
    magic, version, end, n, fmt = struct.unpack_from('<4sIIII', data)
    assert (magic, version, end, fmt) == (b'glTF', 2, len(data), 0x4E4F534A)
    doc = json.loads(data[20:20+n])
    size, typ = struct.unpack_from('<II', data, 20+n)
    assert typ == 0x004E4942 and 28+n+size == len(data)
    buf = data[28+n:]
    assert not set(doc.get('extensionsRequired', []))

    def read(index, comps):
        a = doc['accessors'][index]
        v = doc['bufferViews'][a['bufferView']]
        assert v['buffer'] == 0 and not a.get('sparse')
        fmt, width = {5126: ('f', 4), 5125: ('I', 4), 5123: ('H', 2)}[a['componentType']]
        stride = v.get('byteStride', width * comps)
        start = v.get('byteOffset', 0) + a.get('byteOffset', 0)
        assert start + stride * (a['count'] - 1) + width * comps <= v.get('byteOffset', 0) + v['byteLength'] <= len(buf)
        out = [struct.unpack_from('<' + fmt * comps, buf, start + i * stride) for i in range(a['count'])]
        return out if comps > 1 else [x[0] for x in out]

    # Every node must be untransformed, so mesh-local equals asset space.
    for node in doc['nodes']:
        assert not {'matrix', 'translation', 'rotation', 'scale'} & set(node), node.get('name')
    used = [node['mesh'] for node in doc['nodes'] if 'mesh' in node]
    assert sorted(used) == list(range(len(doc['meshes'])))
    for mesh in used:
        for prim in doc['meshes'][mesh]['primitives']:
            assert prim.get('mode', 4) == 4 and 'TEXCOORD_0' not in prim['attributes']
            pbr = doc['materials'][prim['material']]['pbrMetallicRoughness']
            assert 'baseColorTexture' not in pbr
            p = read(prim['attributes']['POSITION'], 3)
            n = read(prim['attributes']['NORMAL'], 3)
            ids = read(prim['indices'], 1)
            assert len(ids) % 3 == 0 and max(ids) < len(p)
            yield p, n, ids, pbr['baseColorFactor'][:3]


def srgb_byte(linear):
    x = min(max(linear, 0.), 1.)
    x = 12.92 * x if x <= .0031308 else 1.055 * x ** (1 / 2.4) - .055
    return round(x * 255)


def encode(values, code):
    return base64.b64encode(array.array(code, values).tobytes()).decode('ascii')


def build(glb, height, material):
    pos, nor, col, ids = [], [], [], []
    for p, n, i, rgb in parse_glb(glb):
        ids += [len(pos) + k for k in i]
        pos += p; nor += n; col += [tuple(srgb_byte(c) for c in rgb)] * len(p)
    assert len(pos) < 65536
    low = min(y for _, y, _ in pos)
    assert abs(low) < 1e-4, 'asset origin must sit at its base'
    factor = height / max(y for _, y, _ in pos)
    pos = [[c * factor for c in v] for v in pos]
    extent = max(abs(c) for v in pos for c in v) / 32767
    assert array.array('h').itemsize == 2 and array.array('H').itemsize == 2
    return {
        'scale': round(extent, 12),
        'p': encode([round(c / extent) for v in pos for c in v], 'h'),
        'n': encode([round(min(max(c, -1.), 1.) * 127) for v in nor for c in v], 'b'),
        'c': encode([c for v in col for c in v], 'B'),
        'i': encode(ids, 'H'), 'mat': material,
    }


def run(out, folder, previous):
    assert sys.byteorder == 'little'
    text = Path(previous).read_text()
    lamp = json.loads(text[text.index('=') + 1:].strip().rstrip(';'))['lamp']
    lamp_json = json.dumps(lamp, separators=(',', ':'))
    assert hashlib.sha256(lamp_json.encode()).hexdigest() == LAMP_SHA256, 'lamp entry changed'
    result = {'lamp': lamp}
    for name, (glb, height, material) in ASSETS.items():
        result[name] = [build((Path(folder) / glb).read_bytes(), height, material)]
    out = Path(out)
    out.write_text('// Street lamp: 3DGarden; plant, spiral and balloon: original project assets.'
                   ' See docs/garden-props.md.\nexport const gardenPropData = '
                   + json.dumps(result, separators=(',', ':')) + ';\n')
    print(out.name, out.stat().st_size, 'bytes')


if __name__ == '__main__':
    if len(sys.argv) != 4:
        sys.exit(f'Usage: {sys.argv[0]} OUTPUT.js PROPS_DIRECTORY PREVIOUS_DATA.js')
    run(*sys.argv[1:])
