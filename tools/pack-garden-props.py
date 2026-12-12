#!/usr/bin/env python3
"""Build garden-prop-data.js: inline indexed meshes for the static scenery props.

Run outside the browser:
  python3 tools/pack-garden-props.py OUTPUT.js ASSET_ROOT PREVIOUS_DATA.js

Dependencies: Python 3 standard library only (no Draco, NumPy or Pillow).

ASSET_ROOT is the plush_rescue folder of the project's own 3D_Assets repository
(xdxd-lab/3D_Assets, commit bb856e3). Uncompressed, original GLB files are read
from the exact version directories listed in ASSETS below.

The street lamp is still the 3DGarden Vintage Street Light. Its packed entry is
copied unchanged from PREVIOUS_DATA.js (normally the current garden-prop-data.js),
which an earlier revision of this script built from the Draco download; the
copy is checked against a fixed SHA-256 so it cannot drift silently.

Node transforms are applied, so every asset is packed in its own model space.
Solid baseColorFactor values are baked into vertex colours, so each asset is
one part (one draw call). Clearly emissive primitives, such as the carousel canopy's
lamp beads, become one extra part with the shared 'glow' material; other
per-material effects such as clearcoat are not carried over. Height None keeps
the asset's metre units (hanging assets must keep them); a number rescales it uniformly to that height.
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
    # id: (GLB inside ASSET_ROOT, height in prop units or None, material key)
    # PR16 heights equal the replaced 3DGarden meshes, so maps.js scales still fit.
    'plant': ('props/greenhouse-workbench-pot/standard-poly/greenhouse-workbench-pot__Dot-1__20261204-193004__v01/greenhouse-workbench-pot.glb', .635, 'pot'),
    'spiral': ('props/midway-spiral-lollipop/standard-poly/midway-spiral-lollipop__Dot-3__20261207-042213__v01/midway-spiral-lollipop.glb', .88, 'candy'),
    'balloon': ('props/midway-sky-balloon/standard-poly/midway-sky-balloon__Dot-2__20261207-061125__v01/midway-sky-balloon.glb', 5.918, 'balloon'),
    'kiosk': ('environments/midway-ticket-kiosk/standard-poly/midway-ticket-kiosk__Dot-2__20261207-021403__v01/midway-ticket-kiosk.glb', None, 'paint'),
    'canopy': ('environments/midway-carousel-canopy/standard-poly/midway-carousel-canopy__Dot-3__20261207-082203__v01/midway-carousel-canopy.glb', None, 'paint'),
    'rack': ('environments/courtyard-market-rack/standard-poly/courtyard-market-rack__Dot-3__20261207-022148__v01/courtyard-market-rack.glb', None, 'paint'),
    'can': ('props/greenhouse-watering-can/standard-poly/greenhouse-watering-can__Dot-3__20261207-012000__v01/greenhouse-watering-can.glb', None, 'tin'),
    'worktable': ('environments/greenhouse-worktable/standard-poly/greenhouse-worktable__Dot-3__20261207-025129__v01/greenhouse-worktable.glb', None, 'paint'),
    'pennant': ('environments/courtyard-pennant-line/standard-poly/courtyard-pennant-line__Dot-2__20261207-051133__v01/courtyard-pennant-line.glb', None, 'cloth'),
    'crate': ('props/courtyard-shipping-crate/standard-poly/courtyard-shipping-crate__Dot-2__20261207-024402__v01/courtyard-shipping-crate.glb', None, 'wood'),
    'cart': ('props/midway-confection-cart/standard-poly/midway-confection-cart__Dot-2__20261207-071225__v01/midway-confection-cart.glb', None, 'paint'),
}
# Hanging assets have their origin at the left suspension point, not at a base.
HANGING = {'pennant'}
LAMP_SHA256 = '2d772d26d9a5ae1b0b54b8487c2c51ffcc979805995b3bd3b8ad14f62b20a81d'


# Emissive factors below this (e.g. the kiosk's faint base tint) stay unlit.
GLOW = .5
IDENTITY = (1., 0., 0., 0., 0., 1., 0., 0., 0., 0., 1., 0., 0., 0., 0., 1.)


def node_matrix(node):
    """Column-major 4x4 local matrix of a glTF node."""
    if 'matrix' in node:
        return tuple(node['matrix'])
    tx, ty, tz = node.get('translation', (0, 0, 0))
    x, y, z, w = node.get('rotation', (0, 0, 0, 1))
    sx, sy, sz = node.get('scale', (1, 1, 1))
    if (tx, ty, tz, x, y, z, w, sx, sy, sz) == (0, 0, 0, 0, 0, 0, 1, 1, 1, 1):
        return IDENTITY
    return ((1 - 2 * (y * y + z * z)) * sx, 2 * (x * y + z * w) * sx, 2 * (x * z - y * w) * sx, 0.,
            2 * (x * y - z * w) * sy, (1 - 2 * (x * x + z * z)) * sy, 2 * (y * z + x * w) * sy, 0.,
            2 * (x * z + y * w) * sz, 2 * (y * z - x * w) * sz, (1 - 2 * (x * x + y * y)) * sz, 0.,
            tx, ty, tz, 1.)


def multiply(a, b):
    if a == IDENTITY:
        return b
    if b == IDENTITY:
        return a
    return tuple(sum(a[r + 4 * k] * b[k + 4 * c] for k in range(4)) for c in range(4) for r in range(4))


def transform(m, positions, normals, indices):
    """Apply a node matrix; normals use the inverse transpose and are renormalised."""
    if m == IDENTITY:
        return positions, normals, indices
    a = ((m[0], m[4], m[8]), (m[1], m[5], m[9]), (m[2], m[6], m[10]))
    det = (a[0][0] * (a[1][1] * a[2][2] - a[1][2] * a[2][1]) - a[0][1] * (a[1][0] * a[2][2] - a[1][2] * a[2][0])
           + a[0][2] * (a[1][0] * a[2][1] - a[1][1] * a[2][0]))
    assert abs(det) > 1e-12
    inv_t = [[(a[(r + 1) % 3][(c + 1) % 3] * a[(r + 2) % 3][(c + 2) % 3]
               - a[(r + 1) % 3][(c + 2) % 3] * a[(r + 2) % 3][(c + 1) % 3]) / det for c in range(3)] for r in range(3)]
    pos = [tuple(m[r] * x + m[4 + r] * y + m[8 + r] * z + m[12 + r] for r in range(3)) for x, y, z in positions]
    nor = []
    for v in normals:
        w = [sum(inv_t[r][k] * v[k] for k in range(3)) for r in range(3)]
        length = math.sqrt(sum(c * c for c in w)) or 1.
        nor.append(tuple(c / length for c in w))
    if det < 0:  # mirrored node: keep front faces facing out
        indices = [indices[k + o] for k in range(0, len(indices), 3) for o in (0, 2, 1)]
    return pos, nor, indices


def parse_glb(data):
    """Yield (positions, normals, indices, linear base colour, emissive) per primitive."""
    magic, version, end, n, fmt = struct.unpack_from('<4sIIII', data)
    assert (magic, version, end, fmt) == (b'glTF', 2, len(data), 0x4E4F534A)
    doc = json.loads(data[20:20+n])
    size, typ = struct.unpack_from('<II', data, 20+n)
    assert typ == 0x004E4942 and 28+n+size == len(data)
    buf = data[28+n:]
    assert not set(doc.get('extensionsRequired', []))
    assert not doc.get('animations') and not doc.get('skins')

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

    used = []

    def walk(index, parent):
        node = doc['nodes'][index]
        world = multiply(parent, node_matrix(node))
        if 'mesh' in node:
            used.append(node['mesh'])
            for prim in doc['meshes'][node['mesh']]['primitives']:
                # UVs are ignored: no asset here carries an image texture.
                assert prim.get('mode', 4) == 4 and 'targets' not in prim
                material = doc['materials'][prim['material']]
                pbr = material['pbrMetallicRoughness']
                assert 'baseColorTexture' not in pbr and material.get('alphaMode', 'OPAQUE') == 'OPAQUE'
                p, nn, ids = transform(world, read(prim['attributes']['POSITION'], 3),
                                       read(prim['attributes']['NORMAL'], 3), read(prim['indices'], 1))
                assert len(ids) % 3 == 0 and max(ids) < len(p)
                yield p, nn, ids, pbr['baseColorFactor'][:3], material.get('emissiveFactor', (0, 0, 0))
        for child in node.get('children', ()):
            yield from walk(child, world)

    for root in doc['scenes'][doc.get('scene', 0)]['nodes']:
        yield from walk(root, IDENTITY)
    assert sorted(used) == list(range(len(doc['meshes'])))


def srgb_byte(linear):
    x = min(max(linear, 0.), 1.)
    x = 12.92 * x if x <= .0031308 else 1.055 * x ** (1 / 2.4) - .055
    return round(x * 255)


def encode(values, code):
    return base64.b64encode(array.array(code, values).tobytes()).decode('ascii')


def pack(pos, nor, col, ids, factor, material):
    assert len(pos) < 65536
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


def build(glb, height, material, hanging=False):
    groups = {material: ([], [], [], []), 'glow': ([], [], [], [])}
    for p, n, i, rgb, emissive in parse_glb(glb):
        pos, nor, col, ids = groups['glow' if max(emissive) >= GLOW else material]
        ids += [len(pos) + k for k in i]
        pos += p; nor += n; col += [tuple(srgb_byte(c) for c in rgb)] * len(p)
    every = [v for g in groups.values() for v in g[0]]
    low = min(y for _, y, _ in every)
    assert hanging or abs(low) < 1e-4, 'asset origin must sit at its base'
    assert height is None or not hanging
    factor = 1. if height is None else height / max(y for _, y, _ in every)
    return [pack(*groups[key], factor, key) for key in (material, 'glow') if groups[key][0]]


def run(out, folder, previous):
    assert sys.byteorder == 'little'
    text = Path(previous).read_text()
    lamp = json.loads(text[text.index('=') + 1:].strip().rstrip(';'))['lamp']
    lamp_json = json.dumps(lamp, separators=(',', ':'))
    assert hashlib.sha256(lamp_json.encode()).hexdigest() == LAMP_SHA256, 'lamp entry changed'
    result = {'lamp': lamp}
    for name, (glb, height, material) in ASSETS.items():
        result[name] = build((Path(folder) / glb).read_bytes(), height, material, name in HANGING)
    out = Path(out)
    out.write_text('// Street lamp: 3DGarden; every other prop: original project assets.'
                   ' See docs/garden-props.md.\nexport const gardenPropData = '
                   + json.dumps(result, separators=(',', ':')) + ';\n')
    print(out.name, out.stat().st_size, 'bytes')


if __name__ == '__main__':
    if len(sys.argv) != 4:
        sys.exit(f'Usage: {sys.argv[0]} OUTPUT.js ASSET_ROOT PREVIOUS_DATA.js')
    run(*sys.argv[1:])
