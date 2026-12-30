import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three.module.js';
import { gardenParts } from '../garden-props.js';
import { gardenPropData } from '../garden-prop-data.js';
import { buildMap } from '../maps.js';

test('every prop places only on their authored maps, share draws, and dispose', () => {
  const cases = [
    [{ lamp: 4, rack: 2, pennant: 7, crate: 3 }, 4, 5116],
    [{ lamp: 2, plant: 2, can: 1, worktable: 3 }, 4, 3560],
    [{ lamp: 1, spiral: 1, balloon: 1, kiosk: 1, canopy: 1, cart: 1 }, 7, 5572],
  ];
  for (let i=0;i<cases.length;i++) {
    const scene=new THREE.Scene();
    const map=buildMap(THREE,scene,i);
    const obstacles=structuredClone(map.obstacles);
    assert.deepEqual(map.group.userData.gardenProps,{});
    assert.equal(obstacles.length,6);
    Array.from(gardenParts(map.group,gardenPropData));
    assert.deepEqual(map.obstacles,obstacles);
    assert.equal(Array.from(gardenParts(map.group,gardenPropData)).length,0);
    const props=map.group.children.filter(x=>x.userData.gardenProp);
    const [counts, draws, tri]=cases[i];
    assert.deepEqual(map.group.userData.gardenProps,counts);
    assert.equal(props.length,draws);
    assert.equal(props.reduce((n,p)=>n+p.geometry.index.count/3*p.count,0),tri);
    assert.ok(props.every(p=>p.isInstancedMesh && !p.castShadow));
    // Only the carousel canopy's lamp beads glow; every other part stays unlit.
    assert.deepEqual(props.filter(p=>p.material.emissiveIntensity>1).map(p=>p.name),i===2?['garden-prop:canopy/1']:[]);
    assert.deepEqual(map.spawn,{ x:0, z:4 });
    assert.equal(map.bounds,18);
    assert.equal(map.obstacles.length,6);
    let disposals=0;
    for(const p of props) { p.geometry.addEventListener('dispose',()=>disposals++); p.material.addEventListener('dispose',()=>disposals++); }
    map.dispose();
    assert.equal(scene.children.length,0);
    assert.equal(disposals,2*draws);
  }
});
