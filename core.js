import { WEAPONS, MAIN_WEAPONS, OFFHAND_WEAPONS, weaponMultiplier } from './weapons.js';
export const LIMITS = {
  enemies: 90,
  bullets: 100,
  rescued: 24,
  particles: 100,
  drops: 16,
  bombs: 12,
  bosses: 2,
  hazards: 8,
  duration: 1200
};
export const PROJECTILE = Object.freeze({ speed: 16, life: 1.2 });
export const SPAWN_MULTIPLIER = 4;
export const ENEMY_HP_MULTIPLIER = 4;
export function enemyHealth(time) {
  return ENEMY_HP_MULTIPLIER * (2 + Math.floor(time / 90));
}
export function bossHealth(kind, time) {
  return enemyHealth(time) * (kind === 'big' ? 40 : 12);
}
export function bossKind(minute) {
  return minute % 3 === 0 ? 'big' : 'mini';
}
// A rescued boss shrinks into a small helper for ALLY.duration seconds of game
// time (frozen while paused or choosing), then leaves happily over ALLY.leave.
// Damage is a small share of the current enemy health: symbolic, not a weapon.
// No capacity cap: only challenge minutes admit multiple arrivals, so few helpers
// overlap and every helper serves its full time. Allies never call this.random().
export const ALLY = Object.freeze({
  duration: 30,
  leave: 0.8,
  orbit: 1.7,
  speed: 6.5,
  range: 6,
  interval: 0.7,
  firstShot: 0.5,
  share: Object.freeze({ mini: 0.1, big: 0.15 })
});
// Enemy variety: two behaviours on the existing four plush species (e.role; no
// new type). Both are telegraphed and dodgeable. A spitter keeps its distance,
// flashes (aim), then lobs a ground warning whose ring equals its hit area.
// A dasher stops, locks a direction (the lane is shown and fills), dashes in a
// straight line, then rests. At most maxAlive of each role at once keeps the
// warnings few. enemyVariety:false draws no extra random numbers.
export const ENEMY_ROLES = Object.freeze({
  start: 30,
  maxAlive: 8,
  chance: Object.freeze({ base: 0.04, perSecond: 1 / 3000, max: 0.12 }),
  spitter: Object.freeze({
    keep: 6.5,
    band: 0.6,
    range: 11,
    aim: 0.45,
    cooldown: 4.2,
    first: 2,
    radius: 1.1,
    windup: 0.9,
    duration: 0.3,
    damage: 1,
    reserve: 3
  }),
  dasher: Object.freeze({
    trigger: 5.5,
    windup: 0.8,
    dash: 0.4,
    speed: 11,
    recover: 1,
    cooldown: 3.5,
    first: 1
  })
});
// Each role's share of new spawns: none before ENEMY_ROLES.start seconds.
export function roleChance(time) {
  const c = ENEMY_ROLES.chance;
  return time < ENEMY_ROLES.start
    ? 0
    : Math.min(c.max, c.base + (time - ENEMY_ROLES.start) * c.perSecond);
}
// Five touching strips. The player's centre is tested against the same
// footprint the renderer paints, including the leading and trailing edges.
export const RUSH = Object.freeze({ first: 270, interval: 120, width: 1.2, reach: .6, speed: 12, warning: 2 });
export const PARA_WINDUP = 1.5;
export function dashLength() {
  const d = ENEMY_ROLES.dasher;
  return d.speed * d.dash;
}
// Integrate the remaining straight run from the last frost hit. A hit
// during a dash must never move the plush backwards along its strip.
function paraDistance(s, time) {
  const t = Math.max(0, time - (s.slowAt ?? s.at));
  const slowed = Math.min(t, s.slowFor ?? 0);
  return (s.slowTravel ?? 0) + (t - .55 * slowed) * ENEMY_ROLES.dasher.speed;
}
export function spawnInterval(time) {
  return Math.max(0.18, 1.05 - time / 500) / SPAWN_MULTIPLIER;
}
// Solve the interception from the rotating, off-centre muzzle, not the body.
// Bolts have world-space velocity: the shooter's motion is NOT inherited.
export function interceptTarget(player, target, velocity, muzzle = { x: 0, z: 0.6 }) {
  const rx = target.x - player.x,
    rz = target.z - player.z,
    vx = velocity.x,
    vz = velocity.z;
  const mx = muzzle.x,
    mz = muzzle.z,
    s = PROJECTILE.speed;
  if (Math.hypot(rx, rz) <= Math.hypot(mx, mz) + 0.6) return { angle: Math.atan2(rx, rz), time: 0 };
  const a = vx * vx + vz * vz - s * s,
    b = 2 * (rx * vx + rz * vz - mz * s),
    c = rx * rx + rz * rz - mx * mx - mz * mz;
  let roots = [];
  if (Math.abs(a) < 1e-10) {
    if (Math.abs(b) > 1e-10) roots = [-c / b];
  } else {
    const disc = b * b - 4 * a * c;
    if (disc >= 0) {
      const q = Math.sqrt(disc);
      roots = [(-b - q) / (2 * a), (-b + q) / (2 * a)];
    }
  }
  const time = roots
    .filter(t => Number.isFinite(t) && t >= 0 && t <= PROJECTILE.life)
    .sort((a, b) => a - b)[0];
  if (time === undefined) return null;
  return {
    time,
    angle: Math.atan2(rx + vx * time, rz + vz * time) - Math.atan2(mx, mz + s * time)
  };
}
export const UPGRADES = [
  { id: 'power', icon: '✦', name: '暖心光束', description: '光束力量 +35%' },
  { id: 'rate', icon: 'ϟ', name: '星光連發', description: '發射速度 +20%' },
  { id: 'speed', icon: '➜', name: '輕盈腳步', description: '移動速度 +15%，恢復 1 顆心' },
  { id: 'heart', icon: '♡', name: '柔軟守護', description: '最大生命 +1，恢復 2 顆心' },
  { id: 'magnet', icon: '◎', name: '棉花磁鐵', description: '拾取範圍 +50%' },
  { id: 'crit', icon: '★', name: '幸運星星', description: '暴擊率 +12%，暴擊傷害 ×2' },
  { id: 'reach', icon: '❀', name: '擁抱圈圈', description: '副手魔法範圍 +15%' },
  { id: 'guard', icon: '☁', name: '安心毛毯', description: '受傷後無敵時間 +0.35 秒' }
];
// upgradeVariety:false keeps V11: the first four upgrades, always offered in this
// order, and no extra random draws. With variety, each level-up deals four of the
// upgrades that can still grow (one partial shuffle, four draws), in table order.
export const BASE_UPGRADE_IDS = Object.freeze(['power', 'rate', 'speed', 'heart']);
export const UPGRADE_CHOICES = 4;
export const UPGRADE_CAPS = Object.freeze({
  fireInterval: 0.075,
  speed: 8,
  maxHp: 12,
  pickupRange: 2.6,
  critChance: 0.48,
  magicReach: 1.6,
  invulnTime: 2.3
});
export function upgradeCanGrow(game, id) {
  const p = game.player,
    c = UPGRADE_CAPS;
  if (id === 'power') return true;
  if (id === 'rate') return game.fireInterval > c.fireInterval + 1e-6;
  if (id === 'speed') return p.speed < c.speed - 1e-6 || p.hp < p.maxHp;
  if (id === 'heart') return p.maxHp < c.maxHp || p.hp < p.maxHp;
  if (id === 'magnet') return game.pickupRange < c.pickupRange - 1e-6;
  if (id === 'crit') return game.critChance < c.critChance - 1e-6;
  if (id === 'reach') return game.magicReach < c.magicReach - 1e-6;
  if (id === 'guard') return game.invulnTime < c.invulnTime - 1e-6;
  return false;
}
export function healthLabel(hp, maxHp) {
  return maxHp > 6
    ? `♥ ${Math.max(0, hp)} / ${maxHp}`
    : '♥'.repeat(Math.max(0, hp)) + '♡'.repeat(maxHp - Math.max(0, hp));
}
// Return the first intersection along a finite segment, including a start point
// already inside the target. This avoids tunnelling at low frame rates.
export function segmentCircleHit(ax, az, bx, bz, cx, cz, r) {
  const dx = bx - ax,
    dz = bz - az,
    fx = ax - cx,
    fz = az - cz,
    c = fx * fx + fz * fz - r * r;
  if (c <= 0) return 0;
  const a = dx * dx + dz * dz;
  if (a < 1e-14) return null;
  const b = 2 * (fx * dx + fz * dz),
    disc = b * b - 4 * a * c;
  if (disc < 0) return null;
  const t = (-b - Math.sqrt(disc)) / (2 * a);
  return t >= -1e-10 && t <= 1 + 1e-10 ? Math.max(0, Math.min(1, t)) : null;
}
function nearestSegmentHit(enemies, ax, az, bx, bz, motions = null, fraction = 1) {
  let hit = null;
  for (let index = 0; index < enemies.length; index++) {
    const enemy = enemies[index],
      motion = motions?.get(enemy),
      t = segmentCircleHit(
        ax,
        az,
        bx - (motion?.dx || 0) * fraction,
        bz - (motion?.dz || 0) * fraction,
        enemy.x,
        enemy.z,
        (enemy.radius ?? 0.38) + 0.22
      );
    if (t === null) continue;
    const distance = (enemy.x - ax) ** 2 + (enemy.z - az) ** 2;
    if (!hit || t < hit.t - 1e-10 || (Math.abs(t - hit.t) < 1e-10 && distance < hit.distance))
      hit = { index, enemy, t, distance };
  }
  return hit;
}
function followingParaSlot(slot) {
  return slot === 36 ? 90 : slot + 120;
}

export class Game {
  constructor({
    random = Math.random,
    map = null,
    obstacles = [],
    muzzleOffset = { x: 0, y: 0.65, z: 0.6 },
    autoEquip = false,
    heroId = 'pudding',
    bossAllies = true,
    upgradeVariety = true,
    enemyVariety = true,
    dasherRush = false,
    coordinatedBosses = false,
    sameKindPacing = false,
    bossChallenge = false,
    trioChallenge = false,
    paratroopers = false
  } = {}) {
    this.spits = 0;
    this.dashes = 0;
    this.bossAllies = Boolean(bossAllies);
    this.upgradeVariety = Boolean(upgradeVariety);
    this.enemyVariety = Boolean(enemyVariety);
    // Opt in at the game entry point. Legacy simulations keep their exact state.
    if (trioChallenge) {
      coordinatedBosses = sameKindPacing = true;
      this.trio = null;
      this.trioDeadline = this.trioRetry = 0;
    }
    if (coordinatedBosses) this.coordinatedBosses = true;
    if (coordinatedBosses && sameKindPacing) this.sameKindReadyAt = 0;
    if (coordinatedBosses && bossChallenge) {
      this.challenge = null;
      this.challengeDeadline = this.challengeRetry = 0;
    }
    if (dasherRush) {
      this.nextRush = RUSH.first;
      this.rush = null;
      this.rushReserve = 0;
      this.rushRetry = 0;
      this.rushDeadline = 0;
      this.rushWaitSince = 0;
    }
    if (paratroopers) {
      // Teach the drop before the first boss. Later waves alternate with rushes.
      this.nextPara = 36;
      this.paraRetry = 0;
      this.paraDeadline = 0;
      this.paraReserve = 0;
      this.paraUntil = 0;
      this.paraExit = null;
      this.airborne = [];
      this.airShot = null;
    }
    this.upgradePool = this.upgradeVariety ? UPGRADES.map(u => u.id) : [...BASE_UPGRADE_IDS];
    this.upgradeChoices = [...BASE_UPGRADE_IDS];
    this.pickupRange = 0.95;
    this.critChance = 0;
    this.critMeter = 0;
    this.crits = 0;
    this.magicReach = 1;
    this.invulnTime = 1.25;
    this.allies = [];
    this.allySerial = 0;
    this.allyRescues = 0;
    this.heroId = heroId === 'polar' ? 'polar' : 'pudding';
    this.muzzleOffset = { ...muzzleOffset };
    this.random = random;
    this.map = map ?? Math.min(2, Math.floor(random() * 3));
    this.obstacles = obstacles;
    this.bounds = 18;
    this.status = 'ready';
    this.time = 0;
    this.player = { x: 0, z: 4, hp: 5, maxHp: 5, speed: 4.6, angle: Math.PI };
    this.enemies = [];
    this.bullets = [];
    this.rescued = [];
    this.events = [];
    this.level = 1;
    this.exp = 0;
    this.nextExp = 8;
    this.saved = 0;
    this.power = 1;
    this.fireInterval = 0.28;
    this.fire = 0;
    this.spawn = 0.2 / SPAWN_MULTIPLIER;
    this.targetId = null;
    this.invuln = 0;
    this.serial = 0;
    this.reason = '';
    this.loadout = { main: 'pulse', offhand: 'moonfan' };
    this.twoHanded = null;
    this.twoHandedWeapon = null;
    this.weaponLevels = Object.fromEntries(
      Object.keys(WEAPONS).map(id => [id, id === 'pulse' || id === 'moonfan' ? 1 : 0])
    );
    this.magicByWeapon = Object.fromEntries(
      OFFHAND_WEAPONS.map(id => [id, { charge: 0, goal: 12, evolved: false }])
    );
    this.magic = this.magicByWeapon.moonfan;
    this.magicFire = 3;
    this.nextBossMinute = 1;
    this.pendingBoss = null;
    this.hazards = [];
    this.drops = [];
    this.bombs = [];
    this.pendingPickup = null;
    this.autoEquip = Boolean(autoEquip);
    this.dropTimer = 18;
    this.burstLeft = 0;
    this.burstTimer = 0;
  }
  start() {
    if (this.status === 'ready') {
      this.status = 'running';
      for (const [weaponId, dx, dz] of [
        ['shotgun', -2.7, 0],
        ['burst', 2.7, 0],
        ['frostwand', 0, -3.2],
        ['ember', -3.4, -3.4],
        ['bomber', 3.4, -3.4],
        ['cannon', 0, 4]
      ])
        this.addDrop({ kind: 'weapon', weaponId, x: this.player.x + dx, z: this.player.z + dz });
    }
  }
  pause() {
    if (this.status === 'running') this.status = 'paused';
  }
  resume() {
    if (this.status === 'paused') this.status = 'running';
  }
  end(reason) {
    this.reason = reason;
    this.status = 'ended';
    if (this.airborne) {
      this.retirePara();
      this.nextPara = Infinity;
    }
    if (this.nextRush !== undefined) {
      this.retireRush();
      this.nextRush = Infinity;
    }
    this.pendingPickup = null;
    this.burstLeft = 0;
  }
  applyUpgrade(id) {
    if (id === 'power') this.power *= 1.35;
    else if (id === 'rate') this.fireInterval = Math.max(UPGRADE_CAPS.fireInterval, this.fireInterval * 0.8);
    else if (id === 'speed') {
      this.player.speed = Math.min(UPGRADE_CAPS.speed, this.player.speed * 1.15);
      this.player.hp = Math.min(this.player.maxHp, this.player.hp + 1);
    } else if (id === 'heart') {
      this.player.maxHp = Math.min(UPGRADE_CAPS.maxHp, this.player.maxHp + 1);
      this.player.hp = Math.min(this.player.maxHp, this.player.hp + 2);
    } else if (!this.upgradeVariety) return false;
    else if (id === 'magnet')
      this.pickupRange = Math.min(UPGRADE_CAPS.pickupRange, this.pickupRange * 1.5);
    else if (id === 'crit')
      this.critChance = Math.min(UPGRADE_CAPS.critChance, this.critChance + 0.12);
    else if (id === 'reach')
      this.magicReach = Math.min(UPGRADE_CAPS.magicReach, this.magicReach * 1.15);
    else if (id === 'guard')
      this.invulnTime = Math.min(UPGRADE_CAPS.invulnTime, this.invulnTime + 0.35);
    else return false;
    return true;
  }
  upgrade(id) {
    if (this.status !== 'upgrade' || !this.upgradeChoices.includes(id) || !this.applyUpgrade(id))
      return;
    this.continueChoices();
  }
  dealUpgradeChoices() {
    if (!this.upgradeVariety) {
      this.upgradeChoices = [...BASE_UPGRADE_IDS];
      return this.upgradeChoices;
    }
    const pool = this.upgradePool.filter(id => upgradeCanGrow(this, id)),
      order = this.upgradePool;
    if (pool.length < UPGRADE_CHOICES)
      for (const id of order)
        if (pool.length < UPGRADE_CHOICES && !pool.includes(id)) pool.push(id);
    for (let i = 0; i < UPGRADE_CHOICES; i++) {
      const j = i + Math.min(pool.length - 1 - i, Math.floor(this.random() * (pool.length - i)));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    this.upgradeChoices = pool
      .slice(0, UPGRADE_CHOICES)
      .sort((a, b) => order.indexOf(a) - order.indexOf(b));
    return this.upgradeChoices;
  }
  // Deterministic crits: the chance fills a meter on every main shot, so no random draw is used.
  critMultiplier() {
    if (!(this.critChance > 0)) return 1;
    this.critMeter += this.critChance;
    if (this.critMeter < 1) return 1;
    this.critMeter -= 1;
    this.crits++;
    return 2;
  }
  continueChoices() {
    this.status = 'running';
    if (this.exp >= this.nextExp) this.levelUp();
    else this.collectDrops();
  }
  addDrop(data) {
    if (this.drops.length >= LIMITS.drops) return null;
    if (
      (data.kind === 'weapon' && !WEAPONS[data.weaponId]) ||
      (data.kind === 'upgrade' && !this.upgradePool.includes(data.upgradeId))
    )
      return null;
    if (data.kind !== 'weapon' && data.kind !== 'upgrade') return null;
    const d = { ...data, id: ++this.serial, life: 35 };
    this.move(d, 0, 0, 0.5);
    this.drops.push(d);
    return d;
  }
  chargeMagic(amount) {
    if (this.twoHanded) return;
    this.magic.charge = Math.min(this.magic.goal, this.magic.charge + amount);
    if (this.magic.charge >= this.magic.goal) this.magic.evolved = true;
  }
  weaponLevel(id) {
    return Math.max(1, this.weaponLevels[id] ?? 0);
  }
  weaponPower(id) {
    return weaponMultiplier(this.weaponLevel(id));
  }
  strengthenWeapon(id) {
    if (!WEAPONS[id]) return null;
    const before = this.weaponLevels[id] ?? 0;
    this.weaponLevels[id] = before + 1;
    return { before, after: this.weaponLevels[id] };
  }
  equipWeapon(id) {
    const weapon = WEAPONS[id];
    if (!weapon) return false;
    if (weapon.slot === 'twohand') {
      this.twoHandedWeapon = id;
      this.twoHanded = id;
      this.burstLeft = 0;
      return true;
    }
    this.twoHanded = null;
    this.loadout[weapon.slot] = id;
    if (weapon.slot === 'main') this.burstLeft = 0;
    else {
      this.magic = this.magicByWeapon[id];
      this.magicFire = Math.max(this.magicFire, 0.6);
    }
    return true;
  }
  stowTwoHanded() {
    if (this.status !== 'running' && this.status !== 'paused') return false;
    if (!this.twoHanded) return false;
    this.twoHanded = null;
    this.burstLeft = 0;
    return true;
  }
  toggleTwoHanded() {
    if ((this.status !== 'running' && this.status !== 'paused') || !this.twoHandedWeapon)
      return false;
    this.twoHanded = this.twoHanded ? null : this.twoHandedWeapon;
    this.burstLeft = 0;
    return true;
  }
  // Applies one drop already removed from this.drops. Returns true when it opened
  // the pickup comparison, so serialized pickups stop until the player decides.
  takeDrop(drop) {
    if (drop.kind === 'upgrade') {
      this.applyUpgrade(drop.upgradeId);
      this.events.push({ kind: 'skill', x: drop.x, z: drop.z, upgradeId: drop.upgradeId });
      return false;
    }
    const levelChange = this.strengthenWeapon(drop.weaponId);
    if (this.autoEquip) {
      this.equipWeapon(drop.weaponId);
      return false;
    }
    this.pendingPickup = { ...drop, levelChange, slot: WEAPONS[drop.weaponId].slot };
    this.status = 'pickup';
    return true;
  }
  collectDrops() {
    if (this.status !== 'running') return;
    for (let i = 0; i < this.drops.length; ) {
      const drop = this.drops[i];
      if (Math.hypot(drop.x - this.player.x, drop.z - this.player.z) > this.pickupRange) {
        i++;
        continue;
      }
      this.drops.splice(i, 1);
      if (this.takeDrop(drop)) return;
    }
  }
  // A deliberate tap on a drop. V12.1.1: there is no distance limit; the
  // presentation layer only offers drops that are actually on screen. An expired
  // drop is never taken. Proximity pickup (collectDrops) stays as is.
  tapPickup(id) {
    if (this.status !== 'running') return false;
    const index = this.drops.findIndex(drop => drop.id === id);
    if (index < 0) return false;
    const drop = this.drops[index];
    if (!(drop.life > 0)) return false;
    this.drops.splice(index, 1);
    this.takeDrop(drop);
    return true;
  }
  resolvePickup(replace) {
    if (this.status !== 'pickup' || !this.pendingPickup) return false;
    const pickup = this.pendingPickup;
    this.pendingPickup = null;
    if (replace === true) this.equipWeapon(pickup.weaponId);
    this.continueChoices();
    return true;
  }
  rescueEnemy(enemy) {
    const index = this.enemies.indexOf(enemy);
    if (index < 0) return;
    this.enemies.splice(index, 1);
    if (enemy.boss || enemy.role) {
      for (let i = this.hazards.length - 1; i >= 0; i--)
        if (this.hazards[i].ownerId === enemy.id) this.hazards.splice(i, 1);
    }
    if (enemy.boss && this.trio?.remaining.includes(enemy.id)) {
      const ids = this.trio.remaining;
      ids.splice(ids.indexOf(enemy.id), 1);
      if (!ids.length) this.events.push({ kind: 'trioComplete' });
    }
    if (enemy.boss && this.sameKindReadyAt !== undefined &&
        !(this.trio && this.hasBossPair() && this.enemies.filter(e => e.boss).every(e => e.boss === this.lastTrioKind)))
      this.sameKindReadyAt = 0;
    if (enemy.boss && this.challenge) {
      const { remaining } = this.challenge;
      const slot = remaining.indexOf(enemy.id);
      if (slot >= 0) {
        remaining.splice(slot, 1);
        if (!remaining.length) this.events.push({ kind: 'challengeComplete' });
      }
    }
    this.rewardRescue(enemy);
  }
  rewardRescue(enemy) {
    this.saved++;
    this.exp++;
    this.chargeMagic(1);
    this.events.push({ kind: 'rescue', x: enemy.x, z: enemy.z });
    const angle = this.random() * Math.PI * 2;
    if (enemy.boss && this.bossAllies) this.addAlly(enemy, angle);
    else {
      if (this.rescued.length >= LIMITS.rescued) this.rescued.shift();
      this.rescued.push({ ...enemy, life: 4, angle });
    }
    const roll = this.random();
    if (roll < 0.02)
      this.addDrop({
        kind: 'upgrade',
        upgradeId:
          this.upgradePool[
            Math.min(
              this.upgradePool.length - 1,
              Math.floor(this.random() * this.upgradePool.length)
            )
          ],
        x: enemy.x,
        z: enemy.z
      });
    else if (roll < 0.09) {
      const ids = [...MAIN_WEAPONS, ...OFFHAND_WEAPONS, 'cannon'];
      this.addDrop({
        kind: 'weapon',
        weaponId: ids[Math.min(ids.length - 1, Math.floor(this.random() * ids.length))],
        x: enemy.x,
        z: enemy.z
      });
    }
  }
  addAlly(boss, angle) {
    // Allies circle at the same rate; a golden-angle offset from the first keeps
    // helpers that join together apart.
    const first = this.allies[0],
      orbit = first ? first.orbit + this.allies.length * 2.399963 : angle;
    const ally = {
      id: ++this.allySerial,
      boss: boss.boss,
      type: boss.type,
      bossRadius: boss.radius,
      x: boss.x,
      z: boss.z,
      life: ALLY.duration,
      leaving: 0,
      cooldown: ALLY.firstShot,
      orbit,
      rescues: 0
    };
    this.allies.push(ally);
    this.events.push({ kind: 'ally', id: ally.id, boss: ally.boss, x: ally.x, z: ally.z });
    return ally;
  }
  stepAllies(dt) {
    for (let i = this.allies.length - 1; i >= 0; i--) {
      const a = this.allies[i];
      if (a.life > 0) {
        a.life = Math.max(0, a.life - dt);
        if (a.life === 0) {
          a.leaving = ALLY.leave;
          this.events.push({ kind: 'allyLeave', id: a.id, boss: a.boss, x: a.x, z: a.z });
        }
      } else {
        a.leaving -= dt;
        if (a.leaving <= 0) {
          this.allies.splice(i, 1);
          continue;
        }
      }
      a.orbit += dt * 0.9;
      let dx, dz;
      if (a.life > 0) {
        dx = this.player.x + Math.sin(a.orbit) * ALLY.orbit - a.x;
        dz = this.player.z + Math.cos(a.orbit) * ALLY.orbit - a.z;
      } else {
        dx = a.x - this.player.x;
        dz = a.z - this.player.z;
      }
      const d = Math.hypot(dx, dz),
        step = Math.min(d, (a.life > 0 ? ALLY.speed : 1.2) * dt);
      if (d > 1e-6) this.move(a, (dx / d) * step, (dz / d) * step, 0.3);
      if (!(a.life > 0)) continue;
      a.cooldown -= dt;
      if (a.cooldown > 0) continue;
      let target = null,
        best = ALLY.range * ALLY.range;
      for (const e of this.enemies) {
        if (e.boss) continue;
        const q = (e.x - a.x) ** 2 + (e.z - a.z) ** 2;
        if (q <= best) {
          best = q;
          target = e;
        }
      }
      if (!target) {
        a.cooldown = 0;
        continue;
      }
      a.cooldown = ALLY.interval;
      this.events.push({
        kind: 'allyShot',
        id: a.id,
        boss: a.boss,
        x: a.x,
        z: a.z,
        tx: target.x,
        tz: target.z
      });
      const before = this.saved;
      this.damageEnemy(target, enemyHealth(this.time) * (ALLY.share[a.boss] ?? ALLY.share.mini));
      if (this.saved > before) {
        a.rescues++;
        this.allyRescues++;
      }
    }
  }
  damageEnemy(enemy, damage) {
    enemy.hp -= damage;
    if (enemy.hp <= 0) this.rescueEnemy(enemy);
  }
  // Every burst bolt makes its own choice. Spend this firing slot on a
  // direct intercept, with no projectile, burn or splash in the ground plane.
  interceptPara() {
    if (this.twoHanded || !['pulse', 'burst', 'ember'].includes(this.loadout.main)) return false;
    const p = this.player, distance = e => Math.hypot(e.x - p.x, e.z - p.z);
    if (this.enemies.some(e => distance(e) <= (e.radius ?? .38) + 3.12 ||
        (e.dash?.phase === 'dash' && distance(e) <= dashLength() + .8))) return false;
    let target = null, range = 8;
    for (const e of this.airborne) {
      const d = distance(e);
      if (e.landAt - this.time <= 2.35 + 1e-9 && d <= range) {
        target = e;
        range = d;
      }
    }
    if (!target) return false;
    this.critMultiplier(); // Advance the main-shot meter even for a one-hit rescue.
    const {x, z, y} = target, m = this.muzzleOffset;
    const angle = p.angle = Math.atan2(x - p.x, z - p.z);
    this.targetId = target.id;
    this.airShot = {
      fromX: p.x + Math.cos(angle) * m.x + Math.sin(angle) * m.z,
      fromZ: p.z - Math.sin(angle) * m.x + Math.cos(angle) * m.z,
      fromY: m.y, x, y: y + .65, z, until: this.time + .085
    };
    this.events.push({ kind: 'shot' });
    this.airborne.splice(this.airborne.indexOf(target), 1);
    delete target.y;
    delete target.landAt;
    this.rewardRescue(target);
    return true;
  }
  fireMain() {
    if (this.airborne?.length && this.interceptPara()) return;
    const w = WEAPONS[this.twoHanded || this.loadout.main],
      angle = this.player.angle;
    if (w.id === 'bomber') {
      if (this.bombs.length < LIMITS.bombs) {
        const bomb = {
          id: ++this.serial,
          x: this.player.x + Math.sin(angle) * 2.2,
          z: this.player.z + Math.cos(angle) * 2.2,
          life: 1.2,
          radius: 2.5,
          damage: w.damage * this.power * this.weaponPower(w.id)
        };
        {
          const m = this.critMultiplier();
          if (m !== 1) {
            bomb.damage *= m;
            bomb.crit = true;
          }
        }
        this.move(bomb, 0, 0, 0.2);
        this.bombs.push(bomb);
        this.events.push({ kind: 'shot' });
      }
      return;
    }
    const offsets = w.id === 'shotgun' ? [-0.26, -0.13, 0, 0.13, 0.26] : [0];
    for (const offset of offsets) {
      if (this.bullets.length >= LIMITS.bullets) break;
      const a = angle + offset,
        crit = this.critMultiplier();
      this.bullets.push({
        id: ++this.serial,
        weaponId: w.id,
        ...(crit !== 1 ? { crit: true } : {}),
        damage: w.damage * this.power * this.weaponPower(w.id) * crit,
        burn: w.id === 'ember' ? this.power * this.weaponPower(w.id) : 0,
        splash: w.id === 'cannon' ? 3 : 0,
        x:
          this.player.x +
          Math.cos(angle) * this.muzzleOffset.x +
          Math.sin(angle) * this.muzzleOffset.z,
        y: this.muzzleOffset.y,
        z:
          this.player.z -
          Math.sin(angle) * this.muzzleOffset.x +
          Math.cos(angle) * this.muzzleOffset.z,
        birthX: this.player.x,
        birthZ: this.player.z,
        vx: Math.sin(a) * PROJECTILE.speed,
        vz: Math.cos(a) * PROJECTILE.speed,
        life: PROJECTILE.life
      });
    }
    this.events.push({ kind: 'shot' });
  }
  castMagic() {
    const id = this.loadout.offhand,
      evolved = this.magic.evolved,
      frost = id === 'frostwand',
      radius = (evolved ? 8 : 5.5) * this.magicReach,
      halfAngle = evolved ? Math.PI * 0.58 : Math.PI * 0.36,
      damage = (frost ? 2.5 : 4) * (evolved ? 2 : 1) * this.power * this.weaponPower(id);
    this.events.push({
      kind: 'magic',
      weaponId: id,
      x: this.player.x,
      z: this.player.z,
      angle: this.player.angle,
      radius,
      halfAngle,
      evolved
    });
    for (const e of [...this.enemies]) {
      const dx = e.x - this.player.x,
        dz = e.z - this.player.z,
        d = Math.hypot(dx, dz),
        dot =
          (dx * Math.sin(this.player.angle) + dz * Math.cos(this.player.angle)) / Math.max(d, 1e-8);
      if (d <= radius + (e.radius ?? 0.38) && (d < 0.8 || dot >= Math.cos(halfAngle))) {
        if (frost) {
          e.slow = Math.max(e.slow || 0, evolved ? 3 : 1.8);
          if (e.para && e.dash.phase !== 'recover') {
            const s = e.dash;
            s.slowAt = Math.max(this.time, s.at);
            s.slowTravel = s.travel;
            s.slowFor = Math.max(0, this.time + e.slow - s.slowAt);
            s.length = Math.min(s.length, paraDistance(s, s.at + ENEMY_ROLES.dasher.dash));
          }
        }
        this.damageEnemy(e, damage);
      }
    }
  }
  levelUp() {
    this.exp -= this.nextExp;
    this.level++;
    this.nextExp = Math.round(this.nextExp * 1.35);
    this.dealUpgradeChoices();
    this.status = 'upgrade';
  }
  move(entity, dx, dz, r = 0.4) {
    entity.x = Math.max(-this.bounds + r, Math.min(this.bounds - r, entity.x + dx));
    entity.z = Math.max(-this.bounds + r, Math.min(this.bounds - r, entity.z + dz));
    for (const o of this.obstacles) {
      let x = entity.x - o.x,
        z = entity.z - o.z,
        d = Math.hypot(x, z),
        min = o.r + r;
      if (d < min) {
        if (d < 0.001) {
          x = 1;
          z = 0;
          d = 1;
        }
        entity.x = o.x + (x / d) * min;
        entity.z = o.z + (z / d) * min;
      }
    }
    entity.x = Math.max(-this.bounds + r, Math.min(this.bounds - r, entity.x));
    entity.z = Math.max(-this.bounds + r, Math.min(this.bounds - r, entity.z));
  }
  steerEnemy(e) {
    const dx = this.player.x - e.x,
      dz = this.player.z - e.z,
      d = Math.hypot(dx, dz);
    if (d < 0.001) return { x: 0, z: 0 };
    // Follow one side of a blocking round prop until there is clear line of sight.
    // Persisting the side avoids the symmetric fountain deadlock and frame-to-frame flips.
    const blocked = this.obstacles
      .map((o, index) => {
        const t = Math.max(0, Math.min(1, ((o.x - e.x) * dx + (o.z - e.z) * dz) / (d * d)));
        return {
          index,
          o,
          t,
          hit: t > 0 && t < 1 && Math.hypot(e.x + dx * t - o.x, e.z + dz * t - o.z) < o.r + 0.45
        };
      })
      .filter(v => v.hit)
      .sort((a, b) => a.t - b.t);
    if (!blocked.length) {
      delete e.detour;
      return { x: dx / d, z: dz / d };
    }
    let route = e.detour;
    if (!route || !blocked.some(b => b.index === route.index)) {
      const b = blocked[0],
        ox = e.x - b.o.x,
        oz = e.z - b.o.z,
        od = Math.hypot(ox, oz);
      if (od > b.o.r + 1.2) return { x: dx / d, z: dz / d };
      const preference = -oz * dx + ox * dz;
      route = e.detour = {
        index: b.index,
        side: Math.abs(preference) < 1e-6 ? (e.id % 2 ? 1 : -1) : Math.sign(preference)
      };
    }
    const o = this.obstacles[route.index];
    let ox = e.x - o.x,
      oz = e.z - o.z,
      od = Math.hypot(ox, oz);
    if (od < 0.001) {
      ox = 1;
      oz = 0;
      od = 1;
    }
    const nx = ox / od,
      nz = oz / od,
      radial = (o.r + 0.7 - od) * 2;
    let x = -nz * route.side + nx * radial,
      z = nx * route.side + nz * radial,
      len = Math.hypot(x, z);
    return { x: x / len, z: z / len };
  }
  clearSegment(a, b, r) {
    if (Math.max(Math.abs(a.x), Math.abs(a.z), Math.abs(b.x), Math.abs(b.z)) > this.bounds - r + 1e-9) return false;
    const x = b.x - a.x, z = b.z - a.z;
    return this.obstacles.every(o => {
      const t = Math.max(0, Math.min(1, ((o.x - a.x) * x + (o.z - a.z) * z) / (x*x + z*z)));
      return Math.hypot(a.x + t*x - o.x, a.z + t*z - o.z) >= o.r + r - 1e-9;
    });
  }
  // Walk after 0.6s at base speed. Bound the boss's reach through the
  // walk and while standing at the exit, including one tick at either end.
  meetsBoss(p, q, e, duration) {
    const x = q.x - p.x, z = q.z - p.z, d = Math.hypot(x, z);
    const dx = e.x - p.x, dz = e.z - p.z;
    const touch = e.radius + .42;
    if (Math.hypot(q.x - e.x, q.z - e.z) < touch + e.speed * duration) return true;
    if (!d) return false;
    // Minimise squared separation minus squared reach over the segment.
    const start = touch + e.speed * .65, growth = e.speed * d / 4.6;
    const t = Math.max(0, Math.min(1, (dx*x + dz*z + start*growth) / (d*d - growth*growth)));
    return Math.hypot(dx - t*x, dz - t*z) < start + growth*t;
  }
  planRush(preferred) {
    const bosses = this.enemies.filter(e => e.boss);
    const p = this.player;
    // No heading can help if contact comes before the reaction window.
    if (bosses.some(e => Math.hypot(e.x - p.x, e.z - p.z) < e.radius + .42 + e.speed * .65))
      return null;
    // Prefer a centred crossing. At walls shorten the run-out or move
    // the player into a flank lane. Check all five tracks and a real exit.
    for (const [before, after] of [[4.2, 4.2], [3, 2], [3, 0]]) {
      for (let i = 0; i < 24; i++) {
        const angle = preferred + Math.ceil(i / 2) * (i % 2 ? 1 : -1) * Math.PI / 12;
        const dx = Math.cos(angle), dz = Math.sin(angle);
        const point = (along, side) => ({
          x: p.x + along * dx + side * dz, z: p.z + along * dz - side * dx
        });
        for (const shift of [0, 1, -1, 2, -2]) {
          const spots = [];
          for (let k = -2; k <= 2; k++) {
            const side = (k + shift) * RUSH.width, start = point(-before, side);
            if (!this.clearSegment(start, point(after, side), .38)) break;
            spots.push(start);
          }
          if (spots.length !== 5) continue;
          const near = shift > 0 ? -1 : 1;
          for (const sign of [near, -near]) {
            const exit = point(0, (shift + sign * 2.5) * RUSH.width + sign * .55);
            if (!this.clearSegment(p, exit, .4)) continue;
            const length = before + after;
            const duration = RUSH.warning + length / RUSH.speed + .1;
            if (!bosses.some(e => this.meetsBoss(p, exit, e, duration)))
              return { dx, dz, spots, exit, length };
          }
        }
      }
    }
    return null;
  }
  // The player and bosses can move during descent. Lock a common exit only
  // at touchdown, using the same clipped rectangles as the swept collision.
  planParaExit(pair) {
    const p = this.player, bosses = this.enemies.filter(e => e.boss);
    const duration = PARA_WINDUP + ENEMY_ROLES.dasher.dash + .1;
    const first = pair[0].angle;
    // Even the longest route fits after a .6s reaction at base speed.
    for (const distance of [2.3, 3.6, 1.4]) {
      for (let i = 0; i < 32; i++) {
        const a = first + Math.PI / 2 + (i % 2) * Math.PI + Math.floor(i / 2) * Math.PI / 16;
        const exit = {x:p.x + Math.sin(a)*distance, z:p.z + Math.cos(a)*distance};
        if (!this.clearSegment(p, exit, .4) ||
            bosses.some(e => this.meetsBoss(p, exit, e, duration))) continue;
        if (pair.every(({dash:s}) => {
          const x = exit.x - s.x, z = exit.z - s.z, along = x*s.dx + z*s.dz;
          return Math.abs(x*s.dz - z*s.dx) > RUSH.width/2 + .2 ||
            along < -RUSH.reach - .2 || along > s.length + RUSH.reach + .2;
        })) return exit;
      }
    }
    return null;
  }
  // Airborne plush stay outside every ground collision/targeting loop.
  // Reserve two crowd slots until rescue or transfer to the ground.
  deployPara() {
    if (this.airborne.length || this.enemies.filter(e => !e.boss).length + 2 > LIMITS.enemies) return;
    const p = this.player, spots = [], bosses = this.enemies.filter(e => e.boss);
    // Start on opposite sides across the view, then sweep for free ground.
    for (let i = 0; i < 24 && spots.length < 2; i++) {
      const a = -Math.PI / 3 + (i % 2) * Math.PI + Math.floor(i / 2) * Math.PI / 12;
      const x = p.x + 4.2 * Math.cos(a), z = p.z + 4.2 * Math.sin(a);
      if (Math.max(Math.abs(x), Math.abs(z)) > this.bounds - .6 ||
          this.obstacles.some(o => Math.hypot(o.x - x, o.z - z) < o.r + .6) ||
          bosses.some(e => Math.hypot(e.x - x, e.z - z) < e.radius + .38 + 3*e.speed) ||
          this.hazards.some(h => h.kind !== 'spit' && Math.hypot(h.x - x, h.z - z) <= h.radius + .38) ||
          spots.some(s => Math.hypot(s.x - x, s.z - z) < 3)) continue;
      spots.push({ x, z });
    }
    if (spots.length !== 2) return;
    this.paraUntil = this.time + 6;
    const firstType = this.nextPara === 36 ? 2 : ((this.nextPara - 90) / 60) % 4;
    spots.forEach(({ x, z }, i) => this.airborne.push({
      id: ++this.serial, x, z, y: 4.5, landAt: this.time + 3,
      type: firstType + i, angle: Math.atan2(p.x - x, p.z - z)
    }));
  }
  // Clip the locked run at the first wall or obstacle instead of sliding
  // along it. The renderer and the swept hit test use this same segment.
  planParaDash(e) {
    const angle = Math.atan2(this.player.x - e.x, this.player.z - e.z);
    for (let i = 0; i < 24; i++) {
      const heading = angle + Math.ceil(i / 2) * (i % 2 ? 1 : -1) * Math.PI / 12;
      const dx = Math.sin(heading), dz = Math.cos(heading);
      const clear = d => this.clearSegment(e, {x:e.x+dx*d, z:e.z+dz*d}, .38);
      let length = dashLength();
      if (!clear(length)) {
        let low = 0, high = length;
        for (let j = 0; j < 14; j++) {
          const mid = (low + high) / 2;
          if (clear(mid)) low = mid;
          else high = mid;
        }
        length = low;
      }
      if (length < 1 && i < 23) continue;
      e.angle = heading;
      return {phase:'windup', landed:this.time, at:this.time + PARA_WINDUP, t:PARA_WINDUP,
        x:e.x, z:e.z, dx, dz, length, travel:0};
    }
  }
  paraMotion(e, dt) {
    const s = e.dash, elapsed = this.time - s.at;
    s.t = Math.max(0, -elapsed);
    if (elapsed >= -1e-9 && s.phase === 'windup') {
      s.phase = 'dash';
      this.dashes++;
      this.events.push({kind:'dash', id:e.id, x:e.x, z:e.z});
    }
    if (s.phase === 'dash') {
      if (s.travel >= s.length) s.phase = 'recover';
      else s.travel = Math.min(s.length, paraDistance(s, this.time));
    }
    if (s.phase === 'recover' && elapsed >= ENEMY_ROLES.dasher.dash + ENEMY_ROLES.dasher.recover) {
      delete e.para;
      delete e.role;
      delete e.dash;
    }
    const dx = s.x + s.dx*s.travel - e.x, dz = s.z + s.dz*s.travel - e.z;
    return {dx, dz, x:dx/(dt||1), z:dz/(dt||1)};
  }
  retirePara() {
    this.paraUntil = 0;
    this.paraExit = null;
    this.paraReserve = 0;
    this.airborne.length = 0;
    this.airShot = null;
    for (const e of this.enemies) if (e.para) {
      delete e.para;
      delete e.role;
      delete e.dash;
    }
  }
  advancePara() {
    this.paraDeadline = 0;
    this.paraReserve = 0;
    this.nextPara = followingParaSlot(this.nextPara);
  }
  stepPara() {
    const now = this.time + 1e-9;
    if (this.airShot && now >= this.airShot.until) this.airShot = null;
    if (now >= this.paraUntil) this.paraUntil = 0;
    if (this.paraExit && !this.enemies.some(e => e.para && e.dash.phase !== 'recover'))
      this.paraExit = null;
    // The first drop after the challenge needs two natural vacancies even
    // when a rescue breaks up the pair. Never evict an enemy to make room.
    const afterChallenge = this.challenge && this.nextPara === 570;
    if (!this.paraUntil && now < this.nextPara - (afterChallenge ? 6 : 3)) return;

    // Keep one pending wave through any number of conflicts. The ten-second
    // vacancy/terrain budget only runs in a clear deployment window.
    if (this.rush || this.rushReserve || this.enemies.some(e => e.rush)) {
      if (this.paraUntil) this.retirePara();
      this.paraReserve = this.paraDeadline = 0;
      this.paraRetry = Math.max(this.paraRetry, this.time + 3);
      return;
    }
    if (!this.paraUntil) {
      if (now < this.nextPara) {
        if (this.coordinatedBosses) this.paraReserve = afterChallenge || this.hasBossPair() ? 2 : 0;
        return;
      }
      // Allow the descent, windup, dash and recovery to finish before
      // the start of a rush warning (even if planning fails).
      if (now + 6 >= this.rushWarningAt()) {
        this.paraReserve = this.paraDeadline = 0;
        return;
      }
      if (now < this.paraRetry) return;
      // Fold missed slots into one drop, keeping nominal times for type rotation.
      while (now >= followingParaSlot(this.nextPara)) this.advancePara();
      if (!this.paraDeadline) this.paraDeadline = this.time + 10;
      if (now >= this.paraDeadline) {
        this.advancePara();
        return;
      }
      this.deployPara();
      if (!this.airborne.length) {
        this.paraReserve = 2;
        this.paraRetry = this.time + .25;
        return;
      }
      this.advancePara();
      // Never compress waves below the original 36 -> 90 second spacing.
      this.paraRetry = this.time + 54;
    }
    if (!this.airborne.length) return;
    if (now >= this.airborne[0].landAt) {
      for (const e of this.airborne) e.dash = this.planParaDash(e);
      this.paraExit = this.planParaExit(this.airborne);
    }
    for (let i = this.airborne.length - 1; i >= 0; i--) {
      const e = this.airborne[i];
      e.y = (e.landAt - this.time) * 1.5;
      if (now < e.landAt) continue;
      this.airborne.splice(i, 1);
      delete e.landAt;
      delete e.y;
      e.para = true;
      e.role = 'dasher';
      e.hp = enemyHealth(this.time);
      e.speed = .78 + Math.min(1.15, this.time / 380);
      // If a boss has already cornered the player, still land on schedule
      // but stay harmless through the usual dash and recovery interval.
      if (!this.paraExit) e.dash.phase = 'recover';
      this.enemies.push(e);
    }
  }
  retireRush() {
    for (const e of this.enemies) {
      if (!e.rush) continue;
      delete e.rush;
      // No immediate ordinary contact at the outer edge of a finished lane.
      e.rushRest = this.time + 1.5;
    }
    this.rush = null;
    this.rushReserve = 0;
  }
  rushWarningAt() {
    return Math.max((this.nextRush ?? Infinity) - RUSH.warning, this.rushRetry || 0);
  }
  stepRush() {
    const now = this.time + 1e-9;
    if (!this.rush && now < this.nextRush - RUSH.warning) return;
    if (this.paraUntil > now || this.enemies.some(e => e.para)) {
      // Never two sets of lanes at once: keep the wave pending until the drop is over.
      if (this.rush) this.retireRush();
      this.rushReserve = this.rushDeadline = this.rushWaitSince = 0;
      this.rushRetry = Math.max(this.rushRetry, this.time + 3);
      return;
    }
    const wave = this.rush;
    if (wave) {
      if (wave.active) {
        if (wave.travel >= wave.length || !this.enemies.some(e => e.rush)) this.retireRush();
        else wave.travel = Math.min(wave.length, (this.time - wave.at) * RUSH.speed);
        return;
      }
      if (now < wave.at) return;
      wave.active = true;
      wave.travel = 0;
      this.rushReserve = 0;
      this.nextRush += RUSH.interval;
      this.rushDeadline = 0;
      // A late launch must not squeeze the next wave or block drops during cooldown.
      this.rushRetry = this.time + RUSH.interval - RUSH.warning;
      wave.spots.forEach((spot, i) => {
        this.enemies.push({ ...spot, rush: i + 1, hp: enemyHealth(this.time),
          speed: .78 + Math.min(1.15, this.time / 380) });
        this.dashes++;
        this.events.push({ kind: 'dash', id: spot.id, x: spot.x, z: spot.z });
      });
      return;
    }
    // A circle may start between failed plans. Pause the existing budget
    // even during the retry interval, then restore just the time spent waiting.
    if (this.hazards.some(h => h.kind !== 'spit')) {
      if (this.rushDeadline && !this.rushWaitSince) this.rushWaitSince = this.time;
      return;
    }
    if (this.rushWaitSince) {
      this.rushDeadline += this.time - this.rushWaitSince;
      this.rushWaitSince = 0;
    }
    if (now < this.rushRetry) return;
    // Fold overdue slots into one. Only terrain and vacancy retries consume
    // the original 14s search window (from warning to 12s after launch time).
    while (now >= this.nextRush + RUSH.interval - RUSH.warning) this.nextRush += RUSH.interval;
    if (!this.rushDeadline) this.rushDeadline = this.time + RUSH.warning + 12;
    if (now >= this.rushDeadline) {
      this.nextRush += RUSH.interval;
      this.rushReserve = this.rushDeadline = 0;
      return;
    }
    const plan = this.planRush(Math.PI / 6 + (this.nextRush - RUSH.first) / RUSH.interval * Math.PI / 2);
    if (!plan) {
      this.rushRetry = this.time + .25;
      this.rushReserve = 0;
      return;
    }
    // Secure all five slots before showing anything. Staged plush are visible
    // but cannot be targeted or deal contact damage until launch.
    // Bosses have separate slots, just as in spawnEnemy.
    const needed = this.enemies.filter(e => !e.boss).length + plan.spots.length - LIMITS.enemies;
    if (needed > 0) {
      const distance = e => Math.hypot(e.x - this.player.x, e.z - this.player.z);
      const farthest = this.enemies.filter(e => !e.role && !e.boss && this.rushOffscreen?.(e))
        .sort((a, b) => distance(b) - distance(a));
      if (farthest.length < needed) {
        this.rushReserve = 5;
        return;
      }
      for (const e of farthest.slice(0, needed)) this.enemies.splice(this.enemies.indexOf(e), 1);
    }
    this.rushReserve = 5;
    plan.spots.forEach((s, i) => Object.assign(s, {
      id: ++this.serial, type: i % 4, angle: Math.atan2(plan.dx, plan.dz)
    }));
    this.rush = { ...plan, at: this.time + RUSH.warning, active: false };
  }
  placeEnemy(e, angle, distance) {
    const radius = e.radius ?? .4;
    this.move(e, 0, 0, radius);
    // Clamping an outward spawn against two walls can put it on the player.
    // Keep the same roll and range, reversing only unsafe arrivals.
    if (this.nextRush !== undefined && this.airborne &&
        Math.hypot(e.x - this.player.x, e.z - this.player.z) < (e.radius ?? .38) + .42 + 4.6 * .6) {
      e.x = this.player.x - Math.sin(angle) * distance;
      e.z = this.player.z - Math.cos(angle) * distance;
      this.move(e, 0, 0, radius);
    }
  }
  spawnEnemy() {
    let ordinary = this.airborne ? this.airborne.length + this.paraReserve : 0;
    for (const e of this.enemies) if (!e.boss) ordinary++;
    if (ordinary >= LIMITS.enemies - (this.rushReserve || 0)) return;
    const a = this.random() * Math.PI * 2;
    let e = {
      id: ++this.serial,
      x: this.player.x + Math.sin(a) * 13,
      z: this.player.z + Math.cos(a) * 13,
      hp: enemyHealth(this.time),
      type: Math.floor(this.random() * 4),
      speed: 0.65 + Math.min(1.15, this.time / 380) + this.random() * 0.25,
      angle: 0
    };
    // The roll is always drawn when variety is on; at most maxAlive of each role at once.
    if (this.enemyVariety) {
      const roll = this.random(),
        p = roleChance(this.time),
        alive = role => {
          let n = 0;
          for (const x of this.enemies) if (x.role === role) n++;
          return n;
        };
      if (roll < p) {
        if (alive('spitter') < ENEMY_ROLES.maxAlive) {
          e.role = 'spitter';
          e.roleTimer = ENEMY_ROLES.spitter.first;
          e.aim = 0;
        }
      } else if (roll < 2 * p && alive('dasher') < ENEMY_ROLES.maxAlive) {
        e.role = 'dasher';
        e.dash = { phase: 'chase', t: 0, cooldown: ENEMY_ROLES.dasher.first, dx: 0, dz: 0 };
      }
    }
    this.placeEnemy(e, a, 13);
    this.enemies.push(e);
  }
  // Ordinary spitters leave ENEMY_ROLES.spitter.reserve hazard slots for bosses.
  addSpit(e) {
    const c = ENEMY_ROLES.spitter;
    if (this.hazards.length >= LIMITS.hazards - c.reserve) return false;
    this.hazards.push({
      id: ++this.serial,
      ownerId: e.id,
      kind: 'spit',
      x: this.player.x,
      z: this.player.z,
      fromX: e.x,
      fromZ: e.z,
      radius: c.radius,
      age: 0,
      windup: c.windup,
      duration: c.duration,
      damage: c.damage,
      hit: false
    });
    this.spits++;
    this.events.push({
      kind: 'spit',
      id: e.id,
      x: e.x,
      z: e.z,
      tx: this.player.x,
      tz: this.player.z
    });
    return true;
  }
  // Movement and timers of a role enemy: returns a unit direction and a speed.
  steerRole(e, dt) {
    const dx = this.player.x - e.x,
      dz = this.player.z - e.z,
      d = Math.hypot(dx, dz),
      still = { x: 0, z: 0, speed: 0 };
    if (e.role === 'spitter') {
      const c = ENEMY_ROLES.spitter;
      if (e.aim > 0) {
        e.aim = Math.max(0, e.aim - dt);
        if (e.aim === 0) {
          e.roleTimer = this.addSpit(e) ? c.cooldown : 1;
        }
        return still;
      }
      e.roleTimer -= dt;
      if (e.roleTimer <= 0) {
        if (d <= c.range) {
          e.aim = c.aim;
          return still;
        }
        e.roleTimer = 0;
      }
      if (d > c.keep + c.band) return { ...this.steerEnemy(e), speed: e.speed };
      if (d < c.keep - c.band && d > 1e-6) return { x: -dx / d, z: -dz / d, speed: e.speed * 0.8 };
      return still;
    }
    const c = ENEMY_ROLES.dasher,
      s = e.dash;
    if (s.phase === 'chase') {
      s.cooldown -= dt;
      if (s.cooldown <= 0 && d <= c.trigger && d > 1e-6) {
        s.phase = 'windup';
        s.t = c.windup;
        s.dx = dx / d;
        s.dz = dz / d;
        s.x = e.x;
        s.z = e.z;
        return still;
      }
      return { ...this.steerEnemy(e), speed: e.speed };
    }
    s.t -= dt;
    if (s.phase === 'windup') {
      if (s.t <= 0) {
        s.phase = 'dash';
        s.t += c.dash;
        this.dashes++;
        this.events.push({ kind: 'dash', id: e.id, x: e.x, z: e.z });
      }
      return still;
    }
    if (s.phase === 'dash') {
      if (s.t <= 0) {
        s.phase = 'recover';
        s.t += c.recover;
        return still;
      }
      return { x: s.dx, z: s.dz, speed: c.speed };
    }
    if (s.t <= 0) {
      s.phase = 'chase';
      s.cooldown = c.cooldown;
    }
    return still;
  }
  bossCandidate(kind, minute, a, distance) {
    const radius = kind === 'big' ? 1.5 : 1;
    const hp = bossHealth(kind, minute * 60),
      e = {
        id: this.serial + 1,
        boss: kind,
        minute,
        radius,
        maxHp: hp,
        hp,
        type: kind === 'big' ? 3 : 1,
        x: this.player.x + Math.sin(a) * distance,
        z: this.player.z + Math.cos(a) * distance,
        speed: kind === 'big' ? 0.58 : 0.8,
        angle: 0,
        skillTimer: 3
      };
    return e;
  }
  blocksWaveExit(e) {
    const wave = this.rush;
    return (wave && this.meetsBoss(this.player, wave.exit, e, wave.at + wave.length / RUSH.speed + .1 - this.time)) ||
        (this.paraExit && this.meetsBoss(this.player, this.paraExit, e, PARA_WINDUP + ENEMY_ROLES.dasher.dash + .1)) ||
        this.airborne?.some(s => Math.hypot(e.x-s.x, e.z-s.z) < e.radius + .38 + e.speed*(s.landAt-this.time));
  }
  admitBoss(e) {
    e.id = ++this.serial;
    this.enemies.push(e);
    this.events.push({ kind: 'boss', boss: e.boss });
  }
  spawnBoss(kind, minute) {
    if (this.hasBossPair()) return false;
    const a = this.random() * Math.PI * 2;
    const e = this.bossCandidate(kind, minute, a, 12);
    this.placeEnemy(e, a, 12);
    if (this.blocksWaveExit(e)) {
      // A wall can clamp a new arrival onto the advertised escape route.
      const inward = Math.atan2(-this.player.x, -this.player.z);
      e.x = this.player.x + Math.sin(inward) * 12;
      e.z = this.player.z + Math.cos(inward) * 12;
      this.move(e, 0, 0, e.radius);
    }
    this.admitBoss(e);
    return true;
  }
  challengePositions(anchor) {
    const p = this.player;
    const bearing = anchor ? Math.atan2(anchor.x-p.x, anchor.z-p.z) : Math.atan2(-p.x, -p.z);
    const valid = e => Math.max(Math.abs(e.x), Math.abs(e.z)) <= this.bounds - e.radius &&
      !this.obstacles.some(o => Math.hypot(o.x-e.x, o.z-e.z) < o.r + e.radius) &&
      !this.blocksWaveExit(e);
    const separate = (a,b) => Math.hypot(a.x-b.x, a.z-b.z) >= a.radius+b.radius+.5;
    // Search outward from the existing bearing. Never clamp onto the player.
    // Even the inner ring leaves more than 0.6 s at base walking speed.
    let fallback;
    for (const distance of [12, 9, 6]) {
      for (let i = 0; i < (anchor ? 11 : 24); i++) {
        const a = bearing + (i%2 ? i+1 : -i)*Math.PI/24;
        if (anchor) {
          const other = this.bossCandidate(anchor.boss === 'big' ? 'mini' : 'big', 9, a, distance);
          if (valid(other) && separate(anchor,other)) return [other];
          continue;
        }
        const big = this.bossCandidate('big', 9, a, distance);
        const fits = valid(big);
        if (fits) fallback ??= big;
        for (const offset of [-1,1]) {
          const mini = this.bossCandidate('mini', 9, a+offset*Math.PI/6, distance);
          if (!valid(mini)) continue;
          if (fits && separate(big,mini)) return [big,mini];
          fallback ??= mini;
        }
      }
    }
    return fallback ? [fallback] : [];
  }
  tryChallenge() {
    const bosses = this.enemies.filter(e => e.boss);
    const additions = bosses.length === 2 ? [] : this.challengePositions(bosses[0]);
    if (bosses.length + additions.length < 2 && this.time + 1e-9 < this.challengeDeadline) {
      this.challengeRetry = Math.min(this.challengeDeadline, this.time + .25);
      return;
    }
    this.challengeRetry = this.challengeDeadline = 0;
    for (const e of additions) this.admitBoss(e);
    const ids = bosses.concat(additions).map(e => e.id);
    if (ids.length !== 2) return;
    this.challenge = { ids, remaining: [...ids], added: additions.length };
    this.events.push({ kind: 'challengeStart', added: additions.length });
  }
  trioPositions(bosses) {
    const p = this.player;
    // Bisect the shorter arc of the existing bearings. Never move survivors.
    const angles = bosses.map(e => Math.atan2(e.x-p.x, e.z-p.z));
    let bearing = angles[0] ?? Math.atan2(-p.x, -p.z);
    if (angles.length === 2) {
      const diff = angles[1] - bearing;
      bearing += Math.atan2(Math.sin(diff), Math.cos(diff)) / 2;
    }
    const needed = 3 - bosses.length;
    let best = [];
    // Rotate the whole fan only on an empty field. No random draws.
    for (let i = 0; i < (bosses.length ? 1 : 12); i++) {
      const center = bearing + i * Math.PI / 6;
      const additions = [];
      for (const distance of [12, 9, 6]) {
        for (const offset of [0,-2,2,-1,1,-3,3,-4,4]) {
          const a = center + offset * Math.PI / 12;
          if (angles.some(b => Math.cos(a-b) < -1e-9)) continue;
          const e = this.bossCandidate('mini', 15, a, distance);
          if (Math.max(Math.abs(e.x), Math.abs(e.z)) > this.bounds - e.radius ||
              this.obstacles.some(o => Math.hypot(o.x-e.x, o.z-e.z) < o.r + e.radius) ||
              this.blocksWaveExit(e) ||
              [...bosses,...additions].some(b => Math.hypot(b.x-e.x,b.z-e.z) < b.radius+e.radius+.5)) continue;
          additions.push(e);
          if (additions.length === needed) return additions;
        }
      }
      if (additions.length > best.length) best = additions;
    }
    return best;
  }
  tryTrio() {
    const bosses = this.enemies.filter(e => e.boss);
    const additions = this.trioPositions(bosses);
    if (bosses.length + additions.length < 3 && this.time + 1e-9 < this.trioDeadline) {
      this.trioRetry = Math.min(this.trioDeadline, this.time + .25);
      return;
    }
    this.trioRetry = this.trioDeadline = 0;
    for (const e of additions) this.admitBoss(e);
    const ids = bosses.concat(additions).map(e => e.id);
    if (ids.length !== 3) return;
    this.trio = { ids, remaining: [...ids], added: additions.length };
    this.events.push({ kind: 'trioStart', added: additions.length });
  }
  scheduleBosses() {
    while (this.time + 1e-9 >= this.nextBossMinute * 60) {
      const minute = this.nextBossMinute++,
        kind = bossKind(minute);
      if (minute === 15 && this.trio === null) {
        this.pendingBoss = null;
        this.trioDeadline = minute * 60 + 3;
        if (this.challengeDeadline) this.challengeDeadline = this.challengeRetry = 0;
        continue;
      }
      if (minute === 9 && this.challenge === null) {
        this.pendingBoss = null;
        this.challengeDeadline = minute * 60 + 3;
        continue;
      }
      if (!this.pendingBoss || kind === 'big' || this.pendingBoss.kind !== 'big')
        this.pendingBoss = { kind, minute };
    }
    if (this.challengeDeadline && this.time + 1e-9 >= this.challengeRetry) this.tryChallenge();
    if (this.trioDeadline && this.time + 1e-9 >= this.trioRetry) this.tryTrio();
    if (this.pendingBoss && this.spawnBoss(this.pendingBoss.kind, this.pendingBoss.minute))
      this.pendingBoss = null;
  }
  addHazard(owner, x, z, radius = owner.boss === 'big' ? 2.3 : 1.7) {
    if (this.hazards.length >= LIMITS.hazards) return false;
    this.hazards.push({
      id: ++this.serial,
      ownerId: owner.id,
      x,
      z,
      radius,
      age: 0,
      windup: owner.boss === 'big' ? 1.4 : 1.2,
      duration: 0.55,
      damage: 2,
      hit: false
    });
    return true;
  }
  // At base speed, after .6 s reaction plus a .05 s tick, a player can
  // walk 3.45 / 2.53 units before a big / mini warning becomes live.
  // Only crossing the other boss blocks an exit. A player already touching
  // it can still walk away. Predicting pursuit here makes kiting suppress casts.
  bossPattern(owner) {
    const big = owner.boss === 'big', p = this.player;
    const others = this.enemies.filter(e => e.boss && e !== owner);
    const patterns = big ? [[3, 2.3, 3.1], [1, 2.3, 3.1], [1, 1, 1.6]]
                         : [[1, 1.7, 2.3], [1, 1, 1.6]];
    for (const [count, radius, distance] of patterns) {
      for (let i = 0; i < 32; i++) {
        const angle = i * Math.PI / 16;
        const x = Math.sin(angle) * distance, z = Math.cos(angle) * distance;
        if (count === 3 && Math.hypot(3.8 - Math.abs(x), z) <= radius + .35) continue;
        const exit = { x: p.x + x, z: p.z + z };
        if (!this.clearSegment(p, exit, .4)) continue;
        if (others.some(other => (other.x - p.x) * x + (other.z - p.z) * z > 0 &&
            segmentCircleHit(p.x, p.z, exit.x, exit.z, other.x, other.z, other.radius + .42) !== null)) continue;
        return { count, radius, exit };
      }
    }
    // A second blocked turn gets only a small central warning.
    return owner.skippedCast ? { count: 1, radius: .5 } : null;
  }
  hasBossPair() {
    let count = 0;
    for (const e of this.enemies) if (e.boss && ++count === 2) return true;
    return false;
  }
  stepCoordinatedBosses(dt, hold) {
    // The most overdue in-range boss goes first. No separate queue can
    // retain a rescued boss or let a distant one block the next cast.
    const trio = this.trio?.remaining.length === 3;
    let next = null;
    for (const e of this.enemies) if (e.boss) {
      e.skillTimer -= dt;
      if (e.skillTimer > 0) continue;
      if (Math.hypot(e.x - this.player.x, e.z - this.player.z) > 12) {
        e.skillTimer = 0;
        continue;
      }
      // In a trio the different cooldowns must not let a big boss lap a mini.
      if (trio) {
        if (!next || (e.lastTurn ?? -1) < (next.lastTurn ?? -1)) next = e;
      } else if (!next || e.skillTimer < next.skillTimer ||
          (e.skillTimer === next.skillTimer && e.id < next.id)) next = e;
    }
    if (!next || hold || this.hazards.some(h => h.kind !== 'spit')) return;
    // Avoid delaying the initial warning. Failed terrain retries must not
    // suppress casts for the entire rush planning budget.
    const warning = this.rushWarningAt();
    const expires = this.time + (next.boss === 'big' ? 1.4 : 1.2) + .55;
    if (!this.rushDeadline && this.time < warning && expires >= warning) return;
    if (this.time + 1e-9 < this.sameKindReadyAt) return;
    if (trio) next.lastTurn = this.time;
    const plan = this.bossPattern(next);
    const paired = this.sameKindReadyAt !== undefined && this.enemies.some(e => e !== next && e.boss === next.boss);
    const spacing = next.boss === 'big' ? 3.7 : 4.45;
    // A blocked attempt consumes the turn, never the other boss's turn.
    next.skillTimer = next.boss === 'big' ? 4.5 : 5.5;
    delete next.rushDeferred;
    if (!plan || this.hazards.length + plan.count > LIMITS.hazards) {
      // Retry a trapped pair after one shared interval, without making
      // the other boss wait for a cast that never happened.
      if (paired) next.skillTimer = spacing;
      next.skippedCast = true;
      return;
    }
    delete next.skippedCast;
    if (trio) this.lastTrioKind = next.boss;
    if (paired) this.sameKindReadyAt = this.time + spacing;
    const { x, z } = this.player;
    this.addHazard(next, x, z, plan.radius);
    if (plan.count === 3) {
      this.addHazard(next, x + 3.8, z, plan.radius);
      this.addHazard(next, x - 3.8, z, plan.radius);
    }
  }
  stepBossSkills(dt) {
    // A new circle during descent can hit before the player sees the lanes.
    // Release as soon as all chutes are intercepted or the dash clears.
    const hold = this.paraExit || this.airborne?.length || this.rush ||
      (this.time + 1e-9 >= this.rushWarningAt() && this.hazards.some(h => h.kind !== 'spit'));
    if (this.coordinatedBosses && this.hasBossPair())
      this.stepCoordinatedBosses(dt, hold);
    else this.stepIndependentBosses(dt, hold);
    for (let i = this.hazards.length - 1; i >= 0; i--) {
      const h = this.hazards[i];
      h.age += dt;
      if (h.age >= h.windup + h.duration) this.hazards.splice(i, 1);
    }
  }
  stepIndependentBosses(dt, hold) {
    let released = false;
    for (const e of this.enemies)
      if (e.boss) {
        e.skillTimer -= dt;
        if (e.skillTimer <= 0) {
          // Track readiness even just outside attack range. A second boss
          // may enter range or become ready on the very tick we resume.
          if (hold || released) {
            e.rushDeferred = true;
            continue;
          }
          if (Math.hypot(e.x - this.player.x, e.z - this.player.z) > 12) continue;
          if (e.rushDeferred) {
            if (this.hazards.some(h => h.kind !== 'spit')) continue;
            delete e.rushDeferred;
            released = true;
          }
          e.skillTimer = e.boss === 'big' ? 4.5 : 5.5;
          this.addHazard(e, this.player.x, this.player.z);
          if (e.boss === 'big') {
            this.addHazard(e, this.player.x + 3.8, this.player.z);
            this.addHazard(e, this.player.x - 3.8, this.player.z);
          }
        }
      }
  }
  hurtPlayer(damage) {
    if (this.invuln > 0 || this.status !== 'running') return false;
    this.player.hp = Math.max(0, this.player.hp - damage);
    this.invuln = this.invulnTime;
    this.events.push({ kind: 'hurt' });
    if (this.player.hp <= 0) this.end('fallen');
    return true;
  }
  step(dt, input = { x: 0, z: 0 }) {
    this.events.length = 0;
    if (this.status !== 'running') return;
    dt = Math.min(0.05, Math.max(0, dt));
    this.time = Math.min(LIMITS.duration, this.time + dt);
    if (this.time >= LIMITS.duration) {
      this.end('survived');
      return;
    }
    this.invuln = Math.max(0, this.invuln - dt);
    let mag = Math.hypot(input.x || 0, input.z || 0);
    if (mag > 0)
      this.move(
        this.player,
        ((input.x || 0) / Math.max(1, mag)) * this.player.speed * dt,
        ((input.z || 0) / Math.max(1, mag)) * this.player.speed * dt
      );
    // Consume every scheduled attempt, including capped attempts; never bank a burst.
    this.spawn -= dt;
    while (this.spawn <= 1e-10) {
      this.spawnEnemy();
      this.spawn += spawnInterval(this.time + this.spawn);
    }
    this.scheduleBosses();
    if (this.nextRush !== undefined) this.stepRush();
    if (this.airborne) this.stepPara();
    this.stepBossSkills(dt);
    // World pickups and periodic caches share the same hard cap and lifetime.
    this.dropTimer -= dt;
    if (this.dropTimer <= 0) {
      this.dropTimer += 18;
      const ids = [...MAIN_WEAPONS, ...OFFHAND_WEAPONS, 'cannon'],
        a = this.random() * Math.PI * 2;
      this.addDrop({
        kind: 'weapon',
        weaponId: ids[Math.min(ids.length - 1, Math.floor(this.random() * ids.length))],
        x: this.player.x + Math.sin(a) * 4,
        z: this.player.z + Math.cos(a) * 4
      });
    }
    for (let i = this.drops.length - 1; i >= 0; i--) {
      this.drops[i].life -= dt;
      if (this.drops[i].life <= 0) this.drops.splice(i, 1);
    }
    for (const e of [...this.enemies]) {
      if (e.burn > 0) {
        const burnDt = Math.min(dt, e.burn);
        e.burn -= burnDt;
        this.damageEnemy(e, (e.burnPower || 1) * 2 * burnDt);
      }
      e.slow = Math.max(0, (e.slow || 0) - dt);
    }
    for (let i = this.bombs.length - 1; i >= 0; i--) {
      const b = this.bombs[i];
      b.life -= dt;
      if (b.life <= 0) {
        this.bombs.splice(i, 1);
        this.events.push({ kind: 'explosion', x: b.x, z: b.z, radius: b.radius });
        for (const e of [...this.enemies])
          if (Math.hypot(e.x - b.x, e.z - b.z) <= b.radius + (e.radius ?? 0.38))
            this.damageEnemy(e, b.damage);
      }
    }
    const motions = new Map();
    for (const e of this.enemies) {
      if (e.rush) {
        const w = this.rush, start = w.spots[e.rush - 1];
        const dx = start.x + w.dx * w.travel - e.x, dz = start.z + w.dz * w.travel - e.z;
        motions.set(e, { dx, dz, x: dx / (dt || 1), z: dz / (dt || 1) });
        continue;
      }
      if (e.para) {
        motions.set(e, this.paraMotion(e, dt));
        continue;
      }
      if (e.rushRest > this.time) {
        motions.set(e, { dx: 0, dz: 0, x: 0, z: 0 });
        continue;
      }
      if (e.rushRest) delete e.rushRest;
      // Role enemies set their own speed; ordinary ones keep the V11 expressions exactly.
      const steering = e.role ? this.steerRole(e, dt) : this.steerEnemy(e),
        speed = e.role ? steering.speed : e.speed,
        next = { x: e.x, z: e.z };
      this.move(
        next,
        steering.x * speed * (e.slow > 0 ? 0.45 : 1) * dt,
        steering.z * speed * (e.slow > 0 ? 0.45 : 1) * dt,
        e.radius ?? 0.38
      );
      motions.set(e, {
        dx: next.x - e.x,
        dz: next.z - e.z,
        x: dt > 0 ? (next.x - e.x) / dt : steering.x * speed,
        z: dt > 0 ? (next.z - e.z) / dt : steering.z * speed
      });
    }
    // No sticky lock: re-evaluate current distances and reachable intercepts each tick.
    let nearest = null,
      aim = null,
      nd = Infinity;
    for (const e of this.enemies) {
      const d = Math.hypot(e.x - this.player.x, e.z - this.player.z);
      if (d >= nd) continue;
      const solution = interceptTarget(this.player, e, motions.get(e), this.muzzleOffset);
      if (solution) {
        nearest = e;
        nd = d;
        aim = solution;
      }
    }
    this.targetId = nearest?.id ?? null;
    if (aim) this.player.angle = aim.angle;
    else if (mag) this.player.angle = Math.atan2(input.x, input.z);
    if (!this.twoHanded) this.magicFire -= dt;
    if (!this.twoHanded && this.magicFire <= 0 && nearest) {
      this.magicFire = this.magic.evolved ? 1.8 : 3;
      this.castMagic();
    }
    this.fire -= dt;
    this.burstTimer -= dt;
    if (this.burstLeft > 0 && this.burstTimer <= 0) {
      this.fireMain();
      this.burstLeft--;
      this.burstTimer += 0.085;
    }
    if (this.fire <= 0) {
      this.fire += Math.max(
        !this.twoHanded && this.loadout.main === 'burst' ? 0.26 : 0,
        this.fireInterval * WEAPONS[this.twoHanded || this.loadout.main].cadence
      );
      this.fireMain();
      if (!this.twoHanded && this.loadout.main === 'burst') {
        this.burstLeft = 2;
        this.burstTimer = 0.085;
      }
    }
    for (let i = this.bullets.length - 1; i >= 0; i--) {
      const b = this.bullets[i],
        ax = b.x,
        az = b.z,
        travelDt = Math.min(dt, Math.max(0, b.life)),
        bx = ax + b.vx * travelDt,
        bz = az + b.vz * travelDt;
      // The visible bolt begins at the real muzzle. On its first tick only, also
      // sweep the short body-to-muzzle reach so hugging enemies cannot hide inside
      // the barrel. This still selects exactly one nearest target, never an area hit.
      let hit = Number.isFinite(b.birthX)
        ? nearestSegmentHit(this.enemies, b.birthX, b.birthZ, ax, az)
        : null;
      delete b.birthX;
      delete b.birthZ;
      if (!hit)
        hit = nearestSegmentHit(this.enemies, ax, az, bx, bz, motions, dt > 0 ? travelDt / dt : 0);
      b.x = bx;
      b.z = bz;
      b.life -= dt;
      if (hit) {
        const e = hit.enemy;
        {
          const dx = ax - e.x,
            dz = az - e.z,
            d = Math.hypot(dx, dz) || 1,
            r = Math.min(d, e.radius ?? 0.38);
          this.events.push({
            kind: 'hit',
            weaponId: b.weaponId,
            x: e.x + (dx / d) * r,
            z: e.z + (dz / d) * r,
            vx: b.vx,
            vz: b.vz
          });
        }
        if (b.burn) {
          e.burn = 3;
          e.burnPower = Math.max(e.burnPower || 0, b.burn);
        }
        if (b.splash) {
          this.events.push({
            kind: 'explosion',
            weaponId: b.weaponId,
            x: e.x,
            z: e.z,
            radius: b.splash
          });
          for (const target of [...this.enemies])
            if (Math.hypot(target.x - e.x, target.z - e.z) <= b.splash + (target.radius ?? 0.38))
              this.damageEnemy(target, b.damage ?? this.power);
        } else this.damageEnemy(e, b.damage ?? this.power);
        b.life = 0;
      }
      if (b.life <= 0 || Math.abs(b.x) > 19 || Math.abs(b.z) > 19) this.bullets.splice(i, 1);
    }
    if (this.allies.length) this.stepAllies(dt);
    let contactDamage = 0;
    for (const e of this.enemies) {
      const motion = motions.get(e);
      e.x += motion.dx;
      e.z += motion.dz;
      const dx = this.player.x - e.x,
        dz = this.player.z - e.z,
        d = Math.hypot(dx, dz);
      if (e.para && e.dash.phase !== 'dash') continue;
      if (e.rush || e.para) {
        const w = e.para ? e.dash : this.rush;
        // Sweep the row from its previous position through this step.
        const along = dx * w.dx + dz * w.dz;
        const advance = motion.dx * w.dx + motion.dz * w.dz;
        if (Math.abs(dx * w.dz - dz * w.dx) <= RUSH.width / 2 + 1e-9 &&
            along >= -advance - RUSH.reach - 1e-9 && along <= RUSH.reach + 1e-9)
          contactDamage = Math.max(contactDamage, 1);
        continue;
      }
      if (e.rushRest) continue;
      e.angle = Math.atan2(dx, dz);
      if (d < (e.radius ?? 0.38) + 0.42) contactDamage = Math.max(contactDamage, e.boss ? 2 : 1);
    }
    for (const h of this.hazards)
      if (
        !h.hit &&
        h.age >= h.windup &&
        Math.hypot(h.x - this.player.x, h.z - this.player.z) <= h.radius + 0.35
      ) {
        h.hit = true;
        contactDamage = Math.max(contactDamage, h.damage);
      }
    if (contactDamage) this.hurtPlayer(contactDamage);
    if (this.status === 'ended') return;
    for (let i = this.rescued.length - 1; i >= 0; i--) {
      const e = this.rescued[i];
      e.life -= dt;
      this.move(e, Math.sin(e.angle) * dt * 0.65, Math.cos(e.angle) * dt * 0.65);
      if (e.life <= 0) this.rescued.splice(i, 1);
    }
    if (this.exp >= this.nextExp) this.levelUp();
    else this.collectDrops();
  }
}
export class Stick {
  constructor() {
    this.id = null;
    this.x = 0;
    this.z = 0;
    this.origin = { x: 0, y: 0 };
  }
  begin(id, x, y) {
    if (this.id !== null) return false;
    this.id = id;
    this.origin = { x, y };
    this.x = this.z = 0;
    return true;
  }
  move(id, x, y) {
    if (this.id === null || id !== this.id) return false;
    let dx = x - this.origin.x,
      dy = y - this.origin.y,
      len = Math.hypot(dx, dy),
      scale = Math.max(48, len);
    this.x = dx / scale;
    this.z = dy / scale;
    return true;
  }
  end(id) {
    if (this.id === null || id !== this.id) return false;
    this.reset();
    return true;
  }
  reset() {
    this.id = null;
    this.x = this.z = 0;
  }
}
