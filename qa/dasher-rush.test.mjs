import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three.module.js';
import {Game, LIMITS, RUSH} from '../core.js';
import {createEnemyVisuals, createRushOffscreen} from '../enemy-visuals.js';

function game(options={}) {
  const g=new Game({map:0,dasherRush:true,random:()=>.75,...options});
  g.start();
  Object.assign(g,{time:267.95,nextBossMinute:5,spawn:1e9,dropTimer:1e9,fire:1e9,magicFire:1e9,invuln:1e9});
  g.drops.length=0;
  return g;
}
function ticks(g,n) {for(let i=0;i<n;i++) g.step(.05);}
const wave=g=>g.enemies.filter(e=>e.rush);

test('no early reservation, two seconds of warning and the original first heading',()=>{
  const g=game();
  for(let i=0;i<5360;i++){
    g.time=i/20;
    g.stepRush();
    assert.equal(g.rush,null);
    assert.equal(g.rushReserve,0);
    assert.equal(wave(g).length,0);
  }
  for(const at of [270,390]){
    g.time=at-2;
    g.stepRush();
    assert.equal(g.rush.at,at);
    if(at===270){
      assert.ok(Math.abs(g.rush.dx-Math.cos(Math.PI/6))<1e-9);
      assert.ok(Math.abs(g.rush.dz-.5)<1e-9);
    }
    ticks(g,39);
    assert.equal(wave(g).length,0);
    ticks(g,1);
    assert.equal(wave(g).length,5);
    ticks(g,16);
    assert.equal(g.rush,null);
    g.nextBossMinute=7;
  }
});

test('full crowd swaps only ordinary enemies without RNG, rewards or exceeding 90',()=>{
  let calls=0;
  const g=game({random:()=>{calls++;return .75;}});
  for(let i=0;i<LIMITS.enemies;i++) g.spawnEnemy();
  g.rushOffscreen=()=>true;
  const before=calls;
  ticks(g,40);
  assert.equal(wave(g).length,0);
  ticks(g,1);
  assert.equal(wave(g).length,5);
  assert.equal(g.saved,0);
  assert.equal(g.enemies.length,90);
  assert.ok(wave(g).every(e=>e.type>=0&&e.type<4&&e.rush>0));
  g.spawnEnemy();
  assert.equal(g.enemies.length,90);
  assert.equal(calls,before);
});

test('walls, corners and a blocked approach leave a straight walkable exit at base speed',()=>{
  for(const x of [-17.6,0,17.6]) for(const z of [-17.6,0,17.6]){
    const g=game();
    Object.assign(g.player,{x,z});
    if(!x&&!z)g.obstacles.push({...g.planRush(Math.PI/6).spots[2],r:1});
    ticks(g,1);
    const w=g.rush;
    assert.ok(w);
    const {spots,exit,dx,dz}=w;
    for(const s of spots)for(let i=0;i<=20;i++){
      const q={x:s.x+dx*w.length*i/20,z:s.z+dz*w.length*i/20},copy={...q};
      g.move(copy,0,0,.38);
      assert.ok(Math.hypot(q.x-copy.x,q.z-copy.z)<1e-6);
    }
    const d=Math.hypot(exit.x-x,exit.z-z);
    assert.ok(d<g.player.speed*(RUSH.warning-.6));
    ticks(g,12);
    for(let moved=0;moved<d;moved+=.23){
      const k=Math.min(1,(d-moved)/.23);
      g.step(.05,{x:k*(exit.x-x)/d,z:k*(exit.z-z)/d});
    }
    assert.ok(Math.hypot(g.player.x-exit.x,g.player.z-exit.z)<1e-6);
    g.invuln=0;
    ticks(g,40);
    assert.equal(g.player.hp,5);
  }
});

test('first frame fixes every origin and heading, all five launch once and retire',()=>{
  const g=game();
  ticks(g,1);
  const plan=structuredClone(g.rush);
  for(let i=0;i<39;i++)g.step(.05,{x:1});
  assert.deepEqual(g.rush,plan);
  ticks(g,1);
  assert.equal(g.events.filter(e=>e.kind==='dash').length,5);
  assert.ok(Math.abs(g.time-270)<1e-9);
  const members=wave(g);
  assert.equal(members.length,5);
  for(let i=0;i<14;i++){
    members.forEach((e,j)=>{
      const s=plan.spots[j];
      assert.equal(e.id,s.id);
      assert.ok(Math.hypot(e.x-s.x-plan.dx*i*.6,e.z-s.z-plan.dz*i*.6)<1e-6);
    });
    ticks(g,1);
  }
  ticks(g,240);
  assert.equal(g.dashes,5);
  assert.equal(g.rush,null);
  assert.ok(members.every(e=>g.enemies.includes(e)&&!e.rush&&!e.role&&!e.dash));
});

test('boss or pending boss interrupts a warning and defers beyond the old cutoff',()=>{
  for(const pending of [false,true]){
    const g=game();
    ticks(g,1);
    assert.ok(g.rush);
    if(pending){
      g.pendingBoss={kind:'mini',minute:4};
      g.spawnBoss=()=>false;
    }else g.spawnBoss('mini',4);
    ticks(g,320); // 284s, after the former 282s cutoff
    assert.equal(g.rush,null);
    assert.equal(g.rushReserve,0);
    assert.equal(wave(g).length,0);
    assert.equal(g.nextRush,270);
    g.pendingBoss=null;
    g.enemies.length=0;
    ticks(g,59);
    assert.equal(g.rush,null);
    ticks(g,1);
    assert.ok(Math.abs(g.rush.at-289)<1e-8);
    ticks(g,39);
    assert.equal(wave(g).length,0);
    ticks(g,1);
    assert.equal(wave(g).length,5);
    ticks(g,16);
    g.enemies.length=0;
    g.time=387.95;
    g.nextBossMinute=7;
    ticks(g,380);
    assert.equal(g.rush,null);
    ticks(g,41);
    assert.equal(wave(g).length,5);
  }
});

test('missed rushes fold into one, with room for the next drop during cooldown',()=>{
  const g=game({paratroopers:true});
  g.pendingBoss={kind:'mini',minute:4};
  for(const time of [268,390,515]){
    g.time=time;
    g.stepRush();
    g.stepPara();
    assert.equal(g.rush,null);
    assert.equal(g.airborne.length,0);
  }
  g.pendingBoss=null;
  g.nextBossMinute=9;
  g.time=517.95;
  ticks(g,1);
  assert.ok(g.rush);
  assert.equal(g.airborne.length,0);
  ticks(g,40);
  assert.equal(wave(g).length,5);
  assert.equal(g.nextRush,630);
  ticks(g,16);
  assert.equal(g.rush,null);
  assert.equal(g.airborne.length,0);
  ticks(g,60);
  assert.equal(g.airborne.length,2);
  assert.equal(g.dashes,5);
});

test('a late rush waits for space before the next boss and respects a landing',()=>{
  const g=game({paratroopers:true});
  g.time=297;
  g.stepRush();
  assert.equal(g.rush,null);
  assert.equal(g.rushReserve,0);
  g.time=310;
  g.nextBossMinute=6;
  g.nextPara=210;
  g.deployPara();
  g.stepRush();
  assert.equal(g.rush,null);
  assert.equal(g.airborne.length,2);
  ticks(g,100);
  assert.ok(g.enemies.some(e=>e.para));
  assert.equal(g.rush,null);
  ticks(g,90);
  assert.ok(g.rush);
  assert.ok(!g.enemies.some(e=>e.para));
});

test('terrain retries still expire after a clear window, releasing the next drop',()=>{
  const g=game({paratroopers:true,obstacles:[{x:0,z:4,r:40}]});
  g.time=268;
  g.stepRush();
  g.time=282;
  g.stepRush();
  assert.equal(g.nextRush,390);
  assert.equal(g.rushReserve,0);
  g.obstacles.length=0;
  g.stepPara();
  assert.equal(g.airborne.length,2);
});

test('pause and upgrade freeze warnings, end and new game clear them',()=>{
  const g=game();
  ticks(g,1);
  const warning=g.rush;
  g.pause();ticks(g,60);
  assert.equal(g.rush,warning);
  g.resume();g.status='upgrade';ticks(g,60);
  assert.equal(g.time,268);
  assert.equal(g.rush,warning);
  g.end('fallen');
  assert.equal(g.rush,null);
  const fresh=new Game({dasherRush:true});
  assert.equal(fresh.nextRush,270);
  assert.equal(fresh.rush,null);
});

test('off is identical to legacy state through both scheduled windows',()=>{
  const random=()=>.75;
  const legacy=game({random,dasherRush:undefined}),off=game({random,dasherRush:false});
  for(const g of [legacy,off]){
    ticks(g,60);
    g.time=387.95;g.nextBossMinute=7;
    ticks(g,60);
    assert.equal(g.rush,undefined);
    assert.equal(g.serial,6);
  }
  assert.deepEqual(off,legacy);
});

test('blocked formations defer without a partial warning, then allow the full two seconds',()=>{
  const g=game({obstacles:[{x:0,z:4,r:40}]});
  g.time=270;
  g.stepRush();
  assert.equal(g.rush,null);
  g.obstacles.length=0;
  ticks(g,5);
  assert.equal(g.rush.at,g.time+2);
  ticks(g,39);
  assert.equal(wave(g).length,0);
  ticks(g,1);
  assert.equal(wave(g).length,5);
  g.end('fallen');
  assert.equal(wave(g).length,0);
});

test('a boss arriving during a wave leaves only ordinary pursuers',()=>{
  const g=game();
  ticks(g,41);
  const members=wave(g);
  assert.equal(members.length,5);
  g.spawnBoss('mini',4);
  ticks(g,1);
  assert.ok(members.every(e=>!e.rush&&!e.role&&!e.dash&&g.enemies.includes(e)));
  assert.equal(g.nextRush,390);
});

test('rendered footprint matches actual damage just inside and outside every edge',()=>{
  const v=createEnemyVisuals(THREE,new THREE.Scene());
  const carpet=v.root.getObjectByName('Rush danger carpet');
  for(const [lane,side,end] of [[0,-1,0],[4,1,0],[2,0,-1],[2,0,1]]){
    for(const delta of [-.001,.001]){
      const g=game();
      ticks(g,1);
      v.sync(g,{reduceMotion:true});
      assert.equal(carpet.count,5);
      const m=new THREE.Matrix4();
      carpet.getMatrixAt(lane,m);
      const point=new THREE.Vector3(side*.5,0,.5+end*.5).applyMatrix4(m);
      const {dx,dz}=g.rush;
      g.player.x=point.x+delta*(side*dz+end*dx);
      g.player.z=point.z+delta*(end*dz-side*dx);
      g.invuln=0;
      ticks(g,39);
      assert.equal(g.player.hp,5);
      ticks(g,16);
      assert.equal(g.player.hp,delta<0?4:5);
      v.sync(g);
      assert.equal(carpet.count,0);
    }
  }
  v.dispose();
});

test('rescuing a charging plush opens exactly its lane',()=>{
  const g=game(),v=createEnemyVisuals(THREE,new THREE.Scene());
  ticks(g,41);
  g.rescueEnemy(wave(g)[2]);
  g.drops.length=0;
  g.invuln=0;
  v.sync(g);
  assert.equal(v.root.getObjectByName('Rush danger carpet').count,4);
  ticks(g,16);
  assert.equal(g.player.hp,5);
  v.dispose();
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
  g.time=268;g.stepRush();
  g.time=270;g.stepRush();
  assert.equal(g.rush,null);
  assert.equal(g.rushReserve,5);
  assert.equal(g.enemies.length,90);
  assert.ok(outside.every(e=>g.enemies.includes(e)));
  g.enemies.pop();
  g.spawnEnemy();
  assert.equal(g.enemies.length,89);
  g.stepRush();
  assert.equal(g.enemies.length,85);
  assert.equal(g.rush.at,272);
  g.time=272;g.stepRush();
  assert.equal(g.enemies.length,90);
  assert.equal(wave(g).length,5);
  assert.ok(g.enemies.includes(edge)&&g.enemies.includes(role));
  assert.ok(outside.every(e=>!g.enemies.includes(e)));
});

test('an outward spawn cannot be clamped onto the player at a corner',()=>{
  for(const x of [-17.6,17.6]) for(const z of [-17.6,17.6]){
    const roll=(Math.atan2(x,z)/(2*Math.PI)+1)%1;
    for(const boss of [null,'mini','big']){
      const results=[];
      for(const enabled of [false,true]){
        let draws=0;
        const g=game({dasherRush:enabled,paratroopers:enabled,random:()=>{draws++;return roll;}});
        Object.assign(g.player,{x,z});
        if(boss)g.spawnBoss(boss,4);
        else g.spawnEnemy();
        assert.equal(g.enemies.length,1);
        const e=g.enemies[0];
        const d=Math.hypot(e.x-x,e.z-z);
        if(enabled)assert.ok(d>=(e.radius??.38)+.42+4.6*.6);
        else assert.ok(d<(e.radius??.38)+.42);
        const {x:px,z:pz,...properties}=e;
        results.push({draws,properties});
      }
      assert.deepEqual(results[0],results[1]);
    }
  }
});
