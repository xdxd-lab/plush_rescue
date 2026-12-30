import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three.module.js';
import { makePlush } from '../characters.js';
import { createCrowd } from '../crowd.js';

function batches(scene) {
  return scene.children.map(mesh => ({
    geometry: mesh.geometry.uuid, material: mesh.material.uuid,
    shadow: mesh.castShadow, visible: mesh.visible, count: mesh.count,
    matrices: mesh.instanceMatrix.array.slice(0, 16 * mesh.count),
  }));
}

test('detached enemy instances match Three world transforms through animation and reuse', () => {
  const scene = new THREE.Scene(), reference = new THREE.Scene();
  const limits = {enemies: 90, rescued: 12};
  const fast = createCrowd(THREE, scene, limits), normal = createCrowd(THREE, reference, limits);
  const enemies = [], controls = [];
  for (let i = 0; i < 12; i++) {
    enemies.push({mesh: makePlush(THREE, {type: i % 4})});
    controls.push({mesh: makePlush(THREE, {type: i % 4})});
  }
  const friends = [{mesh: makePlush(THREE, {type: 1, rescued: true})}];
  function check(frame) {
    for (const list of [enemies, controls]) list.forEach(({mesh}, i) => {
      mesh.position.set(i - frame, frame / 3, -i);
      mesh.rotation.set(frame === 1 ? .28 : 0, i * .7 + frame, 0);
      mesh.scale.set(1.1, frame === 1 ? .84 : 1, 1.1);
      mesh.userData.animate(frame / 7 + i, frame === 1 ? 0 : 1);
    });
    friends[0].mesh.userData.animate(frame / 7, 1);
    fast.sync([enemies, friends], {fixedEnemies: enemies});
    normal.sync([controls, friends]);
    assert.deepEqual(fast.stats, normal.stats);
    assert.deepEqual(batches(scene), batches(reference));
  }
  check(0);
  check(1);
  for (const list of [enemies, controls]) {
    const root = list[0].mesh;
    root.add(root.getObjectByName('Broad bean-shaped stuffed body').clone());
  }
  check(2);
  for (const list of [enemies, controls]) {
    const root = list[0].mesh;
    root.remove(root.children.at(-1));
    list[1].mesh.visible = false;
  }
  check(3);
  enemies[1].mesh.visible = controls[1].mesh.visible = true;
  check(4);
  enemies.reverse();
  controls.reverse();
  check(5);
  fast.clear();
  normal.clear();
  check(6);
  fast.dispose();
  normal.dispose();
  assert.equal(scene.children.length, 0);
});

test('fixed enemy prefix and changing generic tail share a growing batch safely', () => {
  const scene = new THREE.Scene();
  const crowd = createCrowd(THREE, scene, {enemies: 12, rescued: 2});
  const geometry = new THREE.BoxGeometry(), material = new THREE.MeshBasicMaterial();
  function model(x) {
    const mesh = new THREE.Group();
    mesh.position.x = x;
    mesh.add(new THREE.Mesh(geometry, material));
    return {mesh};
  }
  const enemies = Array.from({length: 8}, (_, i) => model(i));
  const tail = [model(11)];
  tail[0].mesh.children[0].castShadow = true;
  function check(fixed = true) {
    crowd.sync([enemies, tail], fixed ? {fixedEnemies: enemies} : {});
    const batch = scene.children[0];
    assert.equal(scene.children.length, 1);
    assert.equal(batch.count, enemies.length + tail.length);
    assert.equal(batch.castShadow, tail.length > 0);
    const matrix = new THREE.Matrix4();
    [...enemies, ...tail].forEach(({mesh}, i) => {
      batch.getMatrixAt(i, matrix);
      assert.equal(matrix.elements[12], mesh.position.x);
    });
  }
  const friend = tail.pop();
  check();
  tail.push(friend);
  check();
  tail.pop();
  check();
  enemies.splice(1, 3);
  check();
  enemies.push(model(10));
  check(false);
  check();
  enemies.length = 0;
  tail.push(friend);
  check();
  crowd.dispose();
  geometry.dispose();
  material.dispose();
});
