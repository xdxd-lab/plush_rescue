// World-space plush parts share geometry/materials, but each batch owns only its
// instance buffer. Capacity follows actual demand instead of the global maximum.
export function createCrowd(THREE, scene, limits) {
  const maxInstances = (limits.enemies + limits.rescued) * 16;
  if (!Number.isSafeInteger(maxInstances) || maxInstances < 0) {
    throw new RangeError('Crowd limits must give a nonnegative integer capacity.');
  }

  const batches = new Map();
  // Object3D topology changes are rare; animate and visibility changes are not.
  // Keep preorder descriptors and invalidate them on Three's child events.
  // Removed roots are released each sync, so this does not retain discarded pools.
  const roots = new Map();
  let generation = 0;
  let disposed = false;
  let instances = 0, capacity = 0, visibleBatches = 0, uploadBytes = 0;

  function keyFor(part) {
    const material = Array.isArray(part.material)
      ? part.material.map(m => m.uuid).join(',') : part.material.uuid;
    return `${part.geometry.uuid}:${material}`;
  }

  function ensureCapacity(batch) {
    if (batch.mesh && batch.mesh.instanceMatrix.count >= batch.count) return;
    let next = batch.mesh ? batch.mesh.instanceMatrix.count : Math.min(8, maxInstances);
    while (next < batch.count) next = Math.min(maxInstances, next * 2);

    const previous = batch.mesh;
    const mesh = new THREE.InstancedMesh(batch.geometry, batch.material, next);
    mesh.name = 'Plush crowd batch';
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false;
    mesh.receiveShadow = true;
    // Three cannot resize an uploaded BufferAttribute. Replacing the mesh and
    // disposing it releases the old instance buffer and vertex bindings, while
    // preserving geometry/material assets shared with other batches and pools.
    if (previous) {
      capacity -= previous.instanceMatrix.count;
      scene.remove(previous);
      previous.dispose();
    }
    batch.mesh = mesh;
    capacity += next;
    scene.add(mesh);
  }

  function release(record) {
    for (const {part} of record.parts) {
      part.removeEventListener('childadded', record.invalidate);
      part.removeEventListener('childremoved', record.invalidate);
    }
  }

  function descriptors(root) {
    let record = roots.get(root);
    if (!record) {
      record = {parts: [], dirty: true, generation: 0};
      record.invalidate = () => { record.dirty = true; };
      roots.set(root, record);
    }
    record.generation = generation;
    if (!record.dirty) {
      // Also accept direct edits/reordering of Object3D.children, which do not
      // dispatch Three's child events. Reference checks need no UUID strings,
      // recursive traversal, or allocations on an unchanged frame.
      for (const descriptor of record.parts) {
        const children = descriptor.part.children, previous = descriptor.children;
        if (children.length !== previous.length) { record.dirty = true; break; }
        for (let i = 0; i < children.length; i++) {
          if (children[i] !== previous[i]) { record.dirty = true; break; }
        }
        if (record.dirty) break;
      }
      if (!record.dirty) return record.parts;
    }
    release(record);
    record.parts.length = 0;
    function visit(part) {
      const descriptor = {part, children: part.children.slice(), end: 0, geometry: null, geometryUUID: null,
        material: null, materialUUID: null, members: null, batch: null, parent: null, local: null};
      record.parts.push(descriptor);
      part.addEventListener('childadded', record.invalidate);
      part.addEventListener('childremoved', record.invalidate);
      for (const child of part.children) visit(child);
      descriptor.end = record.parts.length;
    }
    visit(root);
    record.dirty = false;
    return record.parts;
  }

  function resolveBatch(descriptor) {
    const part = descriptor.part, geometry = part.geometry, material = part.material;
    let changed = descriptor.geometry !== geometry || descriptor.geometryUUID !== geometry.uuid ||
      descriptor.material !== material;
    if (Array.isArray(material)) {
      const members = descriptor.members;
      if (!members || members.length !== material.length * 2) changed = true;
      else for (let i = 0; i < material.length; i++) {
        if (members[i * 2] !== material[i] || members[i * 2 + 1] !== material[i].uuid) {
          changed = true;
          break;
        }
      }
    } else if (descriptor.materialUUID !== material.uuid) changed = true;
    let batch = descriptor.batch;
    if (changed || !batch) {
      const key = keyFor(part);
      batch = batches.get(key);
      if (!batch) {
        batch = {geometry, material, mesh: null, draws: [], count: 0, castShadow: false, enemyCount: 0, enemyShadow: false};
        batches.set(key, batch);
      }
      descriptor.geometry = geometry;
      descriptor.geometryUUID = geometry.uuid;
      descriptor.material = material;
      descriptor.materialUUID = Array.isArray(material) ? null : material.uuid;
      descriptor.members = Array.isArray(material) ? material.flatMap(m => [m, m.uuid]) : null;
      descriptor.batch = batch;
    }
    return batch;
  }

  function enqueue(batch, draw) {
    if (batch.count >= maxInstances) {
      throw new RangeError(`Crowd batch exceeds its ${maxInstances}-instance limit.`);
    }
    batch.draws[batch.count++] = draw;
    batch.castShadow ||= draw.part.castShadow;
  }

  // Detached enemies always come first. Their outfits, part visibility and
  // shadow flags are fixed. Only the uploaded instances consume leaf world
  // transforms, so their detached source meshes need no matrixWorld writes.
  // Reuse batch prefixes while the same models appear in the same order.
  // Rescues and allies append independently.
  const enemyRoots = [], joints = [];
  function syncEnemies(enemies) {
    let i = 0, rebuild = false;
    for (const {mesh} of enemies.values()) {
      if (!mesh.visible) continue;
      const record = roots.get(mesh);
      if (enemyRoots[i++] !== mesh || record.dirty) { rebuild = true; break; }
      record.generation = generation;
    }
    if (rebuild || i !== enemyRoots.length) {
      enemyRoots.length = joints.length = 0;
      for (const {mesh} of enemies.values()) {
        if (!mesh.visible) continue;
        enemyRoots.push(mesh);
        const parts = descriptors(mesh);
        for (let j = 0; j < parts.length;) {
          const desc = parts[j++], part = desc.part;
          if (!part.visible) { j = desc.end; continue; }
          if (part.children.length || part.matrixAutoUpdate) joints.push(part);
          if (!part.isMesh) continue;
          desc.parent = part.parent.matrixWorld.elements;
          desc.local = part.matrix.elements;
          enqueue(resolveBatch(desc), desc);
        }
      }
      for (const batch of batches.values()) {
        batch.enemyCount = batch.count;
        batch.enemyShadow = batch.castShadow;
      }
    } else {
      for (const batch of batches.values()) {
        batch.count = batch.enemyCount;
        batch.castShadow = batch.enemyShadow;
      }
    }
    // Only parents need an intermediate world matrix. Animated leaves
    // need their local matrix composed before writing the instance buffer.
    for (const joint of joints) {
      if (joint.matrixAutoUpdate) joint.updateMatrix();
      if (!joint.children.length) continue;
      if (joint.parent) joint.matrixWorld.multiplyMatrices(joint.parent.matrixWorld, joint.matrix);
      else joint.matrixWorld.copy(joint.matrix);
      joint.matrixWorldNeedsUpdate = false;
    }
  }

  // Three stores columns contiguously. A plush transform is affine, with
  // bottom row [0,0,0,1]. Fuse parent × local and the Float32 upload copy.
  function writeAffine(out, offset, a, b) {
    for (let column = 0; column < 12; column += 4) {
      const x = b[column], y = b[column + 1], z = b[column + 2];
      out[offset++] = a[0]*x + a[4]*y + a[8]*z;
      out[offset++] = a[1]*x + a[5]*y + a[9]*z;
      out[offset++] = a[2]*x + a[6]*y + a[10]*z;
      out[offset++] = 0;
    }
    const x = b[12], y = b[13], z = b[14];
    out[offset++] = a[0]*x + a[4]*y + a[8]*z + a[12];
    out[offset++] = a[1]*x + a[5]*y + a[9]*z + a[13];
    out[offset++] = a[2]*x + a[6]*y + a[10]*z + a[14];
    out[offset] = 1;
  }

  // collections contain Map/Array values of {mesh}, matching the entity pools.
  // The caller marks resets/QA mutations dirty as well as simulation frames.
  function sync(collections, {dirty = true, fixedEnemies = null} = {}) {
    if (disposed) throw new Error('Cannot sync a disposed crowd renderer.');
    uploadBytes = 0;
    if (!dirty) return false;

    for (const batch of batches.values()) {
      batch.count = 0;
      batch.castShadow = false;
    }
    generation++;
    const prefix = fixedEnemies === collections[0] ? fixedEnemies : null;
    if (prefix) syncEnemies(prefix);
    else if (enemyRoots.length) {
      enemyRoots.length = joints.length = 0;
      for (const batch of batches.values()) {
        batch.enemyCount = 0;
        batch.enemyShadow = false;
      }
    }
    for (const collection of collections) {
      if (collection === prefix) continue;
      for (const {mesh} of collection.values()) {
        // Changed local transforms set matrixWorldNeedsUpdate themselves.
        // Never force the whole tree merely because simulation advanced.
        mesh.updateMatrixWorld();
        const parts = descriptors(mesh);
        for (let i = 0; i < parts.length;) {
          const descriptor = parts[i], part = descriptor.part;
          if (part.visible === false) { i = descriptor.end; continue; }
          if (part.isMesh) enqueue(resolveBatch(descriptor), descriptor);
          i++;
        }
      }
    }

    for (const [root, record] of roots) {
      if (record.generation === generation) continue;
      release(record);
      roots.delete(root);
    }

    instances = visibleBatches = 0;
    for (const batch of batches.values()) {
      batch.draws.length = batch.count;
      if (batch.count) ensureCapacity(batch);
      const mesh = batch.mesh;
      if (!mesh) continue;
      mesh.count = batch.count;
      mesh.visible = batch.count > 0;
      mesh.castShadow = batch.castShadow;
      const attribute = mesh.instanceMatrix;
      // Clear ranges even when hidden: a previously queued larger prefix must
      // never cause an inactive tail to upload when the batch reappears.
      attribute.clearUpdateRanges();
      if (!batch.count) continue;
      for (let i = 0; i < batch.enemyCount; i++) {
        const draw = batch.draws[i];
        writeAffine(attribute.array, i * 16, draw.parent, draw.local);
      }
      for (let i = batch.enemyCount; i < batch.count; i++) mesh.setMatrixAt(i, batch.draws[i].part.matrixWorld);
      attribute.addUpdateRange(0, batch.count * 16);
      attribute.needsUpdate = true;
      instances += batch.count;
      visibleBatches++;
      uploadBytes += batch.count * 16 * Float32Array.BYTES_PER_ELEMENT;
    }
    return true;
  }

  // Reset visibility without uploading zero matrices; keep bounded allocations
  // reusable across map changes and repeated games.
  function clear() {
    for (const record of roots.values()) release(record);
    roots.clear();
    enemyRoots.length = joints.length = 0;
    for (const batch of batches.values()) {
      batch.enemyShadow = false;
      batch.enemyCount = batch.count = batch.draws.length = 0;
      if (!batch.mesh) continue;
      batch.mesh.count = 0;
      batch.mesh.visible = false;
      batch.mesh.instanceMatrix.clearUpdateRanges();
    }
    instances = visibleBatches = uploadBytes = 0;
  }

  function dispose() {
    if (disposed) return;
    clear();
    for (const batch of batches.values()) {
      if (!batch.mesh) continue;
      scene.remove(batch.mesh);
      batch.mesh.dispose();
    }
    batches.clear();
    capacity = 0;
    disposed = true;
  }

  return {
    sync, clear, dispose,
    get stats() {
      // uploadBytes measures queued active-prefix updates, not observed GPU
      // traffic. Three initially uploads the full (small/grown) buffer capacity.
      return {batches: batches.size, visibleBatches, instances, capacity,
        allocatedBytes: capacity * 16 * Float32Array.BYTES_PER_ELEMENT,
        uploadBytes, maxInstances};
    },
  };
}
