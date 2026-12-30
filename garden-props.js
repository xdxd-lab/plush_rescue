const specs = Object.freeze({
  stone: { roughness: .85 },
  candy: { roughness: .53, side: 'double' },
  wood: { roughness: .84, side: 'double' },
  balloon: { roughness: .72, side: 'double' },
  pot: { roughness: .7, side: 'double' },
  paint: { roughness: .78, side: 'double' },
  tin: { roughness: .55, side: 'double' },
  cloth: { roughness: .9, side: 'double' },
  // Lamp beads match the procedural carousel bulbs' warm glow.
  glow: { roughness: .5, emissive: '#ffb84c', emissiveIntensity: 2 },
});

const srgb = Array.from({ length: 256 }, (_, byte) => {
  const x = byte / 255; return x <= .04045 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4;
});

function bytes(text) { return Uint8Array.from(atob(text), x => x.charCodeAt(0)); }
function int16(text, signed) {
  const buf = bytes(text);
  const view = new DataView(buf.buffer);
  return (signed ? Int16Array : Uint16Array).from({ length: buf.byteLength / 2 },
    (_, i) => signed ? view.getInt16(i * 2, true) : view.getUint16(i * 2, true));
}

const batches = new WeakMap();
// Registers placements only; gardenParts builds the meshes once their data arrives.
export function mountGardenProps(THREE, into, placements) {
  // maps.js owns the group and disposes all children. No async callback
  // retains a map, and collision shapes have already been built.
  const counts = {};
  batches.set(into, {THREE, placements, counts});
  return counts;
}

/**
 * Build static instances one part at a time, separate from world physics. At
 * most one draw call per model part; no new requests, textures, decoders or
 * animation. buildMap owns disposal, including the shared batches built here.
 */
export function* gardenParts(into, gardenPropData) {
  const batch = batches.get(into);
  if (!batch) return;
  batches.delete(into);
  const {THREE, placements, counts} = batch;
  const dummy = new THREE.Object3D();
  for (const [id, parts] of Object.entries(gardenPropData)) {
    const chosen = placements.filter(entry => entry[0] === id);
    if (!chosen.length) continue;
    for (let part = 0; part < parts.length; part++) {
      const data = parts[part];
      const pos = Float32Array.from(int16(data.p, true), x => x * data.scale);
      const norm = Float32Array.from(new Int8Array(bytes(data.n).buffer), x => x / 127);
      const rgb = Float32Array.from(bytes(data.c), x => srgb[x]);
      const indices = int16(data.i, false);
      const geometry = new THREE.BufferGeometry()
        .setAttribute('position', new THREE.BufferAttribute(pos, 3))
        .setAttribute('normal', new THREE.BufferAttribute(norm, 3))
        .setAttribute('color', new THREE.BufferAttribute(rgb, 3))
        .setIndex(new THREE.BufferAttribute(indices, 1));
      geometry.computeBoundingSphere();
      const spec = specs[data.mat];
      const material = new THREE.MeshStandardMaterial({ vertexColors: true,
        roughness: spec.roughness, metalness: 0,
        ...(spec.emissive ? { emissive: spec.emissive, emissiveIntensity: spec.emissiveIntensity } : {}),
        side: spec.side === 'double' ? THREE.DoubleSide : THREE.FrontSide });
      const asset = new THREE.InstancedMesh(geometry, material, chosen.length);
      asset.name = 'garden-prop:' + id + '/' + part;
      asset.userData.gardenProp = id;
      for (let i = 0; i < chosen.length; i++) {
        const [, x, y, z, s, yaw] = chosen[i];
        dummy.position.set(x, y, z); dummy.scale.setScalar(s);
        dummy.rotation.set(0, yaw, 0); dummy.updateMatrix();
        asset.setMatrixAt(i, dummy.matrix);
      }
      asset.instanceMatrix.needsUpdate = true;
      asset.castShadow = false; // scenery must not obscure game actors or drops
      asset.receiveShadow = id !== 'balloon';
      asset.computeBoundingSphere();
      into.add(asset);
      yield asset;
    }
    counts[id] = chosen.length;
  }
}

/**
 * Bring the parts in without a hitch: one part per call, hidden until both its
 * opaque and its fading shader are compiled, then all of them fade in together.
 * compile(mesh) may return a promise, and may throw or reject (a lost context):
 * the scenery then still appears. cancel() when the map goes away, so that a late
 * completion never compiles a disposed map. advance(now) returns 'idle' (nothing
 * to redraw), 'drawn' or 'done'.
 */
export function stageGardenParts(parts, compile) {
  const meshes = [];
  let waiting = 0, start = null, live = true;
  return {
    cancel() { live = false; },
    advance(now) {
      if (start === null) {
        const item = parts.next();
        if (!item.done) {
          const mesh = item.value, m = mesh.material;
          meshes.push(mesh);
          mesh.visible = false;
          waiting++;
          const fading = () => {
            if (live) { m.transparent = true; m.depthWrite = false; m.opacity = 0; m.needsUpdate = true; }
            return live;
          };
          // Compile now, but turn a synchronous throw into a rejection.
          new Promise(resolve => resolve(compile(mesh))).then(() => fading() && compile(mesh))
            .catch(error => { console.warn('Scenery warm-up failed', error); fading(); }).finally(() => waiting--);
          return 'idle';
        }
        if (waiting) return 'idle';
        start = now;
        for (const mesh of meshes) mesh.visible = true;
      }
      const opacity = Math.min(1, (now - start) / 400);
      for (const {material: m} of meshes) {
        m.opacity = opacity;
        if (opacity === 1) { m.transparent = false; m.depthWrite = true; m.needsUpdate = true; }
      }
      return opacity === 1 ? 'done' : 'drawn';
    }
  };
}
