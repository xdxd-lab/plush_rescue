import test from 'node:test';
import assert from 'node:assert/strict';
import { Game } from '../core.js';

function game() {
  const g = new Game({ random: () => .5, trioChallenge: true, bossChallenge: true });
  g.start();
  Object.assign(g.player, { x: 0, z: 0 });
  g.time = 900;
  g.nextBossMinute = 15;
  return g;
}

test('third-boss candidates stay in the forward half-plane of both incumbents', () => {
  const g = game();
  const a = g.bossCandidate('mini', 14, 0, 9);
  const b = g.bossCandidate('mini', 14, Math.PI, 9);
  g.admitBoss(a);
  g.admitBoss(b);
  // Leave only the lower half-plane open. Candidate directions beyond 90°
  // from either incumbent would fit geometrically but must be angle-filtered.
  g.blocksWaveExit = e => e.z >= -1e-9;
  g.scheduleBosses();
  assert.equal(g.enemies.length, 2, 'opposed incumbents have no legal third position in this layout');
  assert.equal(g.trio, null, 'the challenge must keep retrying instead of admitting a rear candidate');
});

test('rescuing one of three same-kind bosses keeps the remaining shared cast interval', () => {
  const g = game();
  g.scheduleBosses();
  assert.equal(g.enemies.length, 3);
  for (const e of g.enemies) {
    e.boss = 'mini';
    e.x = 0;
    e.z = 8;
    e.skillTimer = 0;
  }
  const [a, b, c] = g.enemies;
  g.trio = { ids: [a.id, b.id, c.id], remaining: [a.id, b.id, c.id], added: 3 };
  g.time = 901;
  g.stepBossSkills(.05);
  assert.equal(g.hazards[0]?.ownerId, a.id);
  const readyAt = g.sameKindReadyAt;
  assert.ok(readyAt > g.time);
  g.rescueEnemy(a);
  assert.equal(g.sameKindReadyAt, readyAt, 'a surviving same-kind pair retains the pending interval');
  g.hazards.length = 0;
  b.skillTimer = c.skillTimer = 0;
  while (g.time + .05 < readyAt - 1e-6) {
    g.time += .05;
    const before = g.serial;
    g.stepBossSkills(.05);
    assert.equal(g.hazards.some(h => h.id > before), false, 'neither survivor casts before the shared interval expires');
  }
  g.time = readyAt;
  const before = g.serial;
  g.stepBossSkills(.05);
  assert.ok(g.hazards.some(h => h.id > before && [b.id, c.id].includes(h.ownerId)), 'a survivor casts once the interval expires');
});
