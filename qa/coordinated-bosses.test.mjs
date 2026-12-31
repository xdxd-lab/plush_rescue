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
    const g=setup(['big']);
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
  first.x=1.9;g.stepBossSkills(.05);
  assert.equal(g.hazards.length,0);assert.equal(first.skillTimer,4.5);
  first.x=-9;g.stepBossSkills(.05);
  assert.deepEqual([...owners(g)],[second.id]);
});

test('corner escape accounts for both bodies, arena bounds and the full active interval',()=>{
  const g=setup(['big','big']),[a,b]=g.enemies;
  Object.assign(g.player,{x:17.6,z:17.6});
  Object.assign(a,{x:13.6,z:17.6});Object.assign(b,{x:17.6,z:13.6});
  const plan=g.bossPattern(a);
  if(plan)assert.equal(plan.radius,1);
  a.x=8;b.z=8;
  const safe=g.bossPattern(a);
  assert.ok(safe&&g.clearSegment(g.player,safe.exit,.4));
  for(const e of [a,b])assert.ok(!g.meetsBoss(g.player,safe.exit,e,2.05));
  g.stepBossSkills(.05);
  for(const h of g.hazards)assert.ok(Math.hypot(safe.exit.x-h.x,safe.exit.z-h.z)>h.radius+.35);
});
