import test from 'node:test';
import assert from 'node:assert/strict';
import { Game } from '../core.js';

function setup(kinds, sameKindPacing = true, map = 0, coordinatedBosses = true) {
  const g = new Game({ random: () => .5, map, coordinatedBosses, sameKindPacing });
  g.start();
  Object.assign(g.player, { x: 0, z: 0 });
  for (const [i, kind] of kinds.entries()) {
    g.spawnBoss(kind, 3);
    Object.assign(g.enemies.at(-1), { x: i ? 9 : -9, z: 0, skillTimer: 0 });
  }
  return g;
}

function tick(g, dt = .05) {
  g.time += dt;
  const serial = g.serial;
  g.stepBossSkills(dt);
  return g.hazards.find(h => h.id > serial)?.ownerId;
}

for (const kind of ['big', 'mini']) {
  test(kind + ' pair spaces successful casts but retains turn order', () => {
    const g = setup([kind, kind]);
    const casts = [];
    for (let i = 0; i < 400; i++) {
      const owner = tick(g);
      if (owner) casts.push([owner, g.time]);
      assert.ok(new Set(g.hazards.map(h => h.ownerId)).size <= 1);
    }
    assert.ok(casts.length >= 5);
    for (const [i, [owner, time]] of casts.entries()) {
      assert.equal(owner, g.enemies[i%2].id);
      if (i) assert.ok(Math.abs(time - casts[i-1][1] - (kind === 'big' ? 3.7 : 4.45)) < 1e-6);
    }
  });

  test(kind + ' rescue cancels pacing immediately, including same-frame rescue and replacement', () => {
    for (const delay of [0, 42]) for (const replacement of [null, 'big', 'mini']) {
      const g = setup([kind, kind]);
      const [a, b] = g.enemies;
      assert.equal(tick(g), a.id);
      for (let i = 0; i < delay; i++) assert.equal(tick(g), undefined);
      g.rescueEnemy(a);
      if (replacement) assert.ok(g.spawnBoss(replacement, 4));
      assert.equal(tick(g), b.id);
    }
  });
}

test('single and mixed casts, timers and circles match on every step', () => {
  for (const kinds of [['big'], ['mini'], ['big','mini'], ['mini','big']]) {
    const a = setup(kinds), b = setup(kinds, false);
    for (let i = 0; i < 1800; i++) {
      a.paraExit = b.paraExit = i%250 < 20 ? { x: 2, z: 1 } : null;
      assert.equal(tick(a), tick(b));
      assert.deepEqual(a.hazards, b.hazards);
      assert.deepEqual(a.enemies, b.enemies);
    }
  }
});

test('pacing needs coordination, freezes on pause and starts fresh on restart or map change', () => {
  const pair = ['big','big'];
  const independent = setup(pair, true, 0, false);
  tick(independent);
  assert.equal(new Set(independent.hazards.map(h => h.ownerId)).size, 2);
  const g = setup(pair);
  tick(g);
  g.pause();
  for (let i = 0; i < 100; i++) g.step(.05);
  assert.equal(g.time, .05);
  g.resume();
  for (let i = 0; i < 42; i++) assert.equal(tick(g), undefined);
  for (const map of [0, 1, 2]) {
    const fresh = setup(pair, true, map);
    assert.equal(tick(fresh), fresh.enemies[0].id);
  }
});

test('pacing keeps the rush warning clear and waits through descent and landing', () => {
  const g = setup(['mini','mini']);
  g.nextRush = 270;
  g.time = 261.95;
  assert.ok(tick(g));
  for (let i = 0; i < 119; i++) assert.equal(tick(g), undefined);
  assert.equal(g.hazards.length, 0);
  g.rush = {};
  assert.equal(tick(g), undefined);
  g.rush = null;
  g.nextRush = 390;
  g.airborne = [{}];
  assert.equal(tick(g), undefined);
  g.airborne = [];
  g.paraExit = { x: 1, z: 2 };
  assert.equal(tick(g), undefined);
  g.paraExit = null;
  assert.equal(tick(g), g.enemies[1].id);
});

test('a blocked mixed big and mini pair keeps each original retry cooldown', () => {
  const g = setup(['big', 'mini']);
  g.bounds = 1.4;
  tick(g);
  assert.equal(g.enemies[0].skippedCast, true);
  assert.equal(g.enemies[0].skillTimer, 4.5);
  tick(g);
  assert.equal(g.enemies[1].skippedCast, true);
  assert.equal(g.enemies[1].skillTimer, 5.5);
});

test('a blocked mini turn does not stack a full personal cooldown on the shared wait', () => {
  const g = setup(['mini', 'mini']);
  assert.equal(tick(g), g.enemies[0].id);
  g.bounds = 1.4;
  let idle = 0;
  while (idle < 187 && !tick(g)) idle++;
  assert.ok(idle <= 186, 'next cast within 9.30 idle seconds');
  assert.equal(g.hazards[0].radius, .5);
  assert.equal(g.hazards[0].ownerId, g.enemies[1].id);
});
