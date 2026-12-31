import test from 'node:test';
import assert from 'node:assert/strict';
import { Game } from '../core.js';

function game() {
  const g = new Game({ random: () => .5, coordinatedBosses: true, bossChallenge: true });
  g.start();
  g.player.x = 0;
  g.player.z = 0;
  g.spawn = 1000;
  g.player.hp = 10000;
  g.drops.length = 0;
  g.dropTimer = 1000;
  return g;
}

function atChallengeMinute(g) {
  g.time = 539.95;
  g.step(.05, { x: 0, z: 0 });
}

function challengeBosses(g) {
  return g.challenge.ids.map(id => g.enemies.find(e => e.id === id));
}

for (const count of [0, 1, 2]) test(`challenge enrolls ${count} existing boss${count === 1 ? '' : 'es'}`, () => {
  const g = game();
  const existing = [];
  for (const kind of ['big', 'mini'].slice(0, count)) {
    assert.equal(g.spawnBoss(kind, 8), true);
    existing.push(g.enemies.at(-1));
  }

  atChallengeMinute(g);

  assert.ok(g.challenge, 'challenge starts at 9:00');
  assert.equal(g.challenge.ids.length, 2);
  assert.deepEqual(g.challenge.remaining, g.challenge.ids);
  assert.equal(new Set(g.challenge.ids).size, 2);
  assert.ok(challengeBosses(g).every(Boolean), 'both challenge IDs refer to live bosses');
  assert.ok(existing.every(e => g.challenge.ids.includes(e.id)), 'existing bosses are retained');
  if (count === 0) assert.equal(g.challenge.ids.length, 2);
  if (count === 1) {
    const enrolled = challengeBosses(g);
    assert.equal(new Set(enrolled.map(e => e.boss)).size, 2, 'solo boss is paired with a different kind');
  }
  const start = g.events.find(e => e.kind === 'challengeStart');
  assert.ok(start, 'start event is emitted');
  assert.equal(typeof start.added, 'number');
  assert.equal(start.added, 2 - count);
});

test('only enrolled rescues count; completion fires once after both challenge bosses', () => {
  const g = game();
  atChallengeMinute(g);
  const [first, second] = challengeBosses(g);
  assert.ok(first && second);
  g.rescueEnemy(first);
  assert.equal(g.spawnBoss(first.boss === 'big' ? 'mini' : 'big', 10), true);
  const outsider = g.enemies.find(e => !g.challenge.ids.includes(e.id));
  g.rescueEnemy(outsider);
  assert.deepEqual(g.challenge.remaining, [second.id]);
  assert.equal(g.allies.length, 2);
  assert.equal(g.events.filter(e => e.kind === 'challengeComplete').length, 0);
  g.rescueEnemy(second);
  assert.deepEqual(g.challenge.remaining, []);
  assert.equal(g.allies.length, 3);
  assert.equal(g.events.filter(e => e.kind === 'challengeComplete').length, 1);
  g.rescueEnemy(outsider);
  assert.equal(g.events.filter(e => e.kind === 'challengeComplete').length, 1, 'completion is one shot');
});

test('pending bosses are consumed; two same-kind bosses keep their IDs and HP', () => {
  for (const pending of ['big', 'mini']) {
    const g = game();
    g.nextBossMinute = 9;
    g.pendingBoss = { kind: pending, minute: 8 };
    for (let i = 0; i < 2; i++) {
      assert.equal(g.spawnBoss('big', 7), true);
      g.enemies.at(-1).hp = 37 + i;
    }
    const old = g.enemies.map(e => ({ id: e.id, hp: e.hp }));
    atChallengeMinute(g);
    assert.deepEqual(g.pendingBoss, null);
    assert.deepEqual(g.enemies.map(e => ({ id: e.id, hp: e.hp })), old, 'full roster is left intact');
    assert.deepEqual(g.challenge.ids, old.map(e => e.id));
    assert.equal(g.events.find(e => e.kind === 'challengeStart').added, 0);
    assert.equal(g.allies.length, 0);
  }
});

test('a lone mini receives a big partner and 9:00 rescue is tracked in the same frame', () => {
  const g = game();
  assert.equal(g.spawnBoss('mini', 8), true);
  const mini = g.enemies[0];
  mini.hp = 23;
  const previousBossStep = g.stepBossSkills.bind(g);
  g.stepBossSkills = dt => {
    if (g.challenge && g.challenge.remaining.includes(mini.id)) g.rescueEnemy(mini);
    previousBossStep(dt);
  };
  atChallengeMinute(g);
  assert.ok(g.challenge);
  const partner = challengeBosses(g).find(e => e && e.id !== mini.id);
  assert.equal(partner.boss, 'big');
  assert.deepEqual(g.challenge.remaining, [partner.id]);
  assert.equal(g.events.some(e => e.kind === 'challengeComplete'), false);
});

test('the zero-boss pair enters from one side with clear spacing', () => {
  const g = game();
  const dropsBefore = g.drops.length;
  atChallengeMinute(g);
  const [a, b] = challengeBosses(g);
  assert.ok(a && b);
  const ax = a.x - g.player.x, az = a.z - g.player.z;
  const bx = b.x - g.player.x, bz = b.z - g.player.z;
  assert.ok(ax * bx + az * bz > 0, 'both arrivals lie in the same half-plane');
  assert.ok(Math.hypot(ax - bx, az - bz) >= a.radius + b.radius + .5, 'arrival circles do not overlap');
  assert.equal(g.events.filter(e => e.kind === 'boss').length, 2);
  assert.equal(g.drops.length, dropsBefore, 'challenge admission adds no reward drops');
});

test('the next minute resumes ordinary boss scheduling', () => {
  const g = game();
  atChallengeMinute(g);
  g.enemies.length = 0;
  g.time = 599.95;
  g.step(.05, { x: 0, z: 0 });
  assert.equal(g.challenge.ids.length, 2, 'the one-per-run challenge stays recorded');
  assert.equal(g.enemies.filter(e => e.boss).length, 1);
  assert.ok(g.events.some(e => e.kind === 'boss'), 'minute ten uses the ordinary boss spawn');
});

test('boss challenge requires coordinated bosses and stays absent when disabled', () => {
  const noPair = new Game({ random: () => .5, bossChallenge: true });
  const disabled = new Game({ random: () => .5, coordinatedBosses: true });
  assert.equal('challenge' in noPair, false, 'challenge option alone does not enable it');
  assert.equal('challenge' in disabled, false, 'default remains disabled');
  noPair.start();
  disabled.start();
  for (let i = 0; i < 20; i++) {
    noPair.step(.05, { x: 0, z: 0 });
    disabled.step(.05, { x: 0, z: 0 });
  }
  assert.deepEqual(noPair.enemies, disabled.enemies);
  assert.deepEqual(noPair.events, disabled.events);
});

test('a blocked challenge retries at 250 ms, then starts when a safe location opens', () => {
  const g = game();
  g.obstacles = [{ x: 0, z: 0, r: 100 }];
  assert.equal(g.challenge, null);
  assert.equal(g.challengeDeadline, 0);
  atChallengeMinute(g);
  assert.equal(g.challenge, null, 'blocked positions do not announce a challenge');
  assert.equal(g.events.some(e => e.kind === 'challengeStart'), false);
  assert.ok(g.challengeDeadline >= g.time && g.challengeDeadline <= g.time + 3);

  g.obstacles = [];
  g.time += .25;
  g.step(.05, { x: 0, z: 0 });
  assert.ok(g.challenge, 'the next retry can start after a safe location opens');
  assert.equal(g.challengeDeadline, 0);
  assert.equal(g.events.filter(e => e.kind === 'challengeStart').length, 1);
});

test('a fully blocked challenge expires after three seconds without inventing a pair', () => {
  const g = game();
  g.obstacles = [{ x: 0, z: 0, r: 100 }];
  atChallengeMinute(g);
  const deadline = g.challengeDeadline;
  assert.ok(deadline > g.time);
  for (let i = 0; i < 61; i++) g.step(.05, { x: 0, z: 0 });
  assert.equal(g.challenge, null);
  assert.equal(g.challengeDeadline, 0);
  assert.equal(g.events.some(e => e.kind === 'challengeStart'), false);
  assert.equal(g.events.some(e => e.kind === 'challengeComplete'), false);
});

test('at the deadline one safe arrival is kept without declaring a pair', () => {
  const g = game();
  g.blocksWaveExit = e => e.boss === 'big';
  atChallengeMinute(g);
  assert.equal(g.challenge, null);
  assert.equal(g.enemies.filter(e => e.boss).length, 0);
  assert.ok(g.challengeDeadline > g.time);

  for (let i = 0; i < 60; i++) g.step(.05, { x: 0, z: 0 });
  assert.equal(g.challenge, null);
  assert.equal(g.challengeDeadline, 0);
  assert.equal(g.enemies.filter(e => e.boss).length, 1, 'the single safe arrival is admitted at expiry');
  assert.equal(g.enemies.find(e => e.boss)?.boss, 'mini');
  assert.equal(g.events.some(e => e.kind === 'challengeStart'), false, 'one boss cannot be announced as a pair');
});

test('the challenge deadline freezes while paused', () => {
  const g = game();
  g.obstacles = [{ x: 0, z: 0, r: 100 }];
  atChallengeMinute(g);
  const deadline = g.challengeDeadline;
  g.pause();
  for (let i = 0; i < 100; i++) g.step(.05, { x: 0, z: 0 });
  assert.equal(g.time, 540);
  assert.equal(g.challengeDeadline, deadline);
  assert.equal(g.challenge, null);
});

test('challenge placement rejects locations that block a locked rush or paratrooper escape', () => {
  for (const route of ['rush', 'paraExit']) {
    const g = game();
    const lockedExit = { x: 0, z: 10 };
    if (route === 'rush') g.rush = { exit: lockedExit, at: g.time, length: 1 };
    else g.paraExit = lockedExit;
    const blocked = g.bossCandidate('big', 9, 0, 10);
    blocked.x = 0;
    blocked.z = 10;
    assert.equal(g.blocksWaveExit(blocked), true, 'fixture lies directly on the locked exit');
    const original = g.bossCandidate.bind(g);
    g.bossCandidate = (kind, minute, angle, distance) => {
      if (distance === 12) return { ...blocked, kind, boss: kind, radius: kind === 'big' ? 1.5 : 1 };
      return original(kind, minute, angle, distance);
    };
    atChallengeMinute(g);
    assert.ok(g.challenge, `${route} challenge eventually finds a safe placement`);
    assert.ok(challengeBosses(g).every(e => !g.blocksWaveExit(e)), `${route} exit remains clear of every admitted challenge boss`);
  }
});

test('corner arrivals respect the boundary, props, reaction time and existing bearing', () => {
  for (const x of [-17, 17]) for (const z of [-17, 17]) {
    for (const occupied of [false, true]) {
      const g = game();
      Object.assign(g.player, { x, z });
      g.obstacles = [{ x: x / 2, z: z / 2, r: 2 }];
      if (occupied) {
        g.spawnBoss('mini', 8);
        Object.assign(g.enemies[0], { x: x * .4, z });
      }
      g.nextBossMinute = 9;
      g.time = 540;
      g.scheduleBosses();
      const [a, b] = challengeBosses(g);
      assert.ok((a.x-x)*(b.x-x) + (a.z-z)*(b.z-z) > 0);
      assert.ok(Math.hypot(a.x-b.x, a.z-b.z) >= a.radius+b.radius+.5);
      for (const e of [a,b]) {
        assert.ok(Math.max(Math.abs(e.x), Math.abs(e.z)) <= g.bounds-e.radius);
        assert.ok(Math.hypot(e.x-x, e.z-z) >= e.radius+.42+4.6*.6);
        assert.ok(Math.hypot(e.x-x/2, e.z-z/2) >= e.radius+2);
      }
    }
  }
});

test('only the first post-challenge drop keeps two natural vacancies after a rescue', () => {
  const g = new Game({ coordinatedBosses: true, bossChallenge: true, paratroopers: true });
  g.start();
  g.nextBossMinute = 9;
  g.nextPara = 570;
  g.time = 540;
  g.scheduleBosses();
  g.rescueEnemy(g.enemies[0]);
  g.time = 563.95;
  g.stepPara();
  assert.equal(g.paraReserve, 0);
  g.time = 564;
  g.stepPara();
  assert.equal(g.paraReserve, 2);
  g.time = 570;
  g.stepPara();
  assert.equal(g.airborne.length, 2);
  assert.equal(g.paraReserve, 0);
  g.retirePara();
  g.time = 688;
  g.stepPara();
  assert.equal(g.paraReserve, 0);
});

test('a big-only fallback keeps the first safe position until expiry', () => {
  const g = game();
  g.player.z = -2;
  g.blocksWaveExit = e => e.boss === 'mini' || Math.abs(e.x) < .1;
  g.nextBossMinute = 9;
  g.time = 540;
  g.scheduleBosses();
  assert.equal(g.enemies.length, 0);
  g.time = 543;
  g.scheduleBosses();
  assert.equal(g.challenge, null);
  assert.equal(g.enemies.length, 1);
  const [boss] = g.enemies;
  assert.equal(boss.boss, 'big');
  assert.ok(Math.abs(boss.x - 12*Math.sin(Math.PI/12)) < 1e-6);
  assert.ok(Math.abs(boss.z + 2 - 12*Math.cos(Math.PI/12)) < 1e-6);
});

test('a solo partner follows the existing bearing and skips overlapping positions', () => {
  for (const distance of [6, 12]) {
    const g = game();
    Object.assign(g.player, { x: -2, z: 3 });
    const anchor = g.bossCandidate('mini', 8, Math.PI/2, distance);
    g.admitBoss(anchor);
    g.nextBossMinute = 9;
    g.time = 540;
    g.scheduleBosses();
    const [, partner] = challengeBosses(g);
    const dx = partner.x-g.player.x, dz = partner.z-g.player.z;
    assert.ok(Math.hypot(partner.x-anchor.x, partner.z-anchor.z) >= partner.radius+anchor.radius+.5);
    assert.ok(Math.hypot(dx,dz) >= partner.radius+.42+4.6*.6);
    const deviation = Math.abs(Math.atan2(dz, dx));
    assert.ok(Math.abs(deviation - (distance === 6 ? 0 : Math.PI/12)) < 1e-6);
  }
});

test('a solo boss stays alone when no partner fits by the deadline', () => {
  const g = game();
  g.spawnBoss('big', 8);
  const original = g.enemies[0];
  g.blocksWaveExit = () => true;
  g.nextBossMinute = 9;
  for (const time of [540, 542.75, 543]) {
    g.time = time;
    g.scheduleBosses();
    assert.equal(g.challengeDeadline, time < 543 ? 543 : 0);
    assert.equal(g.challenge, null);
    assert.deepEqual(g.enemies, [original]);
  }
  g.blocksWaveExit = () => false;
  g.time = 544;
  g.scheduleBosses();
  assert.equal(g.enemies.length, 1);
  assert.equal(g.events.some(e => e.kind === 'challengeStart'), false);
});
