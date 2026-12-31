import test from 'node:test';
import assert from 'node:assert/strict';
import { Game, LIMITS } from '../core.js';

function setup(kinds, enabled=true) {
  const game=new Game({random:()=>.5,coordinatedBosses:enabled});
  game.start();
  Object.assign(game.player,{x:0,z:0});
  for(const [i,kind] of kinds.entries()){
    game.spawnBoss(kind,3);
    Object.assign(game.enemies.at(-1),{x:i?9:-9,z:0,skillTimer:0});
  }
  return game;
}
const owners=g=>new Set(g.hazards.filter(h=>h.kind!=='spit').map(h=>h.ownerId));

for(const kinds of [['big','big'],['big','mini'],['mini','mini']])
  for(const steps of [[.05],[1/60],[.017,.05,.023]])test(kinds.join('/')+' alternate '+steps,()=>{
    const g=setup(kinds),[first,second]=g.enemies;
    g.enemies.reverse();
    const casts=[];
    for(let i=0,t=0;t<30;i++){
      const dt=steps[i%steps.length];
      g.stepBossSkills(dt);
      assert.ok(owners(g).size<=1);
      if(g.hazards[0]?.age===dt){
        const id=g.hazards[0].ownerId;
        casts.push(id);
        assert.equal(g.hazards.length,(first.id===id?first:second).boss==='big'?3:1);
      }
      t+=dt;
    }
    assert.deepEqual(casts.slice(0,2),[first.id,second.id]);
    for(const e of g.enemies)assert.ok(casts.filter(id=>id===e.id).length>=5);
  });

test('disabled rules retain independent same-tick circles and no extra state',()=>{
  const g=setup(['big','mini'],false);
  assert.ok(!('coordinatedBosses' in g));
  g.stepBossSkills(.05);assert.equal(owners(g).size,2);
});

test('a distant or rescued boss never blocks a ready peer after either wave',()=>{
  for(const hold of [{rush:{}},{airborne:[{}]},{paraExit:{}}])for(const leave of ['far','rescued']){
    const g=setup(['big','mini']),[first,second]=g.enemies;
    Object.assign(g,hold);g.stepBossSkills(.05);
    assert.equal(g.hazards.length,0);
    delete g[Object.keys(hold)[0]];
    if(leave==='far')first.x=12.01;
    else g.rescueEnemy(first);
    g.stepBossSkills(.05);
    assert.deepEqual([...owners(g)],[second.id]);
    first.x=8;g.stepBossSkills(.05);
    assert.deepEqual([...owners(g)],[second.id]);
  }
});

test('five spit circles leave a full pattern, impossible capacity never clips a group',()=>{
  for(const n of [5,6]){
    const g=setup(['big','mini']);
    for(let i=0;i<n;i++)g.hazards.push({kind:'spit',age:0,windup:.9,duration:.3});
    g.stepBossSkills(.05);
    assert.equal(g.hazards.length,n===5?LIMITS.hazards:n);
  }
});

test('shrink only as needed, use actual radius and spend a trapped turn',()=>{
  const g=setup(['big','mini']),[first,second]=g.enemies;
  // A narrow horizontal corridor blocks the side rings, not the central exit.
  g.obstacles=[{x:0,z:6,r:5.55},{x:0,z:-6,r:5.55}];
  g.stepBossSkills(.05);
  assert.deepEqual(g.hazards.map(h=>h.radius),[2.3]);
  g.hazards.length=0;first.skillTimer=0;second.skillTimer=3;
  g.bounds=2.1;
  g.stepBossSkills(.05);assert.deepEqual(g.hazards.map(h=>h.radius),[1]);
  g.hazards.length=0;first.skillTimer=0;second.skillTimer=0;
  g.bounds=1.9;
  g.stepBossSkills(.05);
  assert.equal(g.hazards.length,0);assert.equal(first.skillTimer,4.5);
  g.bounds=18;g.stepBossSkills(.05);
  assert.deepEqual([...owners(g)],[second.id]);
  g.bounds=1.9;g.hazards.length=0;first.skillTimer=0;
  g.stepBossSkills(.05);
  assert.deepEqual(g.hazards.map(h=>h.radius),[.5]);
  assert.equal(g.hazards[0].ownerId,first.id);
});

test('corner exits avoid crossing the other boss and clear every circle',()=>{
  const g=setup(['big','big']),[a,b]=g.enemies;
  Object.assign(g.player,{x:17.6,z:17.6});
  Object.assign(a,{x:15.5,z:17.6});Object.assign(b,{x:17.6,z:15.5});
  const plan=g.bossPattern(a);
  assert.ok(plan&&g.clearSegment(g.player,plan.exit,.4));
  assert.equal(plan.count,1);
  g.stepBossSkills(.05);
  for(const h of g.hazards)assert.ok(Math.hypot(plan.exit.x-h.x,plan.exit.z-h.z)>h.radius+.35);
});

for(const kind of ['big','mini'])test(kind+' solo matches independent casts tick for tick including holds',()=>{
  const a=setup([kind]),b=setup([kind],false);
  for(let i=0;i<3600;i++){
    for(const g of [a,b]){
      g.bounds=i%1000<500?2.1:18;
      g.enemies[0].x=i%500<80?13:1.6;
      g.rush=i%700<110?{}:null;
      g.stepBossSkills(.05);
    }
    assert.deepEqual(a.hazards,b.hazards);
    assert.deepEqual(a.enemies,b.enemies);
  }
});

for(const kind of ['big','mini'])test(kind+' retreat just beyond contact cannot suppress paired casts',()=>{
  function run(enabled){
    const g=setup([kind,kind],enabled);
    let casts=0,last=0;
    for(let i=0;i<3600;i++){
      const t=i*.05,angle=t*.12,d=kind==='big'?2.1:1.7;
      g.player.x=6*Math.sin(angle);g.player.z=6*Math.cos(angle);
      for(const e of g.enemies){
        e.x=g.player.x-d*Math.cos(angle);e.z=g.player.z+d*Math.sin(angle);
      }
      g.stepBossSkills(.05);
      casts+=new Set(g.hazards.filter(h=>h.age===.05).map(h=>h.ownerId)).size;
      if(enabled){
        assert.ok(owners(g).size<=1);
        if(g.hazards.some(h=>h.age===.05))last=t;
        assert.ok(t-last<=10);
      }
    }
    return casts;
  }
  const off=run(false);
  assert.ok(off>=64);
  assert.ok(run(true)>=off*.75);
});

test('only a pair yields to the first rush warning, never to a chain of terrain retries',()=>{
  for(const enabled of [false,true])for(const count of [1,2]){
    const g=setup(Array(count).fill('big'),enabled);
    g.nextRush=270;g.time=267;
    g.stepBossSkills(.05);
    if(enabled&&count===2){
      assert.equal(g.hazards.length,0);
      g.time=268;g.rushDeadline=282;g.rushRetry=268.25;
      g.stepBossSkills(.05);
    }
    assert.ok(g.hazards.length);
  }
});

test('a pair reserves only the two drop slots in the three-second lead-in',()=>{
  for(const enabled of [false,true]){
    const g=new Game({coordinatedBosses:enabled,paratroopers:true,random:()=>.5});
    g.start();g.spawnBoss('big',3);g.spawnBoss('mini',4);
    g.nextPara=210;g.time=206.95;g.stepPara();
    assert.equal(g.paraReserve,0);
    g.time=207;g.stepPara();
    assert.equal(g.paraReserve,enabled?2:0);
    assert.equal(g.airborne.length,0);
    g.rescueEnemy(g.enemies[0]);g.time=207.05;g.stepPara();
    assert.equal(g.paraReserve,0);
  }
});
