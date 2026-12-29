import test from 'node:test';
import assert from 'node:assert/strict';
import { Game, LIMITS, ENEMY_ROLES } from '../core.js';

function game(options = {}) {
  const g = new Game({map: 0, random: () => .5, paratroopers: true, ...options});
  g.start();
  Object.assign(g, {time: 35.95, spawn: 1e6, dropTimer: 1e6, fire: 1e6, magicFire: 1e6});
  g.drops.length = 0;
  return g;
}
function ticks(g, n) {
  for (let i = 0; i < n; i++) g.step(.05);
}
function ground(g, x, z) {
  const e = {id: ++g.serial, x, z, type: 0, angle: 0, hp: 20, speed: 0};
  g.enemies.push(e);
  return e;
}

test('default and opt-out preserve state, including the random stream', () => {
  function run(options) {
    let draws = 0;
    const g = game({...options, random: () => (++draws, .75)});
    ticks(g, 100);
    return [JSON.stringify(g), draws];
  }
  assert.deepEqual(run({paratroopers: undefined}), run({paratroopers: false}));
  assert.equal(game({paratroopers: false}).airborne, undefined);
});

test('each single bolt can trade its ground hit for exactly one ordinary rescue', () => {
  for (const id of ['pulse', 'burst', 'ember', 'shotgun', 'bomber', 'cannon']) {
    const g = game();
    g.equipWeapon(id);
    ticks(g, 14);
    const {x, z} = g.airborne[0];
    const e = ground(g, x, z);
    g.critChance = .25;
    g.fireMain();
    if (['pulse', 'burst', 'ember'].includes(id)) {
      assert.equal(g.airborne.length, 1);
      assert.equal(g.bullets.length, 0);
      assert.equal(g.critMeter, .25);
      assert.equal(g.saved, 1);
      assert.equal(g.exp, 1);
      assert.equal(g.magic.charge, 1);
      assert.equal(g.rescued.length, 1);
      assert.ok(g.airShot.y > g.muzzleOffset.y);
      ticks(g, 10);
      assert.equal(e.hp, 20);
      assert.equal(g.airShot, null);
    } else {
      assert.equal(g.airborne.length, 2);
      assert.ok(g.bullets.length || g.bombs.length);
    }
  }
});

test('burst retargets every bolt and protects the player when a threat approaches', () => {
  const g = game();
  g.equipWeapon('burst');
  ticks(g, 13);
  g.fire = 0;
  ticks(g, 1);
  assert.equal(g.airborne.length, 1);
  const e = ground(g, g.player.x, g.player.z + 1);
  ticks(g, 2);
  assert.equal(g.airborne.length, 1);
  assert.ok(e.hp < 20);
  g.enemies.length = 0;
  ticks(g, 2);
  assert.equal(g.saved, 2);
});

test('ground magic, mine, burn, ally and contact do not reach airborne targets', () => {
  const g = game();
  ticks(g, 1);
  const [a, b] = g.airborne;
  Object.assign(a, {x: 0, z: 4, burn: 1, burnPower: 100});
  Object.assign(b, {x: 0, z: 5});
  const e = ground(g, 0, 5);
  g.player.angle = 0;
  g.castMagic();
  assert.ok(e.hp < 20);
  g.bombs.push({x: 0, z: 5, life: .01, radius: 3, damage: 3});
  g.allies.push({id: 1, boss: 'mini', x: 0, z: 5, life: 10, orbit: 0, cooldown: 0, rescues: 0});
  ticks(g, 1);
  assert.ok(g.events.some(ev => ev.kind === 'allyShot'));
  assert.ok(g.events.some(ev => ev.kind === 'explosion'));
  assert.equal(g.player.hp, 5);
  assert.equal(a.burn, 1);
  assert.equal(b.hp, undefined);
  assert.equal(g.airborne.length, 2);
  assert.equal(g.saved, 0);
});

test('no eviction at cap, two natural vacancies are reserved, expired windows skip', () => {
  const g = game();
  for (let i = 0; i < LIMITS.enemies; i++) ground(g, 10, 10);
  ticks(g, 1);
  assert.equal(g.airborne.length, 0);
  assert.equal(g.enemies.length, 90);
  g.enemies.splice(0, 2);
  g.spawnEnemy();
  ticks(g, 5);
  g.spawnEnemy();
  g.deployPara();
  assert.equal(g.airborne.length, 2);
  assert.equal(g.enemies.length, 88);
  ticks(g, 60);
  assert.equal(g.enemies.length, 90);
  const blocked = game({obstacles: [{x: 0, z: 4, r: 100}]});
  ticks(blocked, 201);
  assert.equal(blocked.airborne.length, 0);
  assert.equal(blocked.paraReserve, 0);
  assert.equal(blocked.nextPara, 90);
});

test('wall and corner drops avoid the first obstructed spot and stay on the map', () => {
  for (const [x, z] of [[0,4],[17,17],[-17,17],[17,-17],[-17,-17],[17,0]]) {
    const o = {x: x + 2.1, z: z - 4.2 * Math.sin(Math.PI / 3), r: 1};
    const g = game({obstacles: [o]});
    Object.assign(g.player, {x, z});
    ticks(g, 1);
    assert.equal(g.airborne.length, 2);
    for (const e of g.airborne) {
      assert.ok(Math.max(Math.abs(e.x), Math.abs(e.z)) <= g.bounds - .6);
      assert.ok(Math.hypot(e.x-o.x, e.z-o.z) >= o.r + .6);
    }
  }
});

test('boss, pending boss, rush warning and rush defer without consuming the vacancy budget', () => {
  for (const blocker of [{pendingBoss: {kind: 'mini'}}, {rush: {}}, {rush: {active: true}}, {rushReserve: 5}, {boss: true}]) {
    const g = game();
    if (blocker.boss) g.spawnBoss('mini', 1);
    else Object.assign(g, blocker);
    // Isolate the scheduler so pending bosses and warnings stay pending.
    for (const time of [36, 47, 49]) {
      g.time = time;
      g.stepPara();
      assert.equal(g.nextPara, 36);
      assert.equal(g.paraReserve, 0);
      assert.equal(g.airborne.length, 0);
    }
    Object.assign(g, {pendingBoss: null, rush: null, rushReserve: 0});
    g.enemies.length = 0;
    ticks(g, 59);
    assert.equal(g.airborne.length, 0);
    ticks(g, 1);
    assert.equal(g.airborne.length, 2);
    assert.equal(g.nextPara, 90);
    // A delayed first wave pushes the next one out to at least 52 + 54.
    ticks(g, 130);
    g.enemies.length = 0; // Isolate timing from contact after the pair becomes ordinary.
    g.time = 89.95;
    g.nextBossMinute = 2;
    ticks(g, 320);
    assert.equal(g.airborne.length, 0);
    assert.equal(g.nextPara, 90);
    ticks(g, 1);
    assert.equal(g.airborne.length, 2);
  }
});

test('delayed wave needs a full landing window before a boss or rush warning', () => {
  for (const time of [54, 262]) {
    const g = game({dasherRush: true});
    g.nextBossMinute = time === 54 ? 1 : 5;
    g.nextPara = time === 54 ? 36 : 210;
    g.time = time;
    g.stepPara();
    assert.equal(g.airborne.length, 0);
    assert.equal(g.paraReserve, 0);
    assert.ok(g.nextPara < time);
  }
});

test('repeated conflicts reset the respite and fold overdue slots into a single pair', () => {
  const g = game();
  g.nextBossMinute = 4;
  g.time = 208;
  g.rush = {active: true};
  g.stepPara();
  g.rush = null;
  g.time = 210;
  g.spawnBoss('mini', 3);
  g.stepPara();
  g.enemies.length = 0;
  ticks(g, 59);
  assert.equal(g.airborne.length, 0);
  ticks(g, 1);
  assert.deepEqual(g.airborne.map(e => e.type), [2, 3]);
  assert.equal(g.nextPara, 330);
});

test('pause freezes descent, landing locks a full windup then one straight dash', () => {
  const g = game();
  ticks(g, 1);
  const [e] = g.airborne;
  assert.equal(g.nextPara, 90);
  g.pause();
  ticks(g, 100);
  assert.equal(e.y, 4.5);
  g.resume();
  ticks(g, 60);
  assert.equal(g.airborne.length, 0);
  assert.ok(g.enemies.includes(e));
  assert.equal(e.dash.phase, 'windup');
  assert.equal(e.dash.t, ENEMY_ROLES.dasher.windup);
  const {x,z,dx,dz} = e.dash;
  g.player.z += 2;
  ticks(g, 15);
  assert.equal(e.dash.phase, 'windup');
  ticks(g, 4);
  assert.equal(e.dash.phase, 'dash');
  assert.ok(Math.hypot(e.x-x,e.z-z) > 0);
  assert.ok(Math.abs((e.x-x)*dz - (e.z-z)*dx) < 1e-8);
  ticks(g, 40);
  assert.equal(e.role, undefined);
  assert.equal(g.dashes, 2);
  const ending = game();
  ticks(ending, 14);
  ending.fireMain();
  ending.end('fallen');
  assert.equal(ending.airborne.length, 0);
  assert.equal(ending.airShot, null);
});
