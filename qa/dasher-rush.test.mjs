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

test('a boss arriving mid-charge leaves all five original paths and their progress intact',()=>{
  const g=game();
  ticks(g,44); // Three ticks past launch, unlike the launch-frame case below.
  const {spots,dx,dz,travel,length}=g.rush;
  assert.ok(travel>0 && travel+.05*RUSH.speed<length);
  const starts=spots.map(({id,x,z})=>({id,x,z}));
  assert.equal(starts.length,5);
  assert.ok(g.spawnBoss('big',4));
  ticks(g,1);
  assert.ok(g.rush?.active);
  const distance=travel+.05*RUSH.speed;
  for(const {id,x,z} of starts){
    const member=g.enemies.find(e=>e.id===id);
    assert.ok(member?.rush);
    assert.ok(Math.hypot(member.x-x-dx*distance,member.z-z-dz*distance)<1e-8);
  }
});

test('90 ordinary enemies and two bosses keep their separate crowd capacities',()=>{
  const g=game();
  for(let i=0;i<LIMITS.enemies;i++)g.spawnEnemy();
  g.enemies.push(
    {id:++g.serial,boss:'mini',x:15,z:15,radius:1,speed:.8,skillTimer:99,hp:100},
    {id:++g.serial,boss:'big',x:-15,z:-15,radius:1.5,speed:.58,skillTimer:99,hp:100}
  );
  g.rushOffscreen=()=>true;
  ticks(g,40);assert.equal(wave(g).length,0);
  ticks(g,1);
  assert.equal(wave(g).length,5);
  assert.equal(g.enemies.filter(e=>!e.boss).length,LIMITS.enemies);
  assert.equal(g.enemies.filter(e=>e.boss).length,2);
  assert.equal(g.enemies.length,LIMITS.enemies+2);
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

test('a boss entering during warning or dash keeps the rush intact',()=>{
  const warning=game();ticks(warning,1);const plan=warning.rush;
  assert.ok(plan);assert.ok(warning.spawnBoss('mini',4));
  ticks(warning,39);
  assert.equal(warning.rush,plan);assert.equal(wave(warning).length,0);
  ticks(warning,1);
  assert.equal(warning.rush,plan);assert.equal(wave(warning).length,5);

  const charging=game();ticks(charging,41);const members=wave(charging);
  assert.equal(members.length,5);assert.ok(charging.spawnBoss('big',4));
  ticks(charging,1);
  assert.equal(charging.rush.active,true);
  assert.ok(members.every(e=>e.rush&&charging.enemies.includes(e)));
});

test('active boss circles delay the warning without being replayed by another boss',()=>{
  const g=game();g.time=268;
  const first={id:9,boss:'mini',x:0,z:0,radius:1,speed:.8,skillTimer:99};
  const second={id:10,boss:'mini',x:2,z:0,radius:1,speed:.8,skillTimer:0};
  g.enemies.push(first,second);
  g.hazards.push({kind:'boss',ownerId:first.id,x:0,z:0,radius:1.7,age:1.74,windup:1.2,duration:.55,hit:false});
  g.stepRush();assert.equal(g.rush,null);
  g.stepBossSkills(.05);
  assert.equal(g.hazards.length,0,'a due second boss must not replace the circle that just cleared');
  g.stepRush();
  assert.equal(g.rush.at,270,'the rush gets its complete warning after the last circle clears');
  g.stepBossSkills(.05);
  assert.equal(g.hazards.length,0,'no new boss attack begins during the warning');
});

test('boss skills held by the rush resume one full attack at a time',()=>{
  const g=game();
  for(const [kind,timer] of [['big',.3],['mini',.8]]){
    assert.ok(g.spawnBoss(kind,4));
    Object.assign(g.enemies.at(-1),{x:g.player.x+9,z:g.player.z,skillTimer:timer});
  }
  ticks(g,41);
  assert.ok(g.rush.active);
  for(let i=0;i<20&&g.rush;i++){
    assert.equal(g.hazards.length,0);
    ticks(g,1);
  }
  assert.equal(g.rush,null);
  assert.equal(g.hazards.length,3);
  assert.ok(g.hazards.every(h=>h.ownerId===g.enemies[0].id&&h.windup===1.4));
  for(let i=0;i<45&&!g.hazards.some(h=>h.ownerId===g.enemies[1].id);i++) ticks(g,1);
  assert.equal(g.hazards.length,1);
  assert.equal(g.hazards[0].ownerId,g.enemies[1].id);
  assert.equal(g.hazards[0].windup,1.2);
});

test('a held skill cannot stack with a boss entering range or becoming ready on release',()=>{
  for(const timer of [.01,.08]){
    const g=game();
    ticks(g,1);
    assert.ok(g.rush);
    const first={id:101,boss:'mini',x:g.player.x+8,z:g.player.z,skillTimer:.01};
    const second={id:102,boss:'big',x:g.player.x+12.01,z:g.player.z,skillTimer:timer};
    g.enemies.push(first,second);
    g.stepBossSkills(.05);
    g.retireRush();
    second.x=g.player.x+12;
    g.stepBossSkills(.05);
    assert.deepEqual(g.hazards.map(h=>h.ownerId),[first.id]);
    for(let i=0;i<35;i++) g.stepBossSkills(.05);
    assert.deepEqual(g.hazards.map(h=>h.ownerId),[second.id,second.id,second.id]);
  }
});

test('two bosses at both preferred exits trigger a safe alternate exit',()=>{
  const g=game();const plain=g.planRush(Math.PI/6);assert.ok(plain);
  const p=g.player, width=RUSH.width;
  const exits=[-1,1].map(sign=>({x:p.x+(sign*2.5*width+sign*.55)*plain.dz,z:p.z-(sign*2.5*width+sign*.55)*plain.dx}));
  g.enemies.push(
    {id:1001,boss:'mini',x:exits[0].x,z:exits[0].z,radius:1,speed:.8,skillTimer:99},
    {id:1002,boss:'big',x:exits[1].x,z:exits[1].z,radius:1.5,speed:.58,skillTimer:99}
  );
  const plan=g.planRush(Math.PI/6);assert.ok(plan);
  assert.equal(plan.spots.length,5);
  for(const boss of g.enemies.filter(e=>e.boss)){
    const distance=Math.hypot(plan.exit.x-boss.x,plan.exit.z-boss.z);
    assert.ok(distance>boss.radius+.42+boss.speed*.6,`exit is safe from ${boss.boss} after 0.6s reaction: ${distance}`);
  }
});

test('rushes ignore pending bosses and remain exclusive with paratroopers',()=>{
  const g=game({paratroopers:true});g.time=268;
  g.pendingBoss={kind:'mini',minute:4};g.stepRush();
  assert.ok(g.rush);assert.equal(g.rush.at,270);
  g.stepPara();assert.equal(g.airborne.length,0);
  g.pendingBoss=null;g.time=270;g.stepRush();
  assert.equal(wave(g).length,5);
  g.stepPara();assert.equal(g.airborne.length,0);
  g.time=286;g.stepRush();g.time=287;g.stepRush();
  g.nextPara=210;g.nextBossMinute=9;g.stepPara();
  assert.equal(g.airborne.length,2,'a delayed para wave may deploy after the rush retires');
  assert.equal(g.rush,null);
});

test('rush warning can begin before a later boss schedule and remains exclusive with a landing',()=>{
  const g=game({paratroopers:true});g.time=297;g.nextBossMinute=5;
  g.stepRush();assert.equal(g.rush.at,299);
  g.nextPara=210;g.deployPara();assert.equal(g.airborne.length,2);
  g.time=298;g.stepRush();
  assert.equal(g.rush,null,'para descent takes priority over a not-yet-launched rush warning');
  assert.equal(g.airborne.length,2);
  g.nextBossMinute=6; // Isolate the rest of the landing from the 300s boss.
  ticks(g,40);
  assert.equal(g.enemies.filter(e=>e.para).length,2);
  ticks(g,60);
  assert.equal(g.paraUntil,0);
  assert.ok(!g.enemies.some(e=>e.para));
  assert.equal(g.rush,null);
  ticks(g,58); // Last blocked tick was 302.95, retry at 305.95.
  assert.equal(g.rush,null);
  ticks(g,1);
  assert.equal(g.rush.at,g.time+RUSH.warning);
  ticks(g,39);
  assert.equal(wave(g).length,0);
  ticks(g,1);
  assert.equal(wave(g).length,5);
  assert.equal(g.nextRush,390);
});

test('waiting for a boss circle pauses an existing search budget without resetting it',()=>{
  const g=game({obstacles:[{x:0,z:4,r:40}]});
  ticks(g,1);
  assert.equal(g.rushDeadline,282);
  ticks(g,250);
  g.addHazard({id:99,boss:'mini'},0,0);
  ticks(g,30);
  assert.equal(g.nextRush,270);
  assert.equal(g.rush,null);
  ticks(g,5);
  assert.equal(g.hazards.length,0);
  ticks(g,1);
  assert.ok(Math.abs(g.rushDeadline-283.75)<1e-8);
  g.obstacles.length=0;
  ticks(g,5);
  assert.equal(g.rush.at,g.time+RUSH.warning);
  ticks(g,40);
  assert.equal(wave(g).length,5);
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
