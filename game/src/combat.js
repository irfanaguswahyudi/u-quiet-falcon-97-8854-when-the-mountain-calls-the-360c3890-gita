// combat.js — what a fight costs, in numbers the player can see.
// One job: turn stance + reach + terrain + gear into one attack result,
// and keep the three-way choice honest: HOLD, FALL BACK and BURN must
// each win in a different situation, so the numbers are shown, not hidden.
// No option is ever marked "best": the right move depends on the
// player's oil, HP, stamina and the ground under their feet.
import { tileAt, findPath, MAP_W, MAP_H } from "./world.js";
import { FOES } from "./foes.js";

export const STANCES = ["HOLD", "GUARD", "FALL BACK"];

export function stanceBonus(stance) {
  // HOLD: +1 damage, full damage taken. GUARD: -1 damage (the braced
  // spear strikes weaker — that lost point is the real price of the
  // stance, and it can be the point that would have made a foe flee),
  // half damage taken (quarter with a shield). FALL BACK: -1 damage,
  // step away first. No stance is free: each trades damage dealt
  // against damage taken or ground given up.
  if (stance === "HOLD") return { dmg: 1, taken: 1 };
  if (stance === "GUARD") return { dmg: -1, taken: 0.5 };
  return { dmg: -1, taken: 1 };
}

// A foe's name with the direction it threatens from, so two hounds in
// one frame are never confused: "the west hound flees" and "the east
// hound closes" are different animals, and the log/panel say so.
export function foeLabel(foe, player) {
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
  const short = foe.name.split(" ").pop().toLowerCase();
  return `${dir} ${short}`;
}

// Resolve one player attack against a foe. ctx: { hasGear(id), playerTile,
// foeTile, stance, rng }. Returns { damage, reach, notes[] }.
export function playerAttack(ctx) {
  const notes = [];
  const hasSpear = ctx.hasGear("spear");
  const base = hasSpear ? 7 : 5;
  const reach = hasSpear ? 2 : 1;
  let dmg = base + stanceBonus(ctx.stance).dmg;
  if (ctx.playerTile === "^") { dmg += 2; notes.push("HIGH GROUND +2"); }
  if (ctx.foeTile === "~") { dmg += 1; notes.push("FOE ON ICE +1 (off balance)"); }
  if (ctx.foeBurning) { dmg += 2; notes.push("BURNING FOE +2"); }
  return { damage: Math.max(1, dmg), reach, notes, weapon: hasSpear ? "Spear" : "Fists" };
}

// Damage the player actually takes, after stance and shield.
export function damageTaken(raw, stance, hasShield) {
  let taken = raw * stanceBonus(stance).taken;
  if (stance === "GUARD" && hasShield) taken *= 0.5;
  return Math.max(1, Math.round(taken));
}

// Where the thrown oil would land: two tiles ahead, in the facing direction.
function burnTarget(player) {
  const [dx, dy] = player.facing || [1, 0];
  return { x: player.x + dx * 2, y: player.y + dy * 2 };
}

// The splash: oil thrown two tiles ahead spreads three tiles wide
// across the throw — a wall of fire, not a point. That width is the
// tactic: it splits a pursuing pack from the climber (detour around
// the ends, or wait out 3 turns), denies one approach while another
// stays open, and seals the climber's own road just as completely.
// Splash tiles that land on stone, chasm or rubble do not catch.
export function burnSplash(player, region) {
  const [dx, dy] = player.facing || [1, 0];
  const c = burnTarget(player);
  const tiles = [];
  for (const o of [-1, 0, 1]) {
    const x = c.x + dy * o;
    const y = c.y + dx * o;
    const ch = region ? tileAt(region, x, y) : ".";
    if (ch === "#" || ch === "≈" || ch === "%") continue;
    tiles.push({ x, y });
  }
  return tiles;
}

// Is there more oil lying in this region? Scarcity is a real cost: oil
// spent here cannot be bought back, and the region may hold no more.
function oilLeftInRegion(ctx) {
  if (!ctx.region || !ctx.region.items) return false;
  return ctx.region.items.some((i) => !i.taken && i.id === "oil");
}

// Does the fire tile sit on the player's only road out? A burning tile
// blocks the player too, so burning the only crossing traps the climber
// on this bank for the 3 turns the fire lasts.
function selfBlockCost(ctx) {
  const target = burnTarget(ctx.player);
  if (!ctx.region) return 0;
  const ch = tileAt(ctx.region, target.x, target.y);
  if (ch === "#" || ch === "≈") return 0; // the throw fizzles: no fire, no block
  const exit = ctx.region.exit;
  const open = findPath(ctx.region, ctx.player.x, ctx.player.y, exit.x, exit.y);
  if (!open) return 0;
  // Re-run the path with the target tile sealed: if the road is gone or
  // much longer, the fire is blocking the climber's own way out.
  const sealed = { ...ctx.region, tiles: ctx.region.tiles.map((row) => row.slice()) };
  for (const t of burnSplash(ctx.player, ctx.region)) sealed.tiles[t.y][t.x] = "#";
  const detour = findPath(sealed, ctx.player.x, ctx.player.y, exit.x, exit.y);
  if (!detour) return 6;
  return detour.length > open.length + 4 ? 3 : 0;
}


// Nearest reachable high ground (^) within a few steps, by real path —
// not just "a ^ is somewhere nearby". The FALL BACK option and its gold
// map marker both point at this exact tile, so the text and the map can
// never disagree about where falling back would actually take you.
export function nearestHighGround(region, player, maxSteps = 8) {
  if (!region) return null;
  if (tileAt(region, player.x, player.y) === "^") {
    return { x: player.x, y: player.y, steps: 0, dir: "here", path: [] };
  }
  let best = null;
  for (let y = 0; y < region.tiles.length; y++) {
    for (let x = 0; x < region.tiles[y].length; x++) {
      if (region.tiles[y][x] !== "^") continue;
      if (Math.abs(x - player.x) + Math.abs(y - player.y) > maxSteps + 2) continue;
      const path = findPath(region, player.x, player.y, x, y);
      if (path && path.length <= maxSteps && (!best || path.length < best.steps)) {
        const dx = Math.sign(x - player.x);
        const dy = Math.sign(y - player.y);
        const dir = (dy < 0 ? "N" : dy > 0 ? "S" : "") + (dx < 0 ? "W" : dx > 0 ? "E" : "") || "here";
        // The exact route tiles, so the map can dot the way (including
        // the intermediate tile where the climber is exposed mid-move)
        // and the exposure simulation walks the same ground.
        best = { x, y, steps: path.length, dir, path };
      }
    }
  }
  return best;
}

// The spatial half of the choice, drawn on the map itself: which tiles
// are threatened next turn (red), where FALL BACK actually lands (gold
// ^), and which tile BURN would set alight (orange). Computed from the
// same movement rules the foes use — a foe that is leashed, fleeing or
// holding its range does not paint a threat it will not make. No tile
// is ever marked "best": the markers show facts, the player decides.
export function tacticalMarkers(ctx) {
  const { player, foes, region } = ctx;
  const fires = ctx.fires || new Map();
  const threatened = [];
  const seen = new Set();
  const mark = (x, y, kind) => {
    const k = `${x},${y}`;
    if (!seen.has(k)) { seen.add(k); threatened.push({ x, y, kind }); }
  };
  const stepTowardTile = (foe) => {
    const dx = player.x - foe.x;
    const dy = player.y - foe.y;
    const tries = Math.abs(dx) >= Math.abs(dy)
      ? [[Math.sign(dx), 0], [0, Math.sign(dy)]]
      : [[0, Math.sign(dy)], [Math.sign(dx), 0]];
    for (const [sx, sy] of tries) {
      if (sx === 0 && sy === 0) continue;
      const nx = foe.x + sx;
      const ny = foe.y + sy;
      if (nx === player.x && ny === player.y) continue;
      const ch = region ? tileAt(region, nx, ny) : ".";
      if (ch === "#" || ch === "≈" || ch === "%") continue;
      if (fires.has(`${nx},${ny}`)) continue;
      if (foes.some((f) => f.alive && f !== foe && f.x === nx && f.y === ny)) continue;
      return { x: nx, y: ny };
    }
    return null;
  };
  for (const foe of foes) {
    if (!foe.alive) continue;
    const dist = Math.abs(foe.x - player.x) + Math.abs(foe.y - player.y);
    if (dist > 5) continue; // leashed: it wanders, it does not close
    if (foe.fledTurns > 0) continue; // already fleeing
    const def = FOES[foe.kind];
    if (!foe.rallied && foe.hp <= def.fleeAt && dist <= 3) continue; // about to flee
    if (def.ranged) {
      if (dist <= def.range) mark(player.x, player.y, foe.kind);
      else if (dist <= def.range + 2) {
        const t = stepTowardTile(foe);
        if (t) mark(t.x, t.y, foe.kind);
      }
      continue;
    }
    if (dist === 1) { mark(player.x, player.y, foe.kind); continue; }
    const t = stepTowardTile(foe);
    if (t) mark(t.x, t.y, foe.kind);
  }
  const fallback = nearestHighGround(region, player);
  let burn = null;
  if (ctx.oilLeft > 0 && ctx.hasGear("torch") && player.torchFuel > 0) {
    const t = burnTarget(player);
    const ch = region ? tileAt(region, t.x, t.y) : ".";
    if (ch !== "#" && ch !== "≈") {
      const occupant = foes.find((f) => f.alive && f.x === t.x && f.y === t.y) || null;
      burn = { x: t.x, y: t.y, occupant: occupant ? occupant.name : null, tiles: burnSplash(player, region) };
    }
  }
  return { threatened, fallback, burn };
}

// What one foe will do to a climber who stays put, mirroring foeStep's
// rules (leash, flee threshold, ranged hold, cooldown, speed). hitIn is
// turns until damage lands: a melee foe 2 tiles out steps adjacent next
// turn and hits the turn after, so hitIn is 2, not 1.
export function threatOf(foe, player) {
  const def = FOES[foe.kind];
  const dist = Math.abs(foe.x - player.x) + Math.abs(foe.y - player.y);
  const base = { foe, label: foeLabel(foe, player), dist, dmg: def.dmg, hitIn: Infinity, state: "far" };
  if (!foe.alive) return { ...base, state: "dead" };
  if (foe.fledTurns > 0) return { ...base, state: "fled" };
  if (!foe.rallied && foe.hp <= def.fleeAt && dist <= 3) return { ...base, state: "fleeing" };
  if (dist > 5) return { ...base, state: "leashed" };
  if (def.ranged) {
    if (dist <= def.range) return { ...base, state: "shooting", hitIn: foe.cooldown > 0 ? 2 : 1 };
    if (dist <= def.range + 2) return { ...base, state: "closing", hitIn: dist - def.range + 1 };
    return { ...base, state: "holding" };
  }
  if (dist === 1) return { ...base, state: "adjacent", hitIn: 1 };
  const stepsToAdjacent = Math.ceil((dist - 1) / (def.speed || 1));
  return { ...base, state: "closing", hitIn: stepsToAdjacent + 1 };
}

// Simulate the foes' next turns while the climber follows `path` (one
// tile per turn, then stays), mirroring foeStep without its random
// wander: fleeing foes run, leashed foes ignore you, ranged foes shoot
// on cooldown, melee foes close and hit from adjacent, fire tiles block
// foe movement and set occupants burning (6/turn). This is the engine
// the panel's exposure numbers come from — the tests execute the same
// moves through the real turn engine and compare the damage taken.
export function simulateExposure(ctx, { path = [], turns = 1, stance = "HOLD", foeMods = new Map(), fireTiles = new Set() } = {}) {
  const region = ctx.region;
  const shield = ctx.hasGear("shield");
  const foes = ctx.foes.filter((f) => f.alive).map((f) => {
    const mod = foeMods.get(f.id) || {};
    return { ...f, ...mod, label: foeLabel(f, ctx.player) };
  });
  let px = ctx.player.x;
  let py = ctx.player.y;
  const hits = [];
  let damage = 0;
  const blocked = (x, y, self) => {
    if (x === px && y === py) return true;
    const ch = region ? tileAt(region, x, y) : ".";
    if (ch === "#" || ch === "≈" || ch === "%") return true;
    if (fireTiles.has(`${x},${y}`)) return true;
    return foes.some((f) => f.alive && f !== self && f.x === x && f.y === y);
  };
  const stepToward = (foe) => {
    const dx = px - foe.x;
    const dy = py - foe.y;
    const tries = Math.abs(dx) >= Math.abs(dy)
      ? [[Math.sign(dx), 0], [0, Math.sign(dy)]]
      : [[0, Math.sign(dy)], [Math.sign(dx), 0]];
    for (const [sx, sy] of tries) {
      if (sx === 0 && sy === 0) continue;
      if (!blocked(foe.x + sx, foe.y + sy, foe)) { foe.x += sx; foe.y += sy; return true; }
    }
    // Blocked head-on (fire): take the real detour, as foeStep does.
    if (region && fireTiles.size) {
      const sealed = { ...region, tiles: region.tiles.map((row) => row.slice()) };
      for (const k of fireTiles) {
        const [fx, fy] = k.split(",").map(Number);
        if (sealed.tiles[fy]) sealed.tiles[fy][fx] = "#";
      }
      const path = findPath(sealed, foe.x, foe.y, px, py);
      if (path && path.length && !blocked(path[0].x, path[0].y, foe)) {
        foe.x = path[0].x; foe.y = path[0].y; return true;
      }
    }
    return false;
  };
  for (let t = 0; t < turns; t++) {
    if (t < path.length) { px = path[t].x; py = path[t].y; }
    // Fire tick: standing in fire sets a foe burning before it acts.
    for (const foe of foes) {
      if (foe.alive && fireTiles.has(`${foe.x},${foe.y}`)) foe.burning = 3;
    }
    for (const foe of foes) {
      if (!foe.alive) continue;
      const def = FOES[foe.kind];
      if (foe.burning > 0) {
        foe.burning--;
        foe.hp -= 6;
        if (foe.hp <= 0) { foe.alive = false; continue; }
      }
      const dist = Math.abs(foe.x - px) + Math.abs(foe.y - py);
      if (foe.fledTurns > 0) {
        foe.fledTurns--;
        if (foe.fledTurns === 0 && !foe.rallied &&
            foes.some((f) => f.alive && f !== foe &&
              Math.abs(f.x - foe.x) + Math.abs(f.y - foe.y) <= 3)) foe.rallied = true;
        continue;
      }
      if (!foe.rallied && foe.hp <= def.fleeAt && dist <= 3) {
        foe.fledTurns = 3;
        const away = [[foe.x - Math.sign(px - foe.x), foe.y - Math.sign(py - foe.y)],
          [foe.x, foe.y + 1], [foe.x, foe.y - 1], [foe.x + 1, foe.y], [foe.x - 1, foe.y]];
        for (const [nx, ny] of away) {
          if (!blocked(nx, ny, foe)) { foe.x = nx; foe.y = ny; break; }
        }
        continue;
      }
      if (dist > 5) continue; // leashed
      if (def.ranged) {
        if (dist <= def.range) {
          if (foe.cooldown > 0) { foe.cooldown--; continue; }
          foe.cooldown = 1;
          const taken = damageTaken(def.dmg, stance, shield);
          damage += taken;
          hits.push({ label: foe.label, raw: def.dmg, taken, turn: t + 1, ranged: true });
        } else if (dist <= def.range + 2) stepToward(foe);
        continue;
      }
      if (dist === 1) {
        const taken = damageTaken(def.dmg, stance, shield);
        damage += taken;
        hits.push({ label: foe.label, raw: def.dmg, taken, turn: t + 1, ranged: false });
        continue;
      }
      let moved = stepToward(foe);
      if ((def.speed || 1) >= 2 && moved && Math.abs(foe.x - px) + Math.abs(foe.y - py) > 1) stepToward(foe);
    }
  }
  return { damage, hits, foes, endPos: { x: px, y: py } };
}

function hitsText(sim, fallback = "nothing hits you") {
  if (!sim.hits.length) return fallback;
  return sim.hits.map((h) => `${h.label} ${h.ranged ? "shoots" : "hits"} ${h.taken}`).join(" + ");
}

// The three-way choice for an ordinary encounter, in short concrete
// sentences computed from the live state — no paragraph, no COST /
// BENEFIT / RISK scaffolding, nothing marked best. Each option is a
// label naming the real key/action plus two lines: what it does to the
// named foe, and what it costs you while you do it. Exposure numbers
// come from simulateExposure, the same rules the turn engine executes.
// ctx: { player, foes, hasGear, stance, oilLeft, region, fires }.
export function tacticalOptions(ctx) {
  const { player, foes } = ctx;
  const near = foes.filter((f) => f.alive && Math.abs(f.x - player.x) + Math.abs(f.y - player.y) <= 9);
  const threats = near.map((f) => threatOf(f, player))
    .sort((a, b) => a.hitIn - b.hitIn || a.dist - b.dist);
  const closest = near.length
    ? Math.min(...near.map((f) => Math.abs(f.x - player.x) + Math.abs(f.y - player.y)))
    : 99;
  const turnsToClose = closest === 99 ? "—" : Math.max(1, closest - 1);
  const atk = playerAttack({ ...ctx, stance: "HOLD", playerTile: ctx.playerTile, foeTile: ".", foeBurning: false });
  const guardAtk = playerAttack({ ...ctx, stance: "GUARD", playerTile: ctx.playerTile, foeTile: ".", foeBurning: false });
  const scarce = !oilLeftInRegion(ctx);
  const high = nearestHighGround(ctx.region, player);
  const markers = tacticalMarkers(ctx);
  if (high && markers.fallback) markers.fallbackPath = high.path || [];
  // A foe the weapon can actually strike this turn: cardinal, in reach.
  const inReachFoe = near
    .filter((f) => (f.x === player.x || f.y === player.y) &&
      Math.abs(f.x - player.x) + Math.abs(f.y - player.y) <= atk.reach)
    .sort((a, b) => a.hp - b.hp)[0] || null;
  const arrowTo = (f) => (f.x > player.x ? "→" : f.x < player.x ? "←" : f.y > player.y ? "↓" : "↑");
  const afterStrike = (foe, dmg) => {
    const hpAfter = foe.hp - dmg;
    if (hpAfter <= 0) return { hpAfter: 0, fate: "dead" };
    if (hpAfter <= FOES[foe.kind].fleeAt) return { hpAfter, fate: "it flees" };
    return { hpAfter, fate: "it stays" };
  };

  // --- STRIKE and GUARD: two plans, priced side by side, neither
  // buried inside the other. STRIKE removes the foe now but a foe that
  // flees into its pack rallies and returns with it; GUARD takes less
  // now and keeps the foe in reach to finish, at the price of the
  // weaker strike and the pack closing behind it. Downstream numbers
  // come from simulateExposure over the next turns, player holding
  // this tile — the tests execute the same turns for real.
  let hold;
  let guard;
  if (inReachFoe) {
    const label = foeLabel(inReachFoe, player);
    const res = afterStrike(inReachFoe, atk.damage);
    const gRes = afterStrike(inReachFoe, guardAtk.damage);
    const mods = new Map([[inReachFoe.id, { hp: res.hpAfter, alive: res.hpAfter > 0 }]]);
    const sim = simulateExposure(ctx, { turns: 1, stance: "HOLD", foeMods: mods });
    const gMods = new Map([[inReachFoe.id, { hp: gRes.hpAfter, alive: gRes.hpAfter > 0 }]]);
    const gSim = simulateExposure(ctx, { turns: 1, stance: "GUARD", foeMods: gMods });
    // Where does a fleeing foe land, and who is waiting there?
    let downstream = "oil kept; the ground stays yours";
    if (res.fate === "it flees") {
      const long = simulateExposure(ctx, { turns: 7, stance: "HOLD", foeMods: mods });
      const back = long.hits.find((h) => h.label === label && h.turn > 1);
      const pack = near.filter((f) => f.id !== inReachFoe.id && f.fledTurns === 0 &&
        Math.abs(f.x - inReachFoe.x) + Math.abs(f.y - inReachFoe.y) <= 4)
        .sort((a, b) => (Math.abs(a.x - inReachFoe.x) + Math.abs(a.y - inReachFoe.y)) -
          (Math.abs(b.x - inReachFoe.x) + Math.abs(b.y - inReachFoe.y)))[0];
      downstream = back && pack
        ? `it flees to the ${foeLabel(pack, player)}, rallies — back hitting ${back.taken} in ${back.turn} if you hold here`
        : back
          ? `rallied, it is back hitting ${back.taken} in ${back.turn} if you hold here`
          : "it flees alone and stays fled while you keep your distance";
    } else if (res.fate === "dead") {
      downstream = "oil kept; nothing returns from that";
    }
    hold = {
      id: "hold",
      label: `STRIKE ${arrowTo(inReachFoe)} ${label} — ${atk.weapon} reach ${atk.reach} (stance 1)`,
      lines: [
        `${atk.damage} dmg → ${label} ${res.hpAfter} HP, ${res.fate}; ${hitsText(sim, "nothing hits back")}`,
        downstream,
      ],
    };
    const finishable = gRes.hpAfter > 0 && gRes.hpAfter <= guardAtk.damage;
    const packBehind = near.filter((f) => f.id !== inReachFoe.id && f.fledTurns === 0 && !FOES[f.kind].ranged)
      .sort((a, b) => (Math.abs(a.x - player.x) + Math.abs(a.y - player.y)) -
        (Math.abs(b.x - player.x) + Math.abs(b.y - player.y)))[0];
    guard = {
      id: "guard",
      label: `GUARD ${arrowTo(inReachFoe)} ${label} — braced strike (stance 2)`,
      lines: [
        `${guardAtk.damage} dmg → ${label} ${gRes.hpAfter} HP, ${gRes.fate}; ${hitsText(gSim, "nothing hits back")} (${gSim.damage} taken not ${sim.damage})`,
        finishable
          ? `next ${guardAtk.damage}-dmg strike kills it before it hits${packBehind ? `; ${foeLabel(packBehind, player)} then closes` : ""}`
          : `weaker strike is the price; hits on you are ${ctx.hasGear("shield") ? "quartered" : "halved"}`,
      ],
    };
  } else {
    const t = threats.find((x) => x.hitIn !== Infinity) || threats[0];
    hold = {
      id: "hold",
      label: "HOLD THIS GROUND — stance 1, strike or wait",
      lines: [
        t && t.hitIn !== Infinity
          ? `${t.label} ${t.dist} out, hits ${t.dmg} in ${t.hitIn}; ${atk.weapon} ${atk.damage} at reach ${atk.reach}`
          : `no foe closing; ${atk.weapon} ${atk.damage} dmg at reach ${atk.reach}, oil kept`,
        "full strike, full damage taken — the ground is the wager",
      ],
    };
    guard = {
      id: "guard",
      label: "GUARD THIS GROUND — stance 2, braced",
      lines: [
        t && t.hitIn !== Infinity
          ? `that hit lands ${damageTaken(t.dmg, "GUARD", ctx.hasGear("shield"))} not ${damageTaken(t.dmg, "HOLD", ctx.hasGear("shield"))}; strike ${guardAtk.damage} not ${atk.damage}`
          : `hits ${ctx.hasGear("shield") ? "quartered" : "halved"}; strike ${guardAtk.damage} not ${atk.damage}`,
        "survive the close-in, finish it in reach next turn",
      ],
    };
  }

  // --- FALL BACK to high ground, route + exposure priced ---
  let fallBack;
  if (high && high.steps === 0) {
    fallBack = {
      id: "fallback",
      label: "FALL BACK TO ^ — you already stand on it",
      lines: [
        `strike from here: ${atk.damage} dmg with the +2 high-ground bonus`,
        `giving up ^ loses the bonus; foes must come to you`,
      ],
    };
  } else if (high) {
    const sim = simulateExposure(ctx, { path: high.path, turns: high.steps, stance: player.stance });
    const dmgFromHigh = playerAttack({ ...ctx, stance: "HOLD", playerTile: "^", foeTile: ".", foeBurning: false }).damage;
    const killable = near.filter((f) => f.hp <= dmgFromHigh && f.hp > atk.damage)
      .sort((a, b) => (Math.abs(a.x - player.x) + Math.abs(a.y - player.y)) - (Math.abs(b.x - player.x) + Math.abs(b.y - player.y)))[0];
    fallBack = {
      id: "fallback",
      label: `FALL BACK TO ^ — ${high.steps} move${high.steps === 1 ? "" : "s"} ${high.dir} (dotted route)`,
      lines: [
        `on the way: ${hitsText(sim, "no hits")}; ${high.steps} stamina, pack closes behind you`,
        killable
          ? `then ${dmgFromHigh} dmg from ^ — one-hit kill on the ${killable.hp} HP ${foeLabel(killable, player)}`
          : `then ${dmgFromHigh} dmg from ^ (+2) when a foe comes in reach`,
      ],
    };
  } else {
    fallBack = {
      id: "fallback",
      label: "FALL BACK TO ^ — no high ground within 8 steps",
      lines: [
        `retreating on flat ground: foes close 1 tile a turn`,
        `the +2 dmg needs a ^ tile; none is reachable here`,
      ],
    };
  }

  // --- BURN: spend stated as a quantity, effect + self-cost priced ---
  let burn;
  const target = burnTarget(player);
  if (ctx.oilLeft <= 0) {
    burn = {
      id: "burn",
      label: "THROW OIL + TORCH — T aims, F throws",
      lines: ["no oil left — this option is gone", "find an oil flask; fire needs oil and a lit torch"],
    };
  } else if (!ctx.hasGear("torch") || player.torchFuel <= 0) {
    burn = {
      id: "burn",
      label: "THROW OIL + TORCH — T aims, F throws",
      lines: [`spend 1 of ${ctx.oilLeft} oil — but no lit torch to light it`, "oil without flame is just a wet tile"],
    };
  } else if (!markers.burn) {
    burn = {
      id: "burn",
      label: "THROW OIL + TORCH — T aims, F throws",
      lines: [`spend 1 of ${ctx.oilLeft} oil — it would splash on stone/void`, "T aims the throw at real ground first"],
    };
  } else {
    const splash = burnSplash(player, ctx.region);
    const occupant = near.find((f) => f.x === target.x && f.y === target.y) || null;
    const sim = simulateExposure(ctx, { turns: 1, stance: player.stance, fireTiles: new Set(splash.map((t) => `${t.x},${t.y}`)) });
    // Who does the fire actually delay? Path each near foe to the
    // climber with the burn tile sealed, against the open path.
    let delayText = "the pack must detour around the wall";
    if (ctx.region) {
      const sealed = { ...ctx.region, tiles: ctx.region.tiles.map((row) => row.slice()) };
      for (const t of splash) sealed.tiles[t.y][t.x] = "#";
      let bestDelay = null;
      for (const f of near) {
        if (occupant && f.id === occupant.id) continue;
        if (f.fledTurns > 0) continue;
        const open = findPath(ctx.region, f.x, f.y, player.x, player.y);
        const detour = findPath(sealed, f.x, f.y, player.x, player.y);
        if (!open) continue;
        const extra = detour ? detour.length - open.length : Infinity;
        if (extra >= 2 && (!bestDelay || extra > bestDelay.extra)) {
          bestDelay = { foe: f, extra };
        }
      }
      if (bestDelay) {
        delayText = bestDelay.extra === Infinity
          ? `${foeLabel(bestDelay.foe, player)} sealed out behind it 3 turns`
          : `${foeLabel(bestDelay.foe, player)} detours +${bestDelay.extra} around it`;
      }
    }
    const selfDetour = (() => {
      if (!ctx.region || !ctx.region.exit) return 0;
      const open = findPath(ctx.region, player.x, player.y, ctx.region.exit.x, ctx.region.exit.y);
      if (!open) return 0;
      const sealed = { ...ctx.region, tiles: ctx.region.tiles.map((row) => row.slice()) };
      for (const t of splash) sealed.tiles[t.y][t.x] = "#";
      const detour = findPath(sealed, player.x, player.y, ctx.region.exit.x, ctx.region.exit.y);
      return detour ? detour.length - open.length : Infinity;
    })();
    const selfText = selfDetour === Infinity
      ? "your only road out sealed 3 turns too"
      : selfDetour >= 2
        ? `your road on detours +${selfDetour} for 3 turns`
        : "the wall seals that ground for you too";
    burn = {
      id: "burn",
      label: "THROW OIL + TORCH — T aims, F throws",
      lines: [
        occupant
          ? `spend 1 of ${ctx.oilLeft} oil${scarce ? " (none left in region)" : ""}: ${splash.length}-tile fire wall on ${foeLabel(occupant, player)}, 6/turn`
          : `spend 1 of ${ctx.oilLeft} oil${scarce ? " (none left in region)" : ""}: ${splash.length}-tile fire wall seals that approach 3 turns`,
        `${delayText}; ${hitsText(sim, "nothing hits you")}; ${selfText}`,
      ],
    };
  }

  // One line accounting for EVERY actor in the frame, so no threat is
  // silently missing from the choice: who shoots, who closes, who fled.
  const threatParts = threats.slice(0, 4).map((t) => {
    if (t.state === "fled") return `${t.label} fled (${t.foe.hp} HP)`;
    if (t.state === "fleeing") return `${t.label} about to flee`;
    if (t.state === "shooting") return `${t.label} shoots ${t.dmg} ${t.hitIn === 1 ? "next" : `in ${t.hitIn}`}`;
    if (t.state === "adjacent") return `${t.label} hits ${t.dmg} next`;
    if (t.state === "closing") return `${t.label} hits ${t.dmg} in ${t.hitIn}`;
    if (t.state === "leashed") return `${t.label} ${t.dist} out, not closing`;
    return `${t.label} holds its ground`;
  });
  const threatLine = threatParts.length ? `⚠ ${threatParts.join(" · ")}` : "⚠ no foe within 9 tiles";
  const urgent = threats.filter((t) => t.hitIn <= 2);
  const threatShort = urgent.length
    ? `⚠ ${urgent.map((t) => `${t.label.toUpperCase()} ${t.state === "shooting" ? `SHOOTS ${t.dmg}` : `HITS ${t.dmg} IN ${t.hitIn}`}`).join(" · ")}`
    : threats.length && threats[0].hitIn !== Infinity
      ? `⚠ ${threats[0].label.toUpperCase()} HITS ${threats[0].dmg} IN ${threats[0].hitIn}`
      : "No foe closing in.";
  return { options: [hold, guard, fallBack, burn], turnsToClose, closest, markers, threats, threatLine, threatShort };
}

// The rope crossing, priced from the engine: turns and stamina to the
// far bank, what waits there, what closing in behind you does to the
// "safe" wait, and where the quest chain stands. Used by the return
// frame (and any live crossing) so the decision shows its real
// opportunity cost instead of a gear check. ctx: { region, player,
// foes, hasGear, quest, questDone }.
export function crossingInfo(ctx) {
  const { region, player, foes, quest } = ctx;
  if (!region || !region.bridge) return null;
  const b = region.bridge;
  const south = { x: b.x, y: b.y1 + 1 };
  // Chasm tiles in the bridge column between the climber and the far bank.
  let chasm = 0;
  for (let y = Math.min(player.y, south.y); y <= Math.max(player.y, south.y); y++) {
    if (tileAt(region, b.x, y) === "≈") chasm++;
  }
  const crossTurns = Math.abs(south.y - player.y);
  const crossStamina = chasm * 2 + (crossTurns - chasm); // 2/rope tile, 1/step
  const rope = ctx.hasGear("rope");
  const southFoe = foes.filter((f) => f.alive && f.y > b.y1)
    .sort((a, c) => (Math.abs(a.x - south.x) + Math.abs(a.y - south.y)) - (Math.abs(c.x - south.x) + Math.abs(c.y - south.y)))[0] || null;
  const southDist = southFoe ? Math.abs(southFoe.x - south.x) + Math.abs(southFoe.y - south.y) : null;
  const northThreat = foes.filter((f) => f.alive && f.y <= player.y)
    .map((f) => threatOf(f, player)).sort((a, c) => a.hitIn - c.hitIn)[0] || null;
  const questItem = region.items.find((i) => !i.taken && quest && i.id === quest.gear) || null;
  const itemPath = questItem ? findPath(region, south.x, south.y, questItem.x, questItem.y) : null;
  const eatStamina = Math.min(player.maxStamina, player.stamina + 10);
  const landNow = player.stamina - crossStamina;
  const landEat = eatStamina - crossStamina;
  // Downstream of landing: the objective is itemPath steps on, so a
  // landing with less stamina than that forces waits/eats on the south
  // bank — inside the south foe's reach. Its first hit on a climber
  // who waits at the landing is southDist steps of closing + 1.
  // Simulated, not static: the south foe closes during the crossing
  // itself once the climber is inside its leash, so the first hit on
  // a climber who waits at the landing comes sooner than the landing
  // distance suggests. simulateExposure walks the crossing, then waits.
  let waitHitIn = null;
  if (southFoe) {
    const path = [];
    for (let y = player.y + 1; y <= south.y; y++) path.push({ x: b.x, y });
    const sim = simulateExposure(
      { region, player, foes, hasGear: ctx.hasGear },
      { path, turns: crossTurns + 8, stance: player.stance });
    const hit = sim.hits.find((h) => h.label === foeLabel(southFoe, player) && h.turn > crossTurns);
    waitHitIn = hit ? hit.turn - crossTurns : null;
  }
  const shortNow = itemPath ? Math.max(0, itemPath.length - landNow) : 0;
  const shortEat = itemPath ? Math.max(0, itemPath.length - landEat) : 0;
  // The alternative route: the fallen-pine log. Longer, past the north
  // threat, landing far from the south foe — what it buys is a safe
  // bank to recover on; what it costs is steps, stamina and distance
  // to the objective. Priced from real paths, like everything else.
  let detour = null;
  if (region.logCrossing) {
    const log = region.logCrossing;
    const northPath = findPath(region, player.x, player.y, log.x, log.y0 - 1);
    const logLanding = { x: log.x, y: log.y1 + 1 };
    const logItemPath = questItem ? findPath(region, logLanding.x, logLanding.y, questItem.x, questItem.y) : null;
    if (northPath) {
      const steps = northPath.length + (log.y1 + 1 - (log.y0 - 1));
      detour = {
        x: log.x,
        dir: log.x < b.x ? "←" : "→",
        steps,
        stamina: steps, // log tiles cost a plain step, no rope work
        landing: logLanding,
        foeDist: southFoe ? Math.abs(southFoe.x - logLanding.x) + Math.abs(southFoe.y - logLanding.y) : null,
        itemSteps: logItemPath ? logItemPath.length : null,
        northPath,
      };
    }
  }
  // Quest chain with honest status verbs: what is done, what this
  // crossing is for, what remains after it — in one glance.
  const gearHeld = quest && ctx.hasGear(quest.gear);
  const questVerb = { curse: `break the curse at R${quest.region}`, relic: `take the relic at R${quest.region}`, beast: `drive out the Beast at R${quest.region}` }[quest.id] || quest.goal;
  const questLine = ctx.questDone
    ? `✓ ${quest.name} DONE — now reach the Summit (R9)`
    : gearHeld
      ? `${quest.gearName} in pack ✓ · ${questVerb} · then Summit R9`
      : questItem
        ? `${ctx.clueFound ? "clue found ✓" : "no clue yet"} · ${quest.gearName} south bank — fetch it · ${questVerb} · Summit R9`
        : `QUEST ▸ ${quest.goal}`;
  const shortGear = quest.gearName.split(" ").pop().toLowerCase();
  const detourLine = detour
    ? `LOG ${detour.dir} DETOUR: ${detour.steps} steps past ${northThreat && northThreat.hitIn !== Infinity ? northThreat.label : "the north road"}, stamina ${detour.stamina}${detour.stamina > player.stamina ? " (eat first)" : ""} · land ${detour.foeDist} from ${southFoe ? foeLabel(southFoe, player).split(" ").pop() : "trouble"}, recover safe${detour.itemSteps ? ` · ${shortGear} ${detour.itemSteps} on` : ""}`
    : null;
  const lines = rope
    ? [
      `ROPE ↓ NOW: ${crossTurns} turns, stamina ${player.stamina}→${landNow} · ${southFoe ? `${foeLabel(southFoe, player)} ${southDist} from landing` : "south bank clear"}${itemPath ? ` · ${shortGear} ${itemPath.length} steps on${shortNow ? `, ${shortNow} short — waiting there = hit ${southFoe ? FOES[southFoe.kind].dmg : ""} in ${waitHitIn}` : ""}` : ""}`,
      player.rations > 0
        ? `EAT (R) THEN CROSS: last ration → land ${landEat}${northThreat && northThreat.hitIn !== Infinity ? ` · ${northThreat.label} closes to ${Math.max(1, northThreat.dist - 1)}` : ""}${shortEat ? ` · still ${shortEat} short, ${southFoe ? foeLabel(southFoe, player) : "it"} shadows you` : ` · enough to reach the ${shortGear}`}`
        : `WAIT (.) THEN CROSS: +5 stamina a turn${northThreat && northThreat.hitIn !== Infinity ? ` · ${northThreat.label} hits ${northThreat.dmg} in ${northThreat.hitIn} if you linger` : ""}`,
      ...(detourLine ? [detourLine] : []),
      northThreat && northThreat.hitIn !== Infinity
        ? `TURN BACK: ${northThreat.label} blocks the road (hits ${northThreat.dmg} in ${northThreat.hitIn}) · ${shortGear} stays south`
        : `TURN BACK: north road to <, down a region · quest gear stays south`,
    ]
    : [
      `NO ROPE: the chasm at the posts is death. Do not step in.`,
      ...(detourLine ? [detourLine] : [`TURN BACK: north road to <, down a region, find a rope (Pinewood, R2).`]),
    ];
  const shortLines = rope
    ? [
      `ROPE ↓: ${crossTurns} turns, stamina ${player.stamina}→${landNow}.`,
      southFoe ? `${foeLabel(southFoe, player)} ${southDist} from landing${shortNow ? `; wait = hit in ${waitHitIn}` : ""}.` : "South bank clear.",
      player.rations > 0
        ? `EAT (R) first: land ${landEat}, ration gone${shortEat ? `, ${shortEat} short` : ""}.`
        : `WAIT (.) first: +5 stamina a turn.`,
      detour
        ? `LOG ${detour.dir}: ${detour.steps} steps, land ${detour.foeDist} away — recover safe.`
        : (northThreat && northThreat.hitIn !== Infinity
          ? `${northThreat.label} hits ${northThreat.dmg} in ${northThreat.hitIn} if you linger.`
          : "Nothing closes in behind you."),
      itemPath ? `${quest.gearName}: ${itemPath.length} steps from landing.` : "South bank: the road on.",
    ]
    : lines;
  return { questLine, lines, shortLines, crossTurns, crossStamina, chasm, south, southFoe, southDist, northThreat, detour, landNow, landEat, shortNow, shortEat, waitHitIn, itemSteps: itemPath ? itemPath.length : null };
}

// Expected value of each option over the next few turns, from the live
// numbers only (no hidden bonuses). Used by the tests to prove no option
// is globally dominant: the winner must change with the situation.
// Values are in rough "HP-equivalent" units: damage dealt is +, damage
// taken is -, scarce resources cost more, a blocked road costs the most.
export function optionValues(ctx) {
  const { player, foes } = ctx;
  const near = foes.filter((f) => f.alive && Math.abs(f.x - player.x) + Math.abs(f.y - player.y) <= 9);
  const atk = playerAttack({ ...ctx, playerTile: ctx.playerTile, foeTile: ".", foeBurning: false });
  const closestFoe = near.length
    ? near.reduce((a, b) => (Math.abs(a.x - player.x) + Math.abs(a.y - player.y)) <= (Math.abs(b.x - player.x) + Math.abs(b.y - player.y)) ? a : b)
    : null;
  const closest = closestFoe ? Math.abs(closestFoe.x - player.x) + Math.abs(closestFoe.y - player.y) : 99;
  const foeDmg = closestFoe ? FOES[closestFoe.kind].dmg : 0;
  // A foe closes 1 tile a turn and hits only when it STARTS its turn
  // adjacent: a foe 2 tiles out steps to 1 and does not hit. (Speed-2
  // foes move twice but still only hit from adjacent.)
  const hitsNext = closest <= 1 ? foeDmg : 0;
  const takenNext = hitsNext ? damageTaken(hitsNext, player.stance, ctx.hasGear("shield")) : 0;
  const inReach = near.some((f) => Math.abs(f.x - player.x) + Math.abs(f.y - player.y) <= atk.reach);

  // HOLD: strike now if anything is in reach, take the hit that lands.
  // (Keeping the oil is a benefit HOLD shares with FALL BACK, so it is
  // stated in the text, not counted here — only the throw spends it.)
  const hold = (inReach ? atk.damage : 0) - takenNext;

  // FALL BACK: one step away (1 stamina), then strike from high ground
  // if a ^ tile is adjacent; the step puts a tile between you and the
  // foe, so nothing lands next turn unless it was already adjacent.
  const highNear = ctx.region && [[1, 0], [-1, 0], [0, 1], [0, -1]]
    .some(([dx, dy]) => tileAt(ctx.region, player.x + dx, player.y + dy) === "^");
  const fallback = (atk.damage + (highNear ? 2 : 0)) - 1 - (highNear ? 0 : 2);

  // BURN: only the foe standing ON the landing tile burns (6/turn, up
  // to ~12 before it dies or flees); foes behind it are delayed by the
  // detour, not set alight. The oil is gone (worth more when it is the
  // last in the region), and a fire on your only road out is a trap of
  // your own making.
  let burn;
  if (ctx.oilLeft <= 0 || !ctx.hasGear("torch") || player.torchFuel <= 0) {
    burn = -999; // unavailable: no oil, no torch, or no fuel
  } else {
    const target = burnTarget(player);
    const splash = burnSplash(player, ctx.region);
    const inSplash = near.filter((f) => splash.some((t) => t.x === f.x && t.y === f.y));
    const delayed = near.filter((f) => !inSplash.includes(f) &&
      Math.abs(f.x - target.x) + Math.abs(f.y - target.y) <= 2);
    const burnDmg = inSplash.reduce((sum, f) => sum + Math.min(12, f.hp), 0) + delayed.length * 3;
    const oilCost = oilLeftInRegion(ctx) ? 3 : 6;
    burn = burnDmg - oilCost - selfBlockCost(ctx);
  }
  return { hold, fallback, burn };
}

// Score for a finished run.
export function scoreRun(stats) {
  return stats.kills * 10 + stats.regionsVisited * 25 + (stats.questDone ? 500 : 0) + (stats.won ? 250 : 0) - Math.floor(stats.turns / 10);
}
