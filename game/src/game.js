// game.js — the run itself: state, turns, movement, and the pass.
// One job: own the rules of a run. Rendering lives in render.js, input
// in input.js, generation in world.js. Everything here is deterministic:
// the same seed and the same keys always play the same run.
import { makeRng, fnvHash, hashSeed } from "./rng.js";
import { generateRegion, applyReturnChanges, tileAt, isWalkableTile, findPath, MAP_W, MAP_H, regionDef } from "./world.js";
import { questForSeed, trueClue, clueShort, decoyRumors, isTrueClue } from "./quest.js";
import { GEAR_BY_ID } from "./gear.js";
import { FOES, FOE_COUNT, makeFoe, foeStep, threatTurns, foeDirLabel } from "./foes.js";
import { STANCES, playerAttack, damageTaken, tacticalOptions, scoreRun, burnSplash } from "./combat.js";
import { autopilotStep, autopilotTurn } from "./autopilot.js";

export { autopilotStep, autopilotTurn };

export { FOE_COUNT };

const DIRS = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };

export function createGame(seed = 7) {
  const rng = makeRng(`run-${seed}`);
  const quest = questForSeed(seed);
  const game = {
    seed,
    rng,
    quest,
    clue: trueClue(quest),
    clueShort: clueShort(quest),
    rumors: decoyRumors(quest, rng),
    clueFound: false,
    mode: "title", // title | play | dead | win | questmap
    turn: 0,
    kills: 0,
    regionsVisited: new Set([1]),
    visitedOrder: [1],
    regions: new Map(),
    regionN: 1,
    player: {
      x: 0, y: 0, hp: 30, maxHp: 30, stamina: 26, maxStamina: 26,
      torchFuel: 100, stance: "HOLD", facing: [1, 0],
      gear: new Set(["torch"]),
      oil: 0, rations: 2, herbs: 1,
    },
    foes: [],
    fires: new Map(), // "x,y" -> turns left
    log: [],
    banner: "",
    bannerUntil: 0,
    deathCause: "",
    questDone: false,
    won: false,
    fov: new Set(),
    explored: new Set(),
    showChoice: false,
    stats: { moves: 0, attacks: 0, itemsTaken: 0 },
    endStats: null,
  };
  loadRegion(game, 1);
  game.player.x = game.region.entry.x;
  game.player.y = game.region.entry.y;
  // loadRegion ran computeFov once with the player still at the (0,0)
  // default, which leaked a few corner tiles into explored. The climber
  // has only ever seen the entry — start the memory clean.
  game.explored = new Set();
  game.log.push(`Seed ${seed} — ${quest.name}. ${quest.goal}`);
  game.log.push("The mountain calls. Press ENTER to climb. Arrows / HJKL to move.");
  computeFov(game);
  return game;
}

export function regionOf(game) {
  return game.regions.get(game.regionN);
}

export function loadRegion(game, n, opts = {}) {
  let region = game.regions.get(n);
  const revisiting = !!region;
  if (!region) {
    region = generateRegion(game.seed, n, game.quest.id);
    game.regions.set(n, region);
  }
  game.region = region;
  game.regionN = n;
  // Spawn foes fresh for this region (from the region's deterministic spawns).
  // Never stack two foes on one tile: relocate to a free neighbour.
  game.foes = [];
  const taken = new Set();
  let id = 0;
  for (const s of region.foeSpawns) {
    let spot = nearestWalkable(region, s.x, s.y);
    if (spot && taken.has(`${spot.x},${spot.y}`)) {
      spot = null;
      for (let r = 1; r <= 4 && !spot; r++) {
        for (let dy = -r; dy <= r && !spot; dy++) {
          for (let dx = -r; dx <= r && !spot; dx++) {
            const nx = s.x + dx;
            const ny = s.y + dy;
            if (nx < 0 || ny < 0 || nx >= MAP_W || ny >= MAP_H) continue;
            const ch = tileAt(region, nx, ny);
            if ((isWalkableTile(ch) || ch === "=" || ch === "~" || ch === "," || ch === "T") && !taken.has(`${nx},${ny}`)) {
              spot = { x: nx, y: ny };
            }
          }
        }
      }
    }
    if (spot) {
      taken.add(`${spot.x},${spot.y}`);
      game.foes.push(makeFoe(s.kind, spot.x, spot.y, `f${n}-${id++}`));
    }
  }
  if (revisiting) {
    const notes = applyReturnChanges(region, game.rng);
    game.banner = "THE PASS HAS CHANGED";
    game.bannerUntil = game.turn + 4;
    for (const note of notes) game.log.push(note);
    if (n === 6) {
      // New foes moved into the Shrine while you were away.
      for (const [dx, dy] of [[2, 0], [-2, 1]]) {
        const spot = nearestWalkable(region, region.exit.x + dx, region.exit.y + dy);
        if (spot) game.foes.push(makeFoe("brigand", spot.x, spot.y, `f${n}-new-${dx}`));
      }
    }
  }
  // Items already taken stay taken (region.items[].taken persists).
  game.fires = new Map();
  computeFov(game);
}

function nearestWalkable(region, x, y) {
  for (let r = 0; r <= 4; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= MAP_W || ny >= MAP_H) continue;
        const ch = tileAt(region, nx, ny);
        if (isWalkableTile(ch) || ch === "=" || ch === "~" || ch === "," || ch === "T") return { x: nx, y: ny };
      }
    }
  }
  return null;
}

export function hasGear(game, id) {
  return game.player.gear.has(id);
}

export function tileUnder(game) {
  return tileAt(game.region, game.player.x, game.player.y);
}

// --- line of sight (Bresenham) -------------------------------------------
export function canSee(game, x0, y0, x1, y1) {
  let dx = Math.abs(x1 - x0);
  let dy = Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let err = dx - dy;
  let x = x0;
  let y = y0;
  for (let i = 0; i < 100; i++) {
    if (x === x1 && y === y1) return true;
    const ch = tileAt(game.region, x, y);
    if (!(x === x0 && y === y0) && (ch === "#" || ch === "T")) return false;
    const e2 = 2 * err;
    if (e2 > -dy) { err -= dy; x += sx; }
    if (e2 < dx) { err += dx; y += sy; }
  }
  return true;
}

export function fovRadius(game) {
  const dark = game.region.dark;
  const lit = hasGear(game, "torch") && game.player.torchFuel > 0;
  if (dark && !lit) return 3;
  return 9;
}

export function computeFov(game) {
  const r = fovRadius(game);
  const { x: px, y: py } = game.player;
  game.fov = new Set();
  for (let y = py - r; y <= py + r; y++) {
    for (let x = px - r; x <= px + r; x++) {
      if (x < 0 || y < 0 || x >= MAP_W || y >= MAP_H) continue;
      if (Math.abs(x - px) + Math.abs(y - py) > r + 2) continue;
      if (canSee(game, px, py, x, y)) {
        game.fov.add(`${x},${y}`);
        game.explored.add(`${game.regionN}:${x},${y}`);
      }
    }
  }
}

// Shot staging only: mark the whole current region as explored, as if the
// climber had already scouted it on the way through. Real play never calls
// this — a live run only ever explores what its FOV has actually seen.
export function exploreRegion(game) {
  for (let y = 0; y < MAP_H; y++) {
    for (let x = 0; x < MAP_W; x++) {
      game.explored.add(`${game.regionN}:${x},${y}`);
    }
  }
}

// --- turns -----------------------------------------------------------------
function log(game, text) {
  game.log.push(text);
  if (game.log.length > 40) game.log.shift();
}

export function startRun(game) {
  if (game.mode === "title") {
    game.mode = "play";
    log(game, "You step onto the pass. Watch the ground under your feet.");
  }
}

function endTurn(game) {
  game.turn++;
  const p = game.player;
  // The torch only burns where it is needed: in the dark. In lit regions
  // it stays banked, so its fuel lasts the whole climb to the Hollow.
  if (game.region.dark && hasGear(game, "torch") && p.torchFuel > 0) p.torchFuel--;
  // Curse drain in the Hollow without the charm.
  if (game.regionN === 7 && !hasGear(game, "charm") && game.turn % 5 === 0) {
    p.hp -= 1;
    log(game, "The Hollow's curse drinks 1 HP. (A Warding Charm would stop it.)");
  }
  // Fire ticks: foes standing in fire catch light.
  for (const [key, left] of [...game.fires.entries()]) {
    const [fx, fy] = key.split(",").map(Number);
    if (left <= 1) { game.fires.delete(key); continue; }
    game.fires.set(key, left - 1);
    for (const f of game.foes) {
      if (f.alive && f.x === fx && f.y === fy) f.burning = 3;
    }
    if (p.x === fx && p.y === fy) {
      p.hp -= 4;
      log(game, "You stand in fire — 4 damage.");
    }
  }
  // Foes act.
  const ctx = {
    player: p,
    foes: game.foes,
    rng: game.rng,
    canSee: (x0, y0, x1, y1) => canSee(game, x0, y0, x1, y1),
    tryMoveFoe: (foe, nx, ny) => tryMoveFoe(game, foe, nx, ny),
    onPlayerDamage: (dmg, src) => damagePlayer(game, dmg, src),
    // Real detour around fire: pathfind with every burning tile sealed.
    // Fire buys the detour's length — in the open a few steps, in a
    // sealed corridor the whole 3 turns it burns.
    detourStep: (foe) => {
      if (!game.fires.size) return null;
      const sealed = { ...game.region, tiles: game.region.tiles.map((row) => row.slice()) };
      for (const key of game.fires.keys()) {
        const [fx, fy] = key.split(",").map(Number);
        sealed.tiles[fy][fx] = "#";
      }
      const path = findPath(sealed, foe.x, foe.y, p.x, p.y);
      return path && path.length ? path[0] : null;
    },
  };
  for (const foe of game.foes) {
    if (!foe.alive) continue;
    const note = foeStep(foe, ctx);
    if (note) log(game, note);
    if (!foe.alive) {
      // Died on its own turn — burning. That is still the climber's
      // kill (and still drives out the Beast, if the Beast burns).
      game.kills++;
      if (game.quest.id === "beast" && foe.kind === "beast" && !game.questDone) {
        game.questDone = true;
        log(game, "QUEST COMPLETE: the Mountain Beast is driven out. Now reach the Summit.");
      }
    }
    if (game.mode !== "play") return; // died during a foe's turn
  }
  computeFov(game);
  if (p.hp <= 0 && game.mode === "play") die(game, game.deathCause || "Slain on the pass");
}

export function tryMoveFoe(game, foe, nx, ny) {
  if (nx < 0 || ny < 0 || nx >= MAP_W || ny >= MAP_H) return false;
  if (nx === game.player.x && ny === game.player.y) return false;
  const ch = tileAt(game.region, nx, ny);
  if (ch === "#" || ch === "≈" || ch === "%") return false;
  if (game.fires.has(`${nx},${ny}`)) return false; // foes will not cross fire
  if (game.foes.some((f) => f.alive && f !== foe && f.x === nx && f.y === ny)) return false;
  foe.x = nx;
  foe.y = ny;
  return true;
}

function damagePlayer(game, raw, src) {
  const p = game.player;
  const taken = damageTaken(raw, p.stance, hasGear(game, "shield"));
  p.hp -= taken;
  game.deathCause = `Slain by ${src}`;
  if (p.hp <= 0) {
    p.hp = 0;
    die(game, game.deathCause);
  }
  return taken;
}

function die(game, cause) {
  if (game.mode !== "play") return;
  game.mode = "dead";
  game.deathCause = cause;
  game.endStats = finishStats(game, false);
  log(game, `You died. ${cause}.`);
}

function finishStats(game, won) {
  return {
    won,
    cause: won ? "Reached the Summit — the mountain lets you go." : game.deathCause,
    turns: game.turn,
    regions: game.regionsVisited.size,
    kills: game.kills,
    questDone: game.questDone,
    score: scoreRun({ kills: game.kills, regionsVisited: game.regionsVisited.size, questDone: game.questDone, won, turns: game.turn }),
  };
}

// --- player actions --------------------------------------------------------
export function movePlayer(game, dx, dy) {
  if (game.mode !== "play") return false;
  const p = game.player;
  p.facing = [dx, dy];
  const nx = p.x + dx;
  const ny = p.y + dy;
  const foe = game.foes.find((f) => f.alive && f.x === nx && f.y === ny);
  if (foe) return attackFoe(game, foe);
  // Spear reach: a foe two tiles away in the facing direction.
  if (hasGear(game, "spear")) {
    const far = game.foes.find((f) => f.alive && f.x === nx + dx && f.y === ny + dy);
    if (far) return attackFoe(game, far, true);
  }
  const ch = tileAt(game.region, nx, ny);
  if (ch === "#") { log(game, "Stone. No way through."); return false; }
  // Fire blocks the climber too: a burning tile is no road for anyone
  // while it lasts (3 turns). Burning the bridge behind you can trap
  // you on the wrong bank — that is the real cost of the torch.
  if (game.fires.has(`${nx},${ny}`)) { log(game, "The ground burns — you cannot step into fire."); return false; }
  if (ch === "≈") {
    if (!hasGear(game, "rope")) {
      log(game, "Chasm. Without a rope, that step is death.");
      return false;
    }
    // A rope needs an anchor: the bridge posts. Away from the bridge
    // column there is nothing to tie to — the chasm is crossed at the
    // posts, over a fallen log, or not at all. (Without this, stepping
    // one tile sideways made every crossing cheaper than the bridge.)
    if (!game.region.bridge || nx !== game.region.bridge.x) {
      log(game, "No anchor here — rope only holds at the bridge posts.");
      return false;
    }
    if (p.stamina < 2) { log(game, "Too tired to rope across (needs 2 stamina per chasm tile) — wait (.) or eat rations (R)."); return false; }
    // Total cost is 2 stamina per chasm tile: 1 for the rope work here
    // plus the 1 stepOnto charges for the step itself. (Charging 2 here
    // made the real price 3/tile while every panel said 2.)
    p.stamina -= 1;
    log(game, "You rope across the chasm. (2 stamina)");
    return stepOnto(game, nx, ny, true);
  }
  if (ch === "%") {
    if (!hasGear(game, "pick")) { log(game, "Rubble blocks the way. A pick would clear it."); return false; }
    game.region.tiles[ny][nx] = ".";
    log(game, "You clear the rubble with your pick.");
    return stepOnto(game, nx, ny, true);
  }
  if (ch === "~" && !hasGear(game, "crampons")) {
    // Slide: keep going the same way until solid ground.
    const res = stepOnto(game, nx, ny, true);
    let sx = nx;
    let sy = ny;
    while (tileAt(game.region, sx + dx, sy + dy) === "~") {
      sx += dx; sy += dy;
      p.x = sx; p.y = sy;
      if (tileAt(game.region, sx + dx, sy + dy) === "≈" && !hasGear(game, "rope")) {
        p.x = sx + dx; p.y = sy + dy;
        die(game, "Slid off the ice into the chasm");
        return true;
      }
    }
    return res;
  }
  if (ch === "," && !hasGear(game, "boots") && game.rng.chance(0.3)) {
    log(game, "You slip on the scree and lose the turn.");
    endTurn(game);
    return true;
  }
  return stepOnto(game, nx, ny, false);
}

// Pick up whatever gear lies under the player's feet (stepping on it,
// or spawning on it after a region change).
export function collectHere(game) {
  const p = game.player;
  const item = game.region.items.find((i) => !i.taken && i.x === p.x && i.y === p.y);
  if (!item) return false;
  item.taken = true;
  game.stats.itemsTaken++;
  if (item.id === "oil") { p.oil += 3; log(game, `Picked up Oil Flask (+3 throws).`); }
  else if (item.id === "rations") { p.rations += 3; log(game, `Picked up Rations (+3).`); }
  else if (item.id === "herbs") { p.herbs += 3; log(game, `Picked up Herbs (+3).`); }
  else { p.gear.add(item.id); log(game, `Picked up ${GEAR_BY_ID[item.id].name} — ${GEAR_BY_ID[item.id].gates}`); }
  return true;
}

function stepOnto(game, nx, ny, costed) {
  const p = game.player;
  if (p.stamina < 1) { log(game, "Exhausted — wait (.) or eat rations (R)."); return false; }
  p.stamina -= 1;
  p.x = nx;
  p.y = ny;
  game.stats.moves++;
  collectHere(game);
  const ch = tileAt(game.region, nx, ny);
  if (ch === "◆" && !game.clueFound) {
    game.clueFound = true;
    log(game, game.clue);
    log(game, "TRUE CLUE recorded. The rumors were wrong — trust the cairn.");
  }
  if (ch === "*") {
    if (game.quest.id === "beast") {
      log(game, "The den is empty — the Beast itself must be driven out.");
    } else {
      completeQuest(game);
    }
  }
  if (ch === "★") {
    if (game.questDone) return winRun(game);
    log(game, "The Summit stone. Finish your quest first — the mountain is watching.");
  }
  if (ch === ">") return changeRegion(game, game.regionN + 1, "entry");
  if (ch === "<") {
    if (game.regionN === 1) { log(game, "Behind you: the valley, and the life you left."); endTurn(game); return true; }
    return changeRegion(game, game.regionN - 1, "exit");
  }
  endTurn(game);
  return true;
}

function changeRegion(game, n, spawnAt) {
  if (n < 1 || n > 9) { endTurn(game); return true; }
  loadRegion(game, n);
  const spot = spawnAt === "entry" ? game.region.entry : game.region.exit;
  game.player.x = spot.x;
  game.player.y = spot.y;
  collectHere(game);
  if (!game.regionsVisited.has(n)) {
    game.regionsVisited.add(n);
    game.visitedOrder.push(n);
  }
  const def = regionDef(n);
  log(game, `REGION ${n}/9 — ${def.name}. ${def.theme}.`);
  endTurn(game);
  return true;
}

function completeQuest(game) {
  game.questDone = true;
  game.region.tiles[game.player.y][game.player.x] = ".";
  log(game, `QUEST COMPLETE: ${game.quest.name}. Now reach the Summit (region 9).`);
}

function winRun(game) {
  game.mode = "win";
  game.won = true;
  game.endStats = finishStats(game, true);
  log(game, "You stand on the Summit. The mountain lets you go.");
  return true;
}

export function attackFoe(game, foe, atReach = false) {
  const p = game.player;
  if (p.stamina < 2) { log(game, "Too tired to strike — wait (.) or eat rations (R)."); return false; }
  p.stamina -= 2;
  game.stats.attacks++;
  const atk = playerAttack({
    hasGear: (id) => hasGear(game, id),
    stance: p.stance, playerTile: tileUnder(game),
    foeTile: tileAt(game.region, foe.x, foe.y), foeBurning: foe.burning > 0,
  });
  foe.hp -= atk.damage;
  log(game, `You hit the ${foeDirLabel(foe, p)} for ${atk.damage} (${atk.weapon}${atReach ? ", reach 2" : ""}${atk.notes.length ? "; " + atk.notes.join("; ") : ""}).`);
  if (foe.hp <= 0) {
    foe.alive = false;
    game.kills++;
    log(game, `The ${foeDirLabel(foe, p)} falls. (${game.kills} kills)`);
    if (game.quest.id === "beast" && foe.kind === "beast") {
      game.questDone = true;
      log(game, "QUEST COMPLETE: the Mountain Beast is driven out. Now reach the Summit.");
    }
  }
  endTurn(game);
  return true;
}

export function waitTurn(game) {
  if (game.mode !== "play") return false;
  game.player.stamina = Math.min(game.player.maxStamina, game.player.stamina + 5);
  log(game, "You wait, catch your breath. (+5 stamina)");
  endTurn(game);
  return true;
}

export function cycleStance(game) {
  if (game.mode !== "play") return false;
  const p = game.player;
  const i = STANCES.indexOf(p.stance);
  p.stance = STANCES[(i + 1) % STANCES.length];
  log(game, `Stance: ${p.stance}.`);
  return true;
}

export function throwOil(game) {
  if (game.mode !== "play") return false;
  const p = game.player;
  if (p.oil <= 0) { log(game, "No oil left."); return false; }
  if (!hasGear(game, "torch") || p.torchFuel <= 0) { log(game, "No lit torch — you cannot light the oil."); return false; }
  const [dx, dy] = p.facing;
  const tx = p.x + dx * 2;
  const ty = p.y + dy * 2;
  const ch = tileAt(game.region, tx, ty);
  if (ch === "#" || ch === "≈") { log(game, "The oil splashes against stone / into the void. No fire."); return false; }
  p.oil--;
  // The oil splashes three tiles wide across the throw: not a point of
  // fire but a wall of it. A pack behind the splash is split from the
  // climber — it must detour around the ends or wait out 3 turns —
  // and the climber's own road through it is sealed just the same.
  const splash = burnSplash(p, game.region);
  for (const t of splash) game.fires.set(`${t.x},${t.y}`, 3);
  log(game, `Oil + torch: fire splashes ${splash.length} tiles wide and burns for 3 turns. Foes will not cross it.`);
  endTurn(game);
  return true;
}

export function ringBell(game) {
  if (game.mode !== "play") return false;
  if (!hasGear(game, "bell")) { log(game, "You have no bell."); return false; }
  let lured = 0;
  for (const f of game.foes) {
    if (!f.alive) continue;
    const d = Math.abs(f.x - game.player.x) + Math.abs(f.y - game.player.y);
    if (d <= 6 && d > 1) {
      const dx = Math.sign(game.player.x - f.x);
      const dy = Math.sign(game.player.y - f.y);
      if (tryMoveFoe(game, f, f.x + dx, f.y + dy)) lured++;
    }
  }
  log(game, lured ? `The bell rings. ${lured} foe${lured > 1 ? "s" : ""} turn toward you.` : "The bell rings. Nothing answers.");
  endTurn(game);
  return true;
}

export function eatRations(game) {
  if (game.mode !== "play") return false;
  const p = game.player;
  if (p.rations <= 0) { log(game, "No rations left."); return false; }
  p.rations--;
  p.stamina = Math.min(p.maxStamina, p.stamina + 10);
  p.hp = Math.min(p.maxHp, p.hp + 6);
  log(game, "You eat. (+10 stamina, +6 HP)");
  endTurn(game);
  return true;
}

export function useHerbs(game) {
  if (game.mode !== "play") return false;
  const p = game.player;
  if (p.herbs <= 0) { log(game, "No herbs left."); return false; }
  p.herbs--;
  p.hp = Math.min(p.maxHp, p.hp + 12);
  log(game, "You bind the wound with herbs. (+12 HP)");
  endTurn(game);
  return true;
}

export function moveDir(game, dir) {
  const d = DIRS[dir];
  if (!d) return false;
  return movePlayer(game, d[0], d[1]);
}

// Live tactical choice for the current encounter (render + tests).
export function currentOptions(game) {
  return tacticalOptions({
    player: game.player,
    foes: game.foes,
    hasGear: (id) => hasGear(game, id),
    stance: game.player.stance,
    oilLeft: game.player.oil,
    playerTile: tileUnder(game),
    region: game.region,
    fires: game.fires,
  });
}

export function threat(game) {
  return threatTurns(game.foes, game.player);
}

// Test / shot helpers: place the player and force an ending. Shots use
// these to build deterministic scenes; the game itself never calls them.
export function setPlayerPos(game, x, y) {
  game.player.x = x;
  game.player.y = y;
  computeFov(game);
}

export function debugEnd(game, cause) {
  game.mode = "dead";
  game.deathCause = cause;
  game.endStats = finishStats(game, false);
}

export function debugWin(game) {
  game.mode = "win";
  game.won = true;
  game.questDone = true;
  game.endStats = finishStats(game, true);
}

// Deterministic fingerprint of the whole generated mountain (tests).
export function mountainHash(seed) {
  const quest = questForSeed(seed);
  let s = "";
  for (let n = 1; n <= 9; n++) {
    const r = generateRegion(seed, n, quest.id);
    s += r.hash;
  }
  return fnvHash(s);
}

export function isTrueClueText(game, text) {
  return isTrueClue(game.quest, text);
}
