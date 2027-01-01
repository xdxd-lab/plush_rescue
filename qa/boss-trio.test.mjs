import test from 'node:test';
import assert from 'node:assert/strict';
import { Game, LIMITS } from '../core.js';

function setup() {
  const g = new Game({ random: () => .5, trioChallenge: true, bossChallenge: true });
  g.start();
  Object.assign(g.player, { x: 0, z: 0 });
  g.nextBossMinute = 15;
  g.time = 900;
  return g;
}

for (const kinds of [[], ['big'], ['mini'], ['big','big'], ['big','mini'], ['mini','mini']]) {
  test('15:00 preserves incumbents and adds only minis: ' + kinds.join('+'), () => {
    const g = setup();
    const existing = kinds.map((kind,i) => {
      const e = g.bossCandidate(kind, 14, i*.6, 9);
      g.admitBoss(e);
      e.hp = 15+i;
      return {...e};
    });
    g.pendingBoss = {kind:'big',minute:12};
    g.scheduleBosses();
    assert.equal(g.pendingBoss,null);
    assert.equal(g.nextBossMinute,16);
    assert.equal(g.trio.added,3-kinds.length);
    assert.deepEqual(g.enemies.slice(0,kinds.length),existing);
    assert.deepEqual(g.trio.ids,g.enemies.map(e=>e.id));
    assert.equal(new Set(g.trio.ids).size,3);
    for (const e of g.enemies.slice(kinds.length)) {
      assert.equal(e.boss,'mini');
      for (const b of g.enemies) if (b !== e) {
        assert.ok(Math.hypot(e.x-b.x,e.z-b.z)>=e.radius+b.radius+.5);
        assert.ok(e.x*b.x+e.z*b.z>=-1e-8);
      }
    }
    assert.equal(g.spawnBoss('big',15),false);
    g.scheduleBosses();
    assert.equal(g.events.filter(e=>e.kind==='trioStart').length,1);
  });
}

test('only original IDs count across concurrent challenges and ordinary replacements', () => {
  const g=setup();
  g.time=540;g.nextBossMinute=9;g.scheduleBosses();
  const [a,b]=g.enemies;
  g.time=900;g.scheduleBosses();
  const c=g.enemies[2];
  g.rescueEnemy(a);
  g.time=960;g.scheduleBosses();
  assert.equal(g.pendingBoss.minute,16);
  assert.deepEqual(g.enemies,[b,c]);
  g.rescueEnemy(b);
  assert.deepEqual(g.challenge.remaining,[]);
  g.scheduleBosses();
  const replacement=g.enemies[1];
  assert.equal(replacement.minute,16);
  assert.equal(replacement.boss,'mini');
  g.rescueEnemy(replacement);
  assert.deepEqual(g.trio.remaining,[c.id]);
  g.rescueEnemy(c);g.rescueEnemy(c);
  assert.deepEqual(g.trio.remaining,[]);
  assert.deepEqual(g.events.filter(e=>e.kind.endsWith('Complete')).map(e=>e.kind),['challengeComplete','trioComplete']);
  assert.equal(g.allies.length,4);
});

test('paused clock cannot enroll, same-frame rescues complete once without bonus', () => {
  const g=setup();
  g.time=899.95;
  g.pause();g.step(.05);
  assert.equal(g.trio,null);
  g.resume();g.step(.05);
  for (const e of [...g.enemies]) if(e.boss) g.rescueEnemy(e);
  assert.deepEqual(g.trio.remaining,[]);
  assert.equal(g.events.filter(e=>e.kind==='trioComplete').length,1);
  assert.equal(g.allies.length,3);
});

for (const capacity of [0,1,2]) test('deadline admits only safe positions, capacity '+capacity, () => {
  const g=setup();
  g.blocksWaveExit=e=>!(capacity && e.z===12 || capacity===2 && e.z===9);
  g.scheduleBosses();
  assert.equal(g.enemies.length,0);
  assert.equal(g.trioRetry,900.25);
  g.time=902.99;g.scheduleBosses();
  assert.equal(g.enemies.length,0);
  g.time=903;g.scheduleBosses();
  assert.equal(g.enemies.length,capacity);
  assert.equal(g.trio,null);
  assert.equal(g.trioDeadline,0);
  assert.ok(!g.events.some(e=>e.kind==='trioStart'));
  g.blocksWaveExit=()=>false;
  g.time=904;g.scheduleBosses();
  assert.equal(g.enemies.length,capacity);
});

test('locked exits and obstacles reject candidates until a clear retry', () => {
  const g=setup();
  g.obstacles=[{x:0,z:0,r:16}];
  g.scheduleBosses();
  assert.equal(g.trio,null);
  g.obstacles=[];
  g.paraExit={x:1,z:0};
  g.meetsBoss=()=>true;
  g.time+=.25;g.scheduleBosses();
  assert.equal(g.trio,null);
  g.paraExit=null;
  g.time+=.25;g.scheduleBosses();
  assert.equal(g.trio.remaining.length,3);
});

test('three minis take turns without simultaneous circles or starvation', () => {
  const g=setup();
  g.scheduleBosses();
  const order=[];
  for (const e of g.enemies) { e.x*=.8;e.z*=.8; }
  for (let i=0;i<1200;i++) {
    g.time+=.05;
    g.stepBossSkills(.05);
    assert.ok(new Set(g.hazards.map(h=>h.ownerId)).size<=1);
    const h=g.hazards[0];
    if (h?.age===.05) order.push([h.ownerId,g.time]);
  }
  assert.ok(order.length>=12);
  order.forEach(([id,time],i)=>{
    assert.equal(id,g.trio.ids[i%3]);
    if (i) assert.ok(time-order[i-1][1]>=4.45-1e-8 && time-order[i-1][1]<=4.51);
  });
});

test('a third body can block the first otherwise valid escape', () => {
  const g=setup();
  g.scheduleBosses();
  const [a,b,c]=g.enemies;
  Object.assign(b,{x:-8,z:0});
  Object.assign(c,{x:0,z:2});
  assert.notEqual(g.bossPattern(a).exit.x,0);
});

test('default game leaves the ordinary limit and schedule intact', () => {
  const g=new Game({random:()=>.5});
  g.start();g.nextBossMinute=15;g.time=900;g.scheduleBosses();
  assert.equal(LIMITS.bosses,2);
  assert.equal('trio' in g,false);
  assert.deepEqual(g.enemies.map(e=>e.boss),['big']);
});
