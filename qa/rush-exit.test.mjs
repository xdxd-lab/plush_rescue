import test from 'node:test';
import assert from 'node:assert/strict';
import {Game} from '../core.js';

function setup() {
  const g = new Game({map: 0, random: () => 0, dasherRush: true, paratroopers: true});
  g.start();
  Object.assign(g, {time: 268, nextBossMinute: 5, spawn: Infinity, dropTimer: Infinity,
    fire: Infinity, magicFire: Infinity});
  return g;
}

test('a boss arriving against the wall cannot spawn across a fixed rush exit', () => {
  const g = setup();
  Object.assign(g.player, {x: 0, z: 11});
  // A row travelling along -x leaves an exit towards the +z wall. A roll of zero
  // would put the boss at z=16.5, within touching distance as it approaches.
  const plan = g.planRush(Math.PI);
  assert.ok(plan.exit.z > 14.5);
  g.rush = {...plan, at: 270, active: false};
  g.spawnBoss('big', 4);
  const boss = g.enemies.find(e => e.boss);
  assert.ok(Math.hypot(boss.x - plan.exit.x, boss.z - plan.exit.z) > boss.radius + .42 + 2.8 * boss.speed);
  assert.equal(g.rush.exit, plan.exit);
});

test('contact before reaction time retries without promising an unsafe exit', () => {
  const g = setup();
  g.spawnBoss('mini', 4);
  const boss = g.enemies.find(e => e.boss);
  Object.assign(boss, {x: g.player.x, z: g.player.z + 1.6});
  g.stepRush();
  assert.equal(g.rush, null);
  assert.equal(g.rushReserve, 0);
  boss.z += 6;
  g.time += .25;
  g.stepRush();
  assert.equal(g.rush.at, 270.25);
});

test('overdue slots fold once and boss skills resume after the last lane', () => {
  const g = setup();
  g.time = 518;
  g.nextBossMinute = 9;
  g.spawnBoss('mini', 8);
  const boss = g.enemies.find(e => e.boss);
  boss.skillTimer = 0;
  boss.z = g.player.z + 8;
  g.stepRush();
  assert.equal(g.rush.at, 520);
  g.time = 520;
  g.stepRush();
  assert.equal(g.nextRush, 630);
  assert.equal(g.rushWarningAt(), 638);
  g.stepBossSkills(.05);
  assert.equal(g.hazards.length, 0);
  g.time = 521;
  g.stepRush();
  g.stepRush();
  assert.equal(g.rush, null);
  g.stepBossSkills(.05);
  assert.equal(g.hazards.length, 1);
});
