#!/usr/bin/env python3
"""Rewrite runtime-manifest.json sizes/hashes for the current runtime files.

Run only after intentionally accepting a new version. qa/ and repository
metadata are not runtime files. Python 3 stdlib only.
version, revision and source_commit are copied from build-info.json (the single
source of the release identifier); the free-text layout line is kept unless
--layout is given.
Usage (from the repository root): python3 qa/regenerate-manifest.py [--layout=TEXT]
"""
import hashlib
import json
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parent.parent
# Explicit allowlist: regeneration updates hashes for known runtime files; it does not
# discover new imports. Add each intentionally shipped dependency before regenerating.
RUNTIME = [
    'assets/polar-portrait.webp', 'assets/pudding-portrait.webp',
    'assets/polar-portrait.png', 'assets/pudding-portrait.png', 'assets/hit-star.png',
    'assets/brand/apple-touch-icon.png', 'assets/brand/brand-mark.png', 'assets/brand/icon-16.png',
    'assets/brand/icon-192.png', 'assets/brand/icon-32.png', 'assets/brand/og-image.jpg',
    'ally-visuals.js', 'audio.js', 'boss-visuals.js', 'build-info.json', 'camera.js', 'characters.js', 'choice-timer.js', 'core.js',
    'crowd.js', 'dialogs.js', 'effects.js', 'enemy-visuals.js', 'garden-prop-data.js', 'garden-props.js', 'hud.js', 'index.html', 'input-controller.js', 'keyboard.js', 'lighting.js', 'loading.js', 'loot-art.js', 'loot-reward-detail.js', 'loot-weapon-detail.js', 'main.js',
    'maps.js', 'music.js', 'paused-render.js', 'pickup.js', 'render-sync.js', 'settings-store.js', 'shader-warmup.js', 'shot-visuals.js', 'style.css', 'touch-visuals.js', 'ui.js',
    'vendor/THREE-LICENSE.txt', 'vendor/three.core.js', 'vendor/three.module.js',
    'weapon-visuals.js', 'weapons.js', 'webgl-recovery.js',
]

manifest_path = ROOT / 'runtime-manifest.json'
manifest = json.loads(manifest_path.read_text())
info = json.loads((ROOT / 'build-info.json').read_text())
manifest['version'] = info['version']
manifest['revision'] = info['revision']
manifest['source_commit'] = info['source_commit']
layout = next((a[len('--layout='):] for a in sys.argv[1:] if a.startswith('--layout=')), None)
if layout is not None:
    manifest['layout'] = layout
files = []
for name in RUNTIME:
    data = (ROOT / name).read_bytes()
    files.append({'path': name, 'bytes': len(data), 'sha256': hashlib.sha256(data).hexdigest()})
manifest['files'] = files
manifest_path.write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + '\n')
print(f'Wrote {len(files)} runtime entries for {manifest["version"]} / {manifest["revision"]}.')
