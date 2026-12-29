import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three.module.js';
import {Game, LIMITS, ENEMY_ROLES} from '../core.js';
import {createEnemyVisuals, createRushOffscreen, ENEMY_VISUAL_LIMITS} from '../enemy-visuals.js';
import {rushNotice} from '../hud.js';

function game(options={}) {
  const g=new Game({map:0,dasherRush:true,random:()=>.75,...options});
  g.start();
  Object.assign(g,{time:147.95,nextBossMinute:3,spawn:1e9,dropTimer:1e9,fire:1e9,magicFire:1e9,invuln:1e9});
  g.drops.length=0;
  return g;
}
function ticks(g,n) {for(let i=0;i<n;i++) g.step(.05);}
const wave=g=>g.enemies.filter(e=>e.rush);

test('full crowd swaps only ordinary enemies without RNG, rewards or exceeding 90',()=>{
  let calls=0;
  const g=game({random:()=>{calls++;return .75;}});
  for(let i=0;i<LIMITS.enemies;i++) g.spawnEnemy();
  const before=calls;
  ticks(g,40);
  assert.equal(wave(g).length,0);
  ticks(g,1);
  assert.equal(wave(g).length,5);
  assert.equal(g.saved,0);
  assert.equal(g.enemies.length,90);
  assert.ok(wave(g).every(e=>e.type>=0&&e.type<4&&e.role==='dasher'));
  g.spawnEnemy();
  assert.equal(g.enemies.length,90);
  assert.equal(calls,before);
});

test('four walls, four corners and a blocked approach leave a walkable exit',()=>{
  for(const x of [-17.6,0,17.6]) for(const z of [-17.6,0,17.6]){
    const g=game();
    Object.assign(g.player,{x,z});
    ticks(g,1);
    const blocked=g.rush.spots[2];
    g.obstacles.push({...blocked,r:1});
    ticks(g,1);
    const {spots,exit}=g.rush;
    for(let i=0;i<spots.length;i++){
      const q=spots[i],copy={...q};
      g.move(copy,0,0);
      assert.deepEqual(copy,q);
      for(const other of spots.slice(i+1)) assert.ok(Math.hypot(q.x-other.x,q.z-other.z)>.8);
      const dot=(q.x-x)*(exit.x-x)+(q.z-z)*(exit.z-z);
      assert.ok(dot/(3*Math.hypot(q.x-x,q.z-z))<.9);
    }
    const walker={x,z};
    for(let i=0;i<30;i++) g.move(walker,(exit.x-x)/30,(exit.z-z)/30);
    assert.ok(Math.hypot(walker.x-exit.x,walker.z-exit.z)<1e-6);
    ticks(g,40);
    assert.equal(wave(g).length,5);
  }
});

test('all windups have rendered lanes, even with eight existing dashers, and starts are staggered',()=>{
  const g=game(),v=createEnemyVisuals(THREE,new THREE.Scene());
  ticks(g,40);
  for(let i=0;i<ENEMY_ROLES.maxAlive;i++){
    g.spawnEnemy();
    Object.assign(g.enemies.at(-1),{x:3,z:4,role:'dasher',dash:{phase:'chase',t:0,cooldown:0}});
  }
  const warned=new Set(),starts=[],dashed=new Set();
  for(let i=0;i<240;i++){
    ticks(g,1);
    v.sync(g,{reduceMotion:true});
    const charging=g.enemies.filter(e=>e.dash?.phase==='windup');
    assert.equal(v.stats.lanes,charging.length);
    assert.ok(g.enemies.filter(e=>e.role==='dasher').length<=ENEMY_VISUAL_LIMITS.lanes);
    for(const e of charging){
      if(e.rush&&!warned.has(e.id)) starts.push(g.time);
      warned.add(e.id);
    }
    for(const event of g.events) if(event.kind==='dash'){
      assert.ok(warned.delete(event.id));
      if(wave(g).some(e=>e.id===event.id)) dashed.add(event.id);
    }
  }
  assert.equal(dashed.size,5);
  assert.ok(starts.every((t,i)=>!i||t-starts[i-1]>=.219));
  ticks(g,2);
  assert.equal(wave(g).length,0);
  assert.equal(g.enemies.length,13);
});

test('boss or pending boss suppresses the wave, including during warning and next cycle',()=>{
  for(const pending of [false,true]){
    const g=game();
    ticks(g,1);
    assert.ok(g.rush);
    if(pending){
      g.pendingBoss={kind:'mini',minute:2};
      g.spawnBoss=()=>false;
    }else g.spawnBoss('mini',2);
    ticks(g,41);
    assert.equal(g.rush,null);
    assert.equal(wave(g).length,0);
    assert.equal(g.nextRush,270);
    g.pendingBoss=null;
    g.enemies.length=0;
    g.time=267.95;
    g.nextBossMinute=5;
    ticks(g,41);
    assert.equal(wave(g).length,5);
  }
});

test('pause and upgrade freeze warnings, end and new game clear them',()=>{
  const g=game();
  ticks(g,1);
  const warning=g.rush;
  g.pause();ticks(g,60);
  assert.equal(g.rush,warning);
  g.resume();g.status='upgrade';ticks(g,60);
  assert.equal(g.time,148);
  assert.equal(g.rush,warning);
  g.end('fallen');
  assert.equal(g.rush,null);
  const fresh=new Game({dasherRush:true});
  assert.equal(fresh.nextRush,150);
  assert.equal(fresh.rush,null);
});

test('off is identical to legacy state through both scheduled windows',()=>{
  const random=()=>.75;
  const legacy=game({random,dasherRush:undefined}),off=game({random,dasherRush:false});
  for(const g of [legacy,off]){
    ticks(g,60);
    g.time=267.95;g.nextBossMinute=5;
    ticks(g,60);
    assert.equal(g.rush,undefined);
    assert.equal(g.serial,6);
  }
  assert.deepEqual(off,legacy);
});

test('HUD shows projected directions, including diagonal escape',()=>{
  const project=(x,y,z)=>({x:-z,y:x});
  assert.match(rushNotice({x:0,z:0},{spots:[null,null,{x:0,z:4}],exit:{x:-2,z:-2}},project),/左 ←.*右上 ↗/);
});

test('a forced turn restarts the warning and a crowded exit redirects the hint',()=>{
  const g=game();
  ticks(g,1);
  const original=g.rush;
  g.spawnEnemy();
  Object.assign(g.enemies[0],original.exit,{speed:0});
  ticks(g,1);
  assert.notDeepEqual(g.rush.exit,original.exit);
  assert.equal(g.rush.at,original.at);
  ticks(g,35);
  g.player.z=17.6;
  ticks(g,1);
  assert.notEqual(g.rush.angle,original.angle);
  assert.ok(Math.abs(g.rush.at-g.time-2)<1e-8);
  ticks(g,39);
  assert.equal(wave(g).length,0);
  ticks(g,1);
  assert.equal(wave(g).length,5);
  g.end('fallen');
  assert.equal(wave(g).length,0);
  assert.equal(g.rushUntil,0);
});

test('a boss arriving during a wave leaves only ordinary pursuers',()=>{
  const g=game();
  ticks(g,41);
  const members=wave(g);
  assert.equal(members.length,5);
  g.spawnBoss('mini',2);
  ticks(g,1);
  assert.ok(members.every(e=>!e.rush&&!e.role&&!e.dash&&g.enemies.includes(e)));
  assert.equal(g.nextRush,270);
});

test('five steady entry marks fill, follow, lock and match the first rendered wave',()=>{
  const g=game(),scene=new THREE.Scene(),v=createEnemyVisuals(THREE,scene);
  const fill=v.root.getObjectByName('Rush entry progress'),rim=v.root.getObjectByName('Rush entry rim');
  const matrix=new THREE.Matrix4();
  function check(){
    v.sync(g,{reduceMotion:true});
    assert.equal(v.root.parent,scene);
    for(const mesh of [fill,rim,v.root.getObjectByName('Rush entry arrows'),v.root.getObjectByName('Rush entry backing')]){
      assert.equal(mesh.count,5);
      for(const [i,q] of g.rush.spots.entries()){
        mesh.getMatrixAt(i,matrix);
        assert.ok(Math.hypot(matrix.elements[12]-q.x,matrix.elements[14]-q.z)<1e-5);
      }
    }
    rim.getMatrixAt(0,matrix);
    assert.equal(matrix.elements[0],1);
    fill.getMatrixAt(0,matrix);
    return matrix.elements[0];
  }
  ticks(g,1);
  const first=check(),initial=g.rush.spots;
  for(let i=0;i<20;i++) g.step(.05,{x:1});
  const middle=check();
  assert.ok(middle>first);
  assert.notDeepEqual(g.rush.spots,initial);
  ticks(g,12);
  const fixed=g.rush.spots;
  for(let i=0;i<7;i++){
    g.step(.05,{z:-1});
    assert.deepEqual(g.rush.spots,fixed);
    assert.ok(check()>middle);
  }
  g.step(.05,{z:-1});
  assert.deepEqual(wave(g).map(({x,z})=>({x,z})),fixed);
  v.sync(g);
  assert.equal(rim.count,0);
  assert.equal(fill.count,0);
  v.dispose();
});

test('blocked locked entries restart the full warning even on the same heading',()=>{
  const g=game();
  ticks(g,36);
  const old=g.rush;
  g.obstacles.push({...old.spots[2],r:.1});
  ticks(g,1);
  assert.equal(g.rush.angle,old.angle);
  assert.notDeepEqual(g.rush.spots,old.spots);
  assert.equal(g.rush.at,g.time+2);
  ticks(g,39);
  assert.equal(wave(g).length,0);
  ticks(g,1);
  assert.equal(wave(g).length,5);
});

test('full viewport holds vacancies and never retires a visible or partially visible plush',()=>{
  const g=game(),camera=new THREE.OrthographicCamera(-5,5,5,-5,.1,80);
  camera.position.set(0,20,4);
  camera.up.set(0,0,-1);
  camera.lookAt(0,0,4);
  camera.updateMatrixWorld();
  g.rushOffscreen=createRushOffscreen(THREE,camera);
  for(let i=0;i<90;i++) g.enemies.push({id:++g.serial,x:0,z:4,type:0,speed:0,hp:10});
  const edge=g.enemies[0];
  edge.x=5.2;
  const outside=g.enemies.slice(1,5);
  for(const e of outside) e.x=9;
  const role=g.enemies[5];
  Object.assign(role,{role:'spitter',x:14});
  g.time=148;g.stepRush();
  g.time=150;g.stepRush();
  assert.ok(g.rush.waiting);
  assert.equal(g.enemies.length,90);
  assert.ok(outside.every(e=>g.enemies.includes(e)));
  g.enemies.pop();
  g.spawnEnemy();
  assert.equal(g.enemies.length,89);
  g.stepRush();
  assert.equal(g.enemies.length,90);
  assert.equal(wave(g).length,5);
  assert.ok(g.enemies.includes(edge)&&g.enemies.includes(role));
  assert.ok(outside.every(e=>!g.enemies.includes(e)));
});
