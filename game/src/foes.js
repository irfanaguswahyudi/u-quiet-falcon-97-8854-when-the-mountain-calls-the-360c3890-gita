// foes.js — the fourteen creatures of the pass.
// One job: define every foe and how it moves. AI is deliberately simple
// and readable: chase what you see, flee when hurt, shoot from range.
// Each foe is ordinary — the tactics come from terrain, gear and stance,
// never from a boss script.
export const FOES = {
  goat:    { glyph: "G", name: "Mountain Goat", hp: 6,  dmg: 2, speed: 1, ranged: false, fleeAt: 2, desc: "Skittish. Flees when hurt." },
  crow:    { glyph: "c", name: "Carrion Crow", hp: 4,  dmg: 2, speed: 1, ranged: true,  fleeAt: 1, range: 3, desc: "Harries from range; will not close." },
  wolf:    { glyph: "w", name: "Grey Wolf",     hp: 9,  dmg: 3, speed: 1, ranged: false, fleeAt: 3, desc: "Hunts in the open; fears fire." },
  hound:   { glyph: "h", name: "Pass Hound",    hp: 10, dmg: 3, speed: 1, ranged: false, fleeAt: 3, desc: "Fast. Closes one tile every turn." },
  bat:     { glyph: "b", name: "Cave Bat",      hp: 3,  dmg: 1, speed: 2, ranged: false, fleeAt: 1, desc: "Darts in, darts away." },
  snake:   { glyph: "s", name: "Scree Snake",   hp: 5,  dmg: 3, speed: 1, ranged: false, fleeAt: 2, desc: "Waits on scree, then strikes." },
  leopard: { glyph: "L", name: "Snow Leopard",  hp: 10, dmg: 3, speed: 1, ranged: false, fleeAt: 4, desc: "Patient. Strikes from high ground." },
  wraith:  { glyph: "W", name: "Ice Wraith",    hp: 8,  dmg: 2, speed: 1, ranged: true,  fleeAt: 2, range: 4, desc: "Chills from range across the ice." },
  shade:   { glyph: "S", name: "Cursed Shade",  hp: 9,  dmg: 3, speed: 1, ranged: false, fleeAt: 3, desc: "The Hollow's dead, still walking." },
  brigand: { glyph: "B", name: "Brigand",       hp: 12, dmg: 4, speed: 1, ranged: false, fleeAt: 3, desc: "Blocks the path and demands a toll of blood." },
  troll:   { glyph: "O", name: "Rock Troll",    hp: 16, dmg: 5, speed: 1, ranged: false, fleeAt: 5, desc: "Slow, heavy, and hard to move." },
  imp:     { glyph: "i", name: "Ember Imp",     hp: 5,  dmg: 2, speed: 2, ranged: true,  fleeAt: 1, range: 3, desc: "Throws embers; hates water and oil." },
  wight:   { glyph: "X", name: "Barrow Wight",  hp: 11, dmg: 4, speed: 1, ranged: false, fleeAt: 4, desc: "Old anger in old bones." },
  beast:   { glyph: "M", name: "Mountain Beast",hp: 22, dmg: 6, speed: 1, ranged: false, fleeAt: 6, desc: "The den's master. Drive it out — or die trying." },
};

export const FOE_COUNT = Object.keys(FOES).length; // 14

// Directional label so two foes of one kind are never confused in the
// log: "the west hound flees" vs "the east hound closes" are different
// animals. (combat.js foeLabel is the same naming for the panel.)
export function foeDirLabel(foe, player) {
  const dx = foe.x - player.x;
  const dy = foe.y - player.y;
  let dir = "here";
  if (dx !== 0 || dy !== 0) {
    const ax = Math.abs(dx);
    const ay = Math.abs(dy);
    if (dx !== 0 && dy !== 0 && Math.min(ax, ay) * 2 >= Math.max(ax, ay)) {
      dir = `${dy < 0 ? "NE" : "SE"}`.replace("E", dx > 0 ? "E" : "W");
    } else if (ax > ay) dir = dx > 0 ? "east" : "west";
    else dir = dy > 0 ? "south" : "north";
  }
  return `${dir} ${foe.name.split(" ").pop().toLowerCase()}`;
}

export function makeFoe(kind, x, y, id) {
  const def = FOES[kind];
  return {
    id, kind, glyph: def.glyph, name: def.name,
    x, y, hp: def.hp, maxHp: def.hp, dmg: def.dmg,
    speed: def.speed, ranged: def.ranged, fleeAt: def.fleeAt,
    range: def.range || 0, alive: true, cooldown: 0, burning: 0, fledTurns: 0, rallied: false,
  };
}

// One foe's turn. ctx: { tiles, tileAt, player:{x,y}, rng, foeAt, log,
// onPlayerDamage(dmg, source), canSee(x0,y0,x1,y1) }.
// Returns a short narration string (or "" when nothing happened).
export function foeStep(foe, ctx) {
  if (!foe.alive) return "";
  if (foe.burning > 0) {
    foe.burning--;
    foe.hp -= 6;
    if (foe.hp <= 0) {
      foe.alive = false;
      return `The ${foeDirLabel(foe, ctx.player)} burns to ash.`;
    }
  }
  const dx = ctx.player.x - foe.x;
  const dy = ctx.player.y - foe.y;
  const dist = Math.abs(dx) + Math.abs(dy);
  const def = FOES[foe.kind];
  const sees = dist <= 9 && ctx.canSee(foe.x, foe.y, ctx.player.x, ctx.player.y);

  // A foe that just fled stays fled for a few turns — no instant yo-yo.
  if (foe.fledTurns > 0) {
    foe.fledTurns--;
    // A foe that fled INTO its pack rallies: standing with its own kind
    // again, it stops fleeing for good and will come back with them.
    // Striking a hound east into the leopard does not remove it — it
    // buys three turns and returns a pair. A foe that fled alone
    // stays skittish and flees again whenever you close in.
    if (foe.fledTurns === 0 && !foe.rallied && ctx.foes &&
        ctx.foes.some((f) => f.alive && f !== foe &&
          Math.abs(f.x - foe.x) + Math.abs(f.y - foe.y) <= 3)) {
      foe.rallied = true;
      return `The ${foeDirLabel(foe, ctx.player)} rallies with its pack — it will not flee again.`;
    }
    if (ctx.rng.chance(0.5)) {
      const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
      const d = dirs[Math.floor(ctx.rng.next() * 4)];
      ctx.tryMoveFoe(foe, foe.x + d[0], foe.y + d[1]);
    }
    return "";
  }

  // Flee when hurt: away from the player, one tile (try straight away,
  // then sideways — a corridor jam must not freeze a fleeing foe).
  if (!foe.rallied && foe.hp <= def.fleeAt && dist <= 3) {
    foe.fledTurns = 3;
    const nx = foe.x - Math.sign(dx);
    const ny = foe.y - Math.sign(dy);
    if (ctx.tryMoveFoe(foe, nx, ny)) return `The ${foeDirLabel(foe, ctx.player)} flees.`;
    for (const [sx, sy] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) {
      if (ctx.tryMoveFoe(foe, foe.x + sx, foe.y + sy)) return `The ${foeDirLabel(foe, ctx.player)} flees.`;
    }
    return "";
  }
  // Leash: beyond 5 tiles a foe loses interest and wanders instead of
  // converging from across the map — otherwise the whole region gangs up.
  if (dist > 5) {
    if (ctx.rng.chance(0.3)) {
      const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
      const d = dirs[Math.floor(ctx.rng.next() * 4)];
      ctx.tryMoveFoe(foe, foe.x + d[0], foe.y + d[1]);
    }
    return "";
  }
  if (!sees) {
    // Wander: a slow step in a random open direction.
    if (ctx.rng.chance(0.3)) {
      const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
      const d = dirs[Math.floor(ctx.rng.next() * 4)];
      ctx.tryMoveFoe(foe, foe.x + d[0], foe.y + d[1]);
    }
    return "";
  }
  // Ranged foes hold their distance and shoot.
  if (def.ranged && dist <= def.range) {
    if (foe.cooldown > 0) { foe.cooldown--; return ""; }
    foe.cooldown = 1;
    ctx.onPlayerDamage(def.dmg, foe.name);
    return `The ${foeDirLabel(foe, ctx.player)} strikes from range for ${def.dmg}.`;
  }
  if (def.ranged && dist > def.range) {
    if (dist <= def.range + 2) { stepToward(foe, dx, dy, ctx); return ""; }
    return ""; // hold ground beyond shooting range; do not chase forever
  }
  // Melee: adjacent means attack, otherwise close in.
  if (dist === 1) {
    ctx.onPlayerDamage(def.dmg, foe.name);
    return `The ${foeDirLabel(foe, ctx.player)} hits you for ${def.dmg}.`;
  }
  // Fast foes (speed 2) close two tiles.
  let moved = stepToward(foe, dx, dy, ctx);
  if (foe.speed >= 2 && moved) {
    const dx2 = ctx.player.x - foe.x;
    const dy2 = ctx.player.y - foe.y;
    if (Math.abs(dx2) + Math.abs(dy2) > 1) stepToward(foe, dx2, dy2, ctx);
  }
  // A move is not narration: returning the boolean here put a bare
  // "true" line into the player's event log.
  return "";
}

function stepToward(foe, dx, dy, ctx) {
  // Prefer the axis with the larger gap; never step onto the player,
  // a chasm, rubble, or another foe.
  const tryFirst = Math.abs(dx) >= Math.abs(dy)
    ? [[Math.sign(dx), 0], [0, Math.sign(dy)]]
    : [[0, Math.sign(dy)], [Math.sign(dx), 0]];
  for (const [sx, sy] of tryFirst) {
    if (sx === 0 && sy === 0) continue;
    if (ctx.tryMoveFoe(foe, foe.x + sx, foe.y + sy)) return true;
  }
  // Blocked head-on — usually by fire. A foe behind a burning splash
  // does not stand and watch it burn: it takes the real detour around
  // the flame (pathfound by the caller, who owns the map), so fire
  // buys exactly the detour's length, no more and no less. In a
  // sealed corridor there is no detour and it waits out the fire.
  if (ctx.detourStep) {
    const step = ctx.detourStep(foe);
    if (step && ctx.tryMoveFoe(foe, step.x, step.y)) return true;
  }
  return false;
}

// Turns until the nearest chasing foe reaches the player (for the HUD
// threat countdown). Infinity when nothing is closing in.
export function threatTurns(foes, player) {
  let best = Infinity;
  for (const f of foes) {
    if (!f.alive || f.ranged) continue;
    const d = Math.abs(f.x - player.x) + Math.abs(f.y - player.y);
    if (d <= 9) best = Math.min(best, Math.max(1, d - 1));
  }
  return best;
}
