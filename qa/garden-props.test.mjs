import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three.module.js';
import { gardenParts, stageGardenParts } from '../garden-props.js';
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

// ---- staged arrival: hide, compile both shader variants, fade in ------------------
const flush=()=>new Promise(resolve=>setImmediate(resolve));
function part(){return {visible:true,material:{transparent:false,depthWrite:true,opacity:1}};}

test('scenery stays hidden until every part is compiled opaque and fading, then fades in over 0.4 s',async()=>{
 const meshes=[part(),part()],seen=[],release=[];
 const stage=stageGardenParts(meshes.values(),mesh=>{seen.push([meshes.indexOf(mesh),mesh.material.transparent]);return new Promise(r=>release.push(r));});
 assert.equal(stage.advance(0),'idle');assert.equal(stage.advance(16),'idle');
 assert.deepEqual(seen,[[0,false],[1,false]],'one part per call');
 release.splice(0).forEach(r=>r());await flush();
 assert.deepEqual(seen.slice(2),[[0,true],[1,true]],'the fading variant is compiled as well');
 assert.equal(stage.advance(32),'idle','still compiling');assert.ok(meshes.every(m=>!m.visible));
 release.splice(0).forEach(r=>r());await flush();
 assert.equal(stage.advance(1000),'drawn');assert.ok(meshes.every(m=>m.visible&&m.material.opacity===0));
 assert.equal(stage.advance(1200),'drawn');assert.equal(meshes[0].material.opacity,.5);
 assert.equal(stage.advance(1400),'done');
 for(const {material:m} of meshes)assert.deepEqual([m.opacity,m.transparent,m.depthWrite],[1,false,true]);
});

test('scenery still appears when compiling throws at once or rejects later',async t=>{
 const warn=t.mock.method(console,'warn',()=>{});
 for(const compile of [()=>{throw Error('lost context');},()=>Promise.reject(Error('lost context'))]){
  const mesh=part(),stage=stageGardenParts([mesh].values(),compile);
  assert.equal(stage.advance(0),'idle');await flush();
  assert.equal(stage.advance(16),'drawn');assert.deepEqual([mesh.material.transparent,mesh.material.opacity],[true,0],'still fades in');
  assert.equal(stage.advance(500),'done');
  assert.ok(mesh.visible);assert.equal(mesh.material.opacity,1);
 }
 assert.equal(warn.mock.callCount(),2);
});

test('a map change while compiling never touches the old scenery again',async()=>{
 const mesh=part();let calls=0,release;
 const stage=stageGardenParts([mesh].values(),()=>{calls++;return new Promise(r=>{release=r;});});
 stage.advance(0);stage.cancel();release();await flush();
 assert.equal(calls,1);assert.equal(mesh.material.transparent,false);assert.equal(mesh.visible,false);
});
