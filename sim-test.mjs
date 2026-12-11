// sim-test.mjs — Node logic tests for WHEN THE MOUNTAIN CALLS.
// Drives the real game rules in game/src/*.js. No browser, no deps.
// Run from the package dir:  node sim-test.mjs
import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";

import { mulberry32, hashSeed, makeRng, fnvHash } from "./game/src/rng.js";
import { generateRegion, findPath, applyReturnChanges, tileAt, regionDef, MAP_W, MAP_H } from "./game/src/world.js";
import { questForSeed, trueClue, decoyRumors, isTrueClue, QUESTS } from "./game/src/quest.js";
import { GEAR } from "./game/src/gear.js";
import { FOES, FOE_COUNT, threatTurns, makeFoe } from "./game/src/foes.js";
import { playerAttack, damageTaken, tacticalOptions, optionValues, scoreRun, crossingInfo } from "./game/src/combat.js";
import {
  createGame, startRun, movePlayer, moveDir, waitTurn, loadRegion, setPlayerPos,
  autopilotStep, autopilotTurn, mountainHash, hasGear, currentOptions, threat, debugEnd,
  debugWin, exploreRegion, throwOil, eatRations,
} from "./game/src/game.js";
import { applyShot } from "./game/src/shots.js";
import { render, MAP_VIEW, mapCamera } from "./game/src/render.js";
import { handleKey } from "./game/src/input.js";

const PKG = dirname(fileURLToPath(import.meta.url));
let pass = 0;
let fail = 0;
function ok(cond, name) {
  if (cond) { pass++; console.log(`  PASS ${name}`); }
  else { fail++; console.log(`  FAIL ${name}`); }
}
function eq(a, b, name) { ok(a === b, `${name} (got ${JSON.stringify(a)}, want ${JSON.stringify(b)})`); }

function adjacentOpen(game, tx, ty) {
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const nx = tx + dx;
    const ny = ty + dy;
    const ch = tileAt(game.region, nx, ny);
    if (ch === "." || ch === "=" || ch === "~" || ch === "," || ch === "<" || ch === ">") {
      if (!game.foes.some((f) => f.alive && f.x === nx && f.y === ny)) return { x: nx, y: ny, dx: -dx, dy: -dy };
    }
  }
  return null;
}

console.log("== 1. rng determinism ==");
{
  const a = mulberry32(7);
  const b = mulberry32(7);
  ok(a() === b() && a() === b(), "mulberry32: same seed, same stream");
  eq(hashSeed(7), hashSeed("7"), "hashSeed: number and string agree");
  ok(hashSeed(7) !== hashSeed(8), "hashSeed: different seeds differ");
  const r1 = makeRng("seed-1");
  const r2 = makeRng("seed-1");
  ok(r1.int(0, 100) === r2.int(0, 100) && r1.pick([1, 2, 3]) === r2.pick([1, 2, 3]), "makeRng: deterministic picks");
  eq(mountainHash(7), mountainHash(7), "mountainHash(7) stable");
  ok(mountainHash(7) !== mountainHash(8), "mountainHash differs across seeds");
}

console.log("== 2. world gen: 9 connected regions (10 seeds) ==");
for (const seed of [7, 42, 1234, 6, 8, 9, 11, 5, 13, 21]) {
  const quest = questForSeed(seed);
  let allConnected = true;
  let bridge5 = false;
  let cairn3 = false;
  let objectiveOk = false;
  for (let n = 1; n <= 9; n++) {
    const r = generateRegion(seed, n, quest.id);
    eq(r.n, n, `seed ${seed}: region ${n} number`);
    ok(findPath(r, r.entry.x, r.entry.y, r.exit.x, r.exit.y) !== null, `seed ${seed}: region ${n} entry reaches exit`);
    if (n === 5) bridge5 = r.tiles.flat().includes("=");
    if (n === 3) cairn3 = !!r.cairn && r.tiles[r.cairn.y][r.cairn.x] === "◆";
    if (n === quest.region) objectiveOk = !!r.objective && r.tiles[r.objective.y][r.objective.x] === "*";
  }
  ok(allConnected, `seed ${seed}: all 9 regions connected`);
  ok(bridge5, `seed ${seed}: region 5 has a bridge`);
  ok(cairn3, `seed ${seed}: region 3 holds the cairn`);
  ok(objectiveOk, `seed ${seed}: quest objective in region ${quest.region} (${quest.id})`);
}

console.log("== 3. quest + clue ==");
{
  for (const seed of [6, 7, 8]) {
    const q = questForSeed(seed);
    ok(["relic", "curse", "beast"].includes(q.id), `seed ${seed}: quest is one of three (${q.id})`);
    ok(isTrueClue(q, trueClue(q)), `seed ${seed}: true clue verifies`);
    const g = createGame(seed);
    for (const r of g.rumors) ok(!isTrueClue(q, r.text), `seed ${seed}: rumor is NOT a true clue — ${r.text.slice(0, 40)}`);
    eq(g.rumors.length, 2, `seed ${seed}: exactly 2 decoy rumors`);
  }
  eq(Object.keys(QUESTS).length, 3, "exactly 3 quests");
}

console.log("== 4. gear gating ==");
{
  eq(GEAR.length, 12, "exactly 12 gear items");
  ok(new Set(GEAR.map((g) => g.id)).size === 12, "gear ids unique");
  ok(GEAR.every((g) => g.danger && g.gates && g.effect), "every gear names a danger + gating + effect");
  const byId = Object.fromEntries(GEAR.map((g) => [g.id, g]));
  eq(byId.rope.danger, "Chasm", "rope gates the chasm");
  eq(byId.crampons.danger, "Ice", "crampons gate the ice");
  eq(byId.torch.danger, "Darkness", "torch gates the dark");
  eq(byId.spear.danger, "Reach", "spear gates reach");
  eq(byId.pick.danger, "Rubble", "pick gates rubble");
  eq(byId.bell.danger, "Ambush", "bell gates ambush");
}

console.log("== 5. foes ==");
{
  eq(FOE_COUNT, 14, "exactly 14 foes");
  ok(Object.values(FOES).every((f) => f.hp > 0 && f.dmg > 0 && f.glyph), "every foe has hp/dmg/glyph");
  ok(FOES.hound.dmg === 3 && !FOES.hound.ranged, "hound: melee 3 (region 4-5 spike tuned down)");
  ok(FOES.crow.ranged && FOES.crow.range === 3, "crow: ranged 3");
  ok(FOES.wraith.ranged && FOES.wraith.range === 4 && FOES.wraith.dmg === 2, "wraith: ranged 4, dmg 2");
  ok(FOES.leopard.hp === 10 && FOES.leopard.dmg === 3, "leopard: 10 hp, dmg 3");
  ok(FOES.beast.hp === 22, "beast is the toughest ordinary foe");
}

console.log("== 6. combat numbers ==");
{
  const fist = playerAttack({ hasGear: () => false, stance: "HOLD", playerTile: ".", foeTile: ".", foeBurning: false });
  eq(fist.damage, 6, "fists + HOLD = 6 dmg (5+1)");
  eq(fist.reach, 1, "fists reach 1");
  const spear = playerAttack({ hasGear: (id) => id === "spear", stance: "HOLD", playerTile: "^", foeTile: ".", foeBurning: false });
  eq(spear.damage, 10, "spear + HOLD + high ground = 10 dmg (7+1+2)");
  eq(spear.reach, 2, "spear reach 2");
  eq(damageTaken(4, "GUARD", true), 1, "guard + shield quarters 4 dmg to 1");
  eq(damageTaken(4, "GUARD", false), 2, "guard alone halves 4 dmg to 2");
  eq(damageTaken(4, "HOLD", true), 4, "hold + shield takes full 4");
  // GUARD's drawback is real: the braced spear strikes 2 weaker than
  // HOLD (6 vs 8) — often the point that would have made a foe flee.
  eq(playerAttack({ hasGear: (id) => id === "spear", stance: "GUARD", playerTile: ".", foeTile: ".", foeBurning: false }).damage, 6,
    "spear + GUARD = 6 dmg (7-1): guarding costs striking power");
  eq(playerAttack({ hasGear: (id) => id === "spear", stance: "HOLD", playerTile: ".", foeTile: ".", foeBurning: false }).damage, 8,
    "spear + HOLD = 8 dmg (7+1)");
  const g = createGame(7);
  startRun(g);
  const opts = currentOptions(g);
  eq(opts.options.length, 4, "tactical choice has 4 options (STRIKE/GUARD/FALL BACK/BURN)");
  eq(opts.options.map((o) => o.id).join(","), "hold,guard,fallback,burn", "GUARD is its own option, not buried inside STRIKE");
  ok(opts.options.every((o) => o.best === undefined), "no option is marked best — nothing is recommended");
  ok(opts.options.every((o) => o.lines.length === 2), "every option is two short concrete sentences");
  ok(opts.options.every((o) => !/COST:|BENEFIT:|RISK:/.test(o.lines.join(" "))),
    "no COST/BENEFIT/RISK scaffolding — stakes stated directly");
  ok(opts.options.every((o) => o.lines.every((l) => l.length <= 88)),
    "option lines stay short enough to read at a glance");
  ok(!JSON.stringify(opts.options).includes("★") && !JSON.stringify(opts.options).includes("BEST"),
    "no star, no BEST HERE, no recommendation anywhere in the choice");
  ok(scoreRun({ kills: 5, regionsVisited: 4, questDone: false, won: false, turns: 100 }) === 5 * 10 + 4 * 25 - 10, "score formula");
}

console.log("== 7. game flow ==");
{
  const g = createGame(7);
  eq(g.mode, "title", "starts on the title screen");
  eq(g.regionN, 1, "starts in region 1");
  eq(g.quest.id, "curse", "seed 7 quest is curse");
  ok(hasGear(g, "torch"), "starts with a torch");
  startRun(g);
  eq(g.mode, "play", "ENTER starts the run");
  const t0 = g.turn;
  ok(waitTurn(g), "wait takes a turn");
  eq(g.turn, t0 + 1, "turn counter advances");
  const px = g.player.x;
  const py = g.player.y;
  // Walk into a wall: find one adjacent and confirm no move, no turn.
  let wallDir = null;
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    if (tileAt(g.region, px + dx, py + dy) === "#") { wallDir = [dx, dy]; break; }
  }
  if (wallDir) {
    const t1 = g.turn;
    ok(!movePlayer(g, wallDir[0], wallDir[1]), "wall blocks movement");
    eq(g.turn, t1, "blocked move costs no turn");
    eq(g.player.x, px, "blocked move does not move");
  } else {
    console.log("  SKIP wall test (no adjacent wall at spawn)");
  }
  ok(g.fov.size > 0, "FOV computed");
  ok(threat(g) === Infinity || threat(g) >= 1, "threat countdown is a number or Infinity");
}

console.log("== 8. gear gating in motion: chasm ==");
{
  const g = createGame(7);
  startRun(g);
  loadRegion(g, 5);
  const b = g.region.bridge;
  // Stand next to the chasm river and try to step in without a rope.
  const chasmSpot = (() => {
    for (let y = 1; y < MAP_H - 1; y++) {
      for (let x = 1; x < MAP_W - 1; x++) {
        if (g.region.tiles[y][x] === "≈") return { x, y };
      }
    }
    return null;
  })();
  ok(!!chasmSpot, "region 5 has chasm tiles");
  const adj = adjacentOpen(g, chasmSpot.x, chasmSpot.y);
  ok(!!adj, "a walkable tile sits next to the chasm");
  if (adj) {
    setPlayerPos(g, adj.x, adj.y);
    const t0 = g.turn;
    ok(!movePlayer(g, adj.dx, adj.dy), "chasm refuses entry without rope");
    eq(g.turn, t0, "refused chasm step costs no turn");
    g.player.gear.add("rope");
    g.player.stamina = 20;
    // A rope needs an anchor: away from the bridge posts it refuses,
    // so stepping one tile sideways cannot undercut the bridge price.
    if (chasmSpot.x !== b.x) {
      ok(!movePlayer(g, adj.dx, adj.dy), "rope refuses a chasm with no anchor (not the bridge posts)");
      eq(g.turn, t0, "anchor refusal costs no turn");
    }
    loadRegion(g, 5); // bridge collapses; the posts remain as anchors
    setPlayerPos(g, b.x, b.y0 - 1);
    g.player.stamina = 20;
    ok(movePlayer(g, 0, 1), "rope at the bridge posts lets you cross the chasm");
    eq(g.player.stamina, 18, "chasm step costs 2 stamina total, as every panel says (3 tiles = 6)");
    eq(tileAt(g.region, g.player.x, g.player.y), "≈", "player stands on the chasm tile, roped");
    ok(g.region.logCrossing && g.region.tiles.flat().includes("≡"),
      "the fallen pine gives a log crossing on the return");
  }
}

console.log("== 9. changed pass ==");
{
  const g = createGame(7);
  startRun(g);
  loadRegion(g, 5);
  const before = g.region.tiles.flat().filter((t) => t === "=").length;
  ok(before > 0, "region 5 bridge stands on first entry");
  loadRegion(g, 5); // re-enter: the pass has changed
  const after = g.region.tiles.flat().filter((t) => t === "=").length;
  eq(after, 0, "bridge collapses on re-entry");
  ok(g.region.changeNotes.length > 0, "re-entry records change notes");
  ok(g.banner === "THE PASS HAS CHANGED", "re-entry raises the banner");
  const g3 = createGame(7);
  startRun(g3);
  loadRegion(g3, 3);
  loadRegion(g3, 3);
  ok(g3.region.tiles.flat().includes("%"), "region 3 avalanche leaves rubble");
}

console.log("== 10. quest completion + victory ==");
{
  const g = createGame(7); // curse quest, region 7
  startRun(g);
  loadRegion(g, 7);
  const obj = g.region.objective;
  ok(!!obj, "quest region has an objective tile");
  const adj = adjacentOpen(g, obj.x, obj.y);
  ok(!!adj, "objective has a walkable neighbour");
  if (adj) {
    setPlayerPos(g, adj.x, adj.y);
    movePlayer(g, adj.dx, adj.dy);
    ok(g.questDone, "stepping on the objective completes the quest");
  }
  // Summit: quest done + step on the star = victory.
  loadRegion(g, 9);
  const star = g.region.summit;
  const adj2 = adjacentOpen(g, star.x, star.y);
  ok(!!adj2, "summit stone has a walkable neighbour");
  if (adj2) {
    setPlayerPos(g, adj2.x, adj2.y);
    movePlayer(g, adj2.dx, adj2.dy);
    eq(g.mode, "win", "reaching the Summit with the quest done wins");
    ok(g.endStats && g.endStats.score > 0, "win carries a score");
  }
}

console.log("== 11. death ends the run ==");
{
  const g = createGame(7);
  startRun(g);
  debugEnd(g, "Slain by the Pass Hound on the Chasm Bridge");
  eq(g.mode, "dead", "death ends the run");
  ok(g.endStats && g.endStats.cause.includes("Pass Hound"), "death screen names the cause");
  ok(g.endStats.score !== undefined, "death screen carries a score");
  const t0 = g.turn;
  ok(!movePlayer(g, 1, 0), "no moves after death");
  eq(g.turn, t0, "death freezes the turn counter");
}

console.log("== 12. autopilot: full climb is deterministic ==");
{
  function climb(seed) {
    const g = createGame(seed);
    startRun(g);
    let steps = 0;
    while (g.mode === "play" && g.regionN < 9 && steps < 3000) {
      autopilotTurn(g);
      steps++;
    }
    return { region: g.regionN, mode: g.mode, turn: g.turn, kills: g.kills, steps };
  }
  const a = climb(7);
  const b = climb(7);
  console.log(`  climb seed 7: region ${a.region}, mode ${a.mode}, turn ${a.turn}, kills ${a.kills}, steps ${a.steps}`);
  eq(JSON.stringify(a), JSON.stringify(b), "same seed, same climb (deterministic)");
  ok(a.region === 9 || a.mode === "dead", "autopilot reaches region 9 or dies trying");
  const c = climb(42);
  console.log(`  climb seed 42: region ${c.region}, mode ${c.mode}, turn ${c.turn}, kills ${c.kills}`);
  ok(c.region === 9 || c.mode === "dead", "seed 42 climb also terminates");
}

console.log("== 13. shots ==");
{
  for (const shot of ["cover", "quest", "return", "end"]) {
    const g = createGame(7);
    ok(applyShot(g, shot, 7), `shot ${shot} applies`);
  }
  const cover = createGame(7);
  applyShot(cover, "cover", 7);
  eq(cover.mode, "play", "cover is a mid-run play frame");
  eq(cover.regionN, 4, "cover is region 4/9");
  ok(cover.bigChoice, "cover shows the big 4-way choice");
  ok(cover.foes.filter((f) => f.alive).length >= 3, "cover has 2+ foes in view");
  ok(cover.clueFound, "cover shows the true clue");
  ok(cover.player.y <= 13, "cover @ stands above the big choice panel (row <= 13)");
  ok(![[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => tileAt(cover.region, cover.player.x + dx, cover.player.y + dy) === "^"),
    "cover: no high ground adjacent — FALL BACK's +2 must be earned");
  ok(cover.foes.some((f) => f.alive && f.kind === "hound" && f.x === cover.player.x - 3 && f.y === cover.player.y && f.hp === 2 && f.fledTurns > 0),
    "cover: the WEST hound the climber just hit (8 dmg, 2 HP) fled west");
  ok(cover.foes.some((f) => f.alive && f.kind === "hound" && f.x === cover.player.x + 2 && f.y === cover.player.y && f.hp === 10),
    "cover: the EAST hound stands on the burn tile at full 10 HP");
  ok(cover.foes.some((f) => f.alive && f.kind === "leopard" && f.x === cover.player.x + 4 && f.hp === 10),
    "cover: a leopard closes behind the east hound (burn seals a pack, not a tile)");
  eq(cover.player.hp, 13, "cover: climber hurt at 13 HP — preserving oil is not free");
  ok(cover.log[cover.log.length - 2].includes("You hit the west hound for 8"),
    "cover log: second-last entry is the real spear hit, directionally named");
  eq(cover.log[cover.log.length - 1], "The west hound flees.",
    "cover log: last entry is its consequence, not opening narration");
  ok(!cover.log.some((l) => typeof l !== "string"),
    "cover log: every entry is narration text (no bare true from foe movement)");
  ok(cover.foes.filter((f) => f.alive && Math.abs(f.x - cover.player.x) + Math.abs(f.y - cover.player.y) <= 9).length >= 3,
    "cover: 3+ foes inside the bright FOV");
  cover.options = currentOptions(cover);
  ok(cover.options.options.every((o) => o.best === undefined), "cover choice marks no option best");
  const mk = cover.options.markers;
  ok(mk.threatened.some((t) => t.x === cover.player.x + 1 && t.y === cover.player.y),
    "cover markers: red threatened tile where the east hound steps next");
  ok(mk.threatened.length >= 2, "cover markers: crow/leopard threat tiles marked too");
  ok(mk.fallback && tileAt(cover.region, mk.fallback.x, mk.fallback.y) === "^" && mk.fallback.steps === 2,
    "cover markers: gold fallback marker sits on the real ^, 2 steps away");
  ok(mk.fallback.path.length === 2 && mk.fallback.path[0].x === cover.player.x - 1,
    "cover markers: fallback route dots the intermediate tile (exposure shown)");
  ok(mk.burn && mk.burn.x === cover.player.x + 2 && mk.burn.y === cover.player.y && mk.burn.occupant,
    "cover markers: orange burn tile is where F lands — with the east hound on it");
  eq(mk.burn.tiles.length, 3, "cover markers: the splash is a 3-tile wall, bracketed whole");
  ok(cover.options.options[3].label.includes("F throws"),
    "cover labels name the real key (F throws oil; 3 only sets stance)");
  const coverLines = cover.options.options.flatMap((o) => [o.label, ...o.lines]).join("\n");
  ok(coverLines.includes("8 dmg → east hound 2 HP, it flees"),
    "cover panel: strike outcome in one short sentence");
  ok(coverLines.includes("GUARD → east hound") && coverLines.includes("6 dmg → east hound 4 HP, it stays"),
    "cover panel: GUARD is a competing plan with its own label (weaker strike, hound stays)");
  ok(coverLines.includes("rallies — back hitting 3 in 7"),
    "cover panel: STRIKE downstream priced (fleeing hound rallies with the leopard)");
  ok(coverLines.includes("3-tile fire wall on east hound"),
    "cover panel: BURN is a wall that splits the pack, not a point");
  ok(coverLines.includes("spend 1 of 2 oil"),
    "cover panel: oil cost is a quantity, not a stock label");
  ok(cover.options.threatLine.includes("NE crow shoots 2 next") &&
     cover.options.threatLine.includes("east hound hits 3 in 2") &&
     cover.options.threatLine.includes("west hound fled (2 HP)"),
    "cover panel: threat line accounts for crow, both hounds, leopard");
  const quest = createGame(7);
  applyShot(quest, "quest", 7);
  eq(quest.mode, "questmap", "quest shot is the pass map");
  const ret = createGame(7);
  applyShot(ret, "return", 7);
  eq(ret.mode, "play", "return shot is a play frame");
  ok(ret.returnMode, "return shot shows the before/after panel");
  eq(ret.region.tiles.flat().filter((t) => t === "=").length, 0, "return shot bridge is gone");
  ok(ret.region.bridge && ret.region.changed, "return shot region records the collapsed bridge");
  ok([[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => tileAt(ret.region, ret.player.x + dx, ret.player.y + dy) === "≈"),
    "return: @ stands right beside the collapsed bridge (chasm 1 tile away)");
  ok(ret.foes.some((f) => f.kind === "hound" && f.y === ret.player.y && f.x === ret.player.x - 5),
    "return: hound closing on the north road (waiting is not safe)");
  ok(ret.foes.some((f) => f.kind === "brigand" && f.y === ret.region.bridge.y1 + 1 && f.x === ret.region.bridge.x + 5),
    "return: brigand holds the south bank east of the landing");
  eq(ret.player.stamina, 8, "return: tired at 8 stamina, one ration left");
  eq(ret.player.rations, 1, "return: exactly one ration — eating first spends the last");
  const end = createGame(7);
  applyShot(end, "end", 7);
  eq(end.mode, "dead", "end shot is the death screen");
  ok(end.endStats && end.endStats.score > 0, "end shot carries stats + score");
  ok(!applyShot(createGame(7), "nope", 7), "unknown shot returns false");
}

console.log("== 14. no-network refs ==");
{
  const srcFiles = [];
  (function walk(dir) {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name);
      if (statSync(p).isDirectory()) walk(p);
      else srcFiles.push(p);
    }
  })(join(PKG, "game"));
  let bad = [];
  for (const f of srcFiles) {
    const text = readFileSync(f, "utf8");
    if (/https?:\/\//.test(text) && !/127\.0\.0\.1|localhost/.test(text)) bad.push(`${f}: http(s) URL`);
    if (/\bfetch\s*\(/.test(text)) bad.push(`${f}: fetch(`);
    if (/XMLHttpRequest/.test(text)) bad.push(`${f}: XMLHttpRequest`);
    if (/from\s+["'][^./]/.test(text)) bad.push(`${f}: bare import specifier`);
    if (/import\s*\(\s*["']https?:/.test(text)) bad.push(`${f}: remote dynamic import`);
  }
  ok(bad.length === 0, bad.length ? `no-network violations: ${bad.join("; ")}` : "all game refs are local (no http, fetch, XHR, bare imports)");
  const html = readFileSync(join(PKG, "game/index.html"), "utf8");
  ok(!/src="https?:/.test(html) && !/href="https?:/.test(html), "index.html has no remote src/href");
}

console.log("== 15. dossier rebuild (only when screenshots exist) ==");
{
  const shots = existsSync(join(PKG, "screenshots")) ? readdirSync(join(PKG, "screenshots")).filter((n) => !n.startsWith(".")) : [];
  if (shots.length < 3) {
    console.log("  SKIP dossier rebuild (screenshots not captured yet)");
  } else {
    const out1 = "/tmp/mountain-out1";
    const out2 = "/tmp/mountain-out2";
    const env1 = { ...process.env, MAKEFUN_BOT_DIR: PKG, MAKEFUN_OUTPUT_DIR: out1 };
    const env2 = { ...process.env, MAKEFUN_BOT_DIR: PKG, MAKEFUN_OUTPUT_DIR: out2 };
    execFileSync("node", ["main.ts"], { cwd: PKG, env: env1, stdio: "pipe" });
    execFileSync("node", ["main.ts"], { cwd: PKG, env: env2, stdio: "pipe" });
    const d1 = readFileSync(join(out1, "dossier.json"));
    const d2 = readFileSync(join(out2, "dossier.json"));
    ok(d1.equals(d2), "two main.ts runs write byte-identical dossier.json");
    console.log(`  dossier.json: ${d1.length} bytes`);
  }
}

console.log("== 16. map memory (dim) + clean end screen ==");
{
  // Minimal canvas stand-in: records every fillText with the fillStyle in
  // effect, so the tests can see exactly what the player would see.
  function fakeCtx() {
    const calls = [];
    const ctx = {
      fillStyle: "", strokeStyle: "", font: "", textAlign: "", textBaseline: "",
      globalAlpha: 1, lineWidth: 1,
      fillRect() {}, strokeRect() {}, beginPath() {}, moveTo() {}, lineTo() {}, stroke() {}, arc() {}, fill() {},
      measureText(s) { return { width: String(s).length * 8 }; },
      fillText(str, x, y) { calls.push({ text: String(str), x, y, fillStyle: ctx.fillStyle, font: ctx.font }); },
    };
    return { ctx, calls };
  }
  function prep(game) { game.options = currentOptions(game); game.threatTurns = threat(game); }
  // Screen position of a tile under the zoomed viewport camera.
  const mapXY = (game, x, y) => {
    const cam = mapCamera(game);
    return { x: MAP_VIEW.mapX + (x - cam.x) * MAP_VIEW.cellW + MAP_VIEW.cellW / 2, y: MAP_VIEW.mapY + (y - cam.y) * MAP_VIEW.cellH + 6 };
  };
  const inView = (game, x, y) => {
    const cam = mapCamera(game);
    return x >= cam.x && y >= cam.y && x < cam.x + MAP_VIEW.viewW && y < cam.y + MAP_VIEW.viewH;
  };

  // (a) Explored-but-unseen tile renders DIM; unseen tile renders nothing;
  //     the same tile in FOV renders full-bright.
  const g = createGame(7);
  startRun(g);
  let wall = null;
  outer: for (let y = 0; y < MAP_H; y++) {
    for (let x = 0; x < MAP_W; x++) {
      if (tileAt(g.region, x, y) === "#" && !g.fov.has(`${x},${y}`) && inView(g, x, y)) { wall = { x, y }; break outer; }
    }
  }
  ok(!!wall, "found a wall tile outside the starting FOV");
  let unseen = null;
  outer2: for (let y = 0; y < MAP_H; y++) {
    for (let x = 0; x < MAP_W; x++) {
      if (!g.fov.has(`${x},${y}`) && !g.explored.has(`1:${x},${y}`) && inView(g, x, y) && !(wall && x === wall.x && y === wall.y)) { unseen = { x, y }; break outer2; }
    }
  }
  g.explored.add(`1:${wall.x},${wall.y}`);
  const { ctx: c1, calls: calls1 } = fakeCtx();
  prep(g);
  render(c1, g);
  const wpt = mapXY(g, wall.x, wall.y);
  const dimDraw = calls1.find((c) => c.x === wpt.x && c.y === wpt.y && c.text === "#");
  ok(!!dimDraw, "explored wall outside FOV is drawn (map memory)");
  ok(dimDraw && dimDraw.fillStyle.startsWith("rgb(") && dimDraw.fillStyle !== "#4a5a6a",
    `memory tile is dimmed, not full-bright (fillStyle ${dimDraw ? dimDraw.fillStyle : "none"})`);
  const upt = mapXY(g, unseen.x, unseen.y);
  ok(!calls1.some((c) => c.x === upt.x && c.y === upt.y), "never-seen tile is NOT drawn (stays black)");
  // (a2) A dim WALL is far dimmer than a dim FLOOR: the `#` field must
  // not dominate the frame the way it did in the R1 cover.
  const floor = (() => {
    for (let y = 0; y < MAP_H; y++) {
      for (let x = 0; x < MAP_W; x++) {
        if (tileAt(g.region, x, y) === "." && !g.fov.has(`${x},${y}`) && inView(g, x, y)) return { x, y };
      }
    }
    return null;
  })();
  if (floor) {
    g.explored.add(`1:${floor.x},${floor.y}`);
    const { ctx: c1b, calls: calls1b } = fakeCtx();
    prep(g);
    render(c1b, g);
    const fpt = mapXY(g, floor.x, floor.y);
    const floorDraw = calls1b.find((c) => c.x === fpt.x && c.y === fpt.y && c.text === ".");
    const bright = (style) => {
      const m = /rgb\((\d+),(\d+),(\d+)\)/.exec(style || "");
      return m ? Number(m[1]) + Number(m[2]) + Number(m[3]) : -1;
    };
    ok(!!floorDraw, "explored floor outside FOV is drawn (dim)");
    ok(floorDraw && bright(dimDraw.fillStyle) < bright(floorDraw.fillStyle),
      `dim wall (${dimDraw ? dimDraw.fillStyle : "none"}) is dimmer than dim floor (${floorDraw ? floorDraw.fillStyle : "none"})`);
  } else {
    console.log("  SKIP dim wall/floor comparison (no floor outside FOV)");
  }
  // Step next to the wall so it enters the live FOV, then re-render.
  const adjY = wall.y - 1 >= 0 ? wall.y - 1 : wall.y + 1;
  setPlayerPos(g, wall.x, adjY);
  const { ctx: c2, calls: calls2 } = fakeCtx();
  prep(g);
  render(c2, g);
  const wpt2 = mapXY(g, wall.x, wall.y);
  const brightDraw = calls2.find((c) => c.x === wpt2.x && c.y === wpt2.y && c.text === "#");
  ok(brightDraw && brightDraw.fillStyle === "#4a5a6a", "same tile in FOV renders full-bright");

  // (b) Changed tiles show their CURRENT state in memory, never the old one.
  const r5 = createGame(7);
  startRun(r5);
  loadRegion(r5, 5);
  loadRegion(r5, 5); // second entry: the bridge collapses behind you
  const bx = r5.region.bridge.x;
  const by = Math.floor((r5.region.bridge.y0 + r5.region.bridge.y1) / 2);
  eq(tileAt(r5.region, bx, by), "≈", "collapsed bridge tile is chasm in live tiles");
  setPlayerPos(r5, r5.region.entry.x, r5.region.entry.y);
  exploreRegion(r5);
  const { ctx: c3, calls: calls3 } = fakeCtx();
  prep(r5);
  render(c3, r5);
  const bpt = mapXY(r5, bx, by);
  ok(calls3.some((c) => c.x === bpt.x && c.y === bpt.y && c.text === "≈"),
    "collapsed bridge renders as chasm (≈) in memory, not the old bridge");
  // (b2) The ghost of the old bridge: a BRIGHT gold "=" hovers over the
  // chasm at the same coordinates, labelled OLD BRIDGE, so the
  // before/after cannot be misread at thumbnail size.
  const ghost = calls3.find((c) => c.x === bpt.x && c.y === bpt.y - 6 && c.text === "=");
  ok(!!ghost, "ghost bridge (=) is drawn over the collapsed crossing");
  ok(ghost && ghost.fillStyle === "#ffd75a",
    `ghost bridge is bright gold, not a live tile (fillStyle ${ghost ? ghost.fillStyle : "none"})`);
  ok(calls3.some((c) => c.text.includes("OLD BRIDGE (GONE)")),
    "OLD BRIDGE label points at the collapsed crossing");

  // (c) Shot staging: cover + return mark the whole current region explored.
  const cover = createGame(7);
  applyShot(cover, "cover", 7);
  const coverExplored = [...cover.explored].filter((k) => k.startsWith("4:")).length;
  eq(coverExplored, MAP_W * MAP_H, "cover shot: whole region 4 explored (full map, no black half)");
  const ret = createGame(7);
  applyShot(ret, "return", 7);
  const retExplored = [...ret.explored].filter((k) => k.startsWith("5:")).length;
  eq(retExplored, MAP_W * MAP_H, "return shot: whole region 5 explored (full map, no black half)");

  // (d) End screens: no CHOOSE YOUR GROUND anywhere, credits exactly once.
  for (const [label, setup, title] of [
    ["death", (gg) => { applyShot(gg, "end", 7); }, "YOU DIED"],
    ["victory", (gg) => { startRun(gg); debugWin(gg); }, "THE SUMMIT IS YOURS"],
  ]) {
    const eg = createGame(7);
    setup(eg);
    const { ctx: ce, calls: ceCalls } = fakeCtx();
    prep(eg);
    render(ce, eg);
    const all = ceCalls.map((c) => c.text).join("\n");
    ok(!all.includes("CHOOSE YOUR GROUND"), `${label}: no CHOOSE YOUR GROUND panel`);
    ok(!all.includes("HOLD THIS GROUND") && !all.includes("FALL BACK") && !all.includes("THROW OIL"),
      `${label}: no tactical option lines`);
    ok(!all.includes("Oil left"), `${label}: no option line overlapping the credits`);
    ok(!all.includes("EVENT LOG"), `${label}: right panel hidden`);
    eq(ceCalls.filter((c) => c.text.includes("All art drawn in ASCII code")).length, 1,
      `${label}: credits line drawn exactly once`);
    ok(all.includes(title), `${label}: end title shown (${title})`);
  }
}

console.log("== 17. fire blocks the climber too ==");
{
  const g = createGame(7);
  startRun(g);
  g.player.oil = 3;
  g.foes = []; // no foes: this test is about the fire, not the fight
  // Find a straight run of open floor.
  let spot = null;
  outer: for (let y = 1; y < MAP_H - 1; y++) {
    for (let x = 1; x < MAP_W - 3; x++) {
      if (tileAt(g.region, x, y) === "." && tileAt(g.region, x + 1, y) === "." && tileAt(g.region, x + 2, y) === ".") {
        spot = { x, y };
        break outer;
      }
    }
  }
  ok(!!spot, "found open floor for the oil test");
  if (spot) {
    setPlayerPos(g, spot.x, spot.y);
    g.player.facing = [1, 0];
    g.player.stamina = 26;
    ok(throwOil(g), "oil + torch lights the tile two ahead");
    // The throw's own turn ticks the fire once: 3 turns of burn, with
    // 2 left on the counter the moment the throw lands.
    eq(g.fires.get(`${spot.x + 2},${spot.y}`), 2, "fire burns 3 turns (2 left after the throw's own tick)");
    ok(movePlayer(g, 1, 0), "step toward the fire is fine");
    const t1 = g.turn;
    ok(!movePlayer(g, 1, 0), "the burning tile refuses the climber's step");
    eq(g.turn, t1, "refused fire step costs no turn");
    eq(g.player.x, spot.x + 1, "the climber stops one tile short of the fire");
    ok(g.log.join(" ").includes("cannot step into fire"), "the refusal is explained in the log");
    // And the fire burns what stands in it: throw again with a foe on
    // the new landing tile (two ahead of where the climber now stands) —
    // the tick sets it alight (6 damage) on the spot.
    const foe = makeFoe("wolf", spot.x + 3, spot.y, "fire-foe");
    g.foes.push(foe);
    ok(throwOil(g), "a second throw re-lights the tile");
    eq(foe.hp, 3, `a foe standing in fire burns 6 (hp 9 -> ${foe.hp})`);
  }
}

console.log("== 18. no option is globally dominant ==");
{
  function winner(values) {
    return Object.entries(values).sort((a, b) => b[1] - a[1])[0][0];
  }
  // S1: a lone hound in spear reach, oil scarce, no pack behind the
  // burn tile — striking makes it flee, burning wastes the last oil.
  // (The cover frame itself is deliberately NOT this: there the pack
  // behind the east hound makes BURN a serious contender.)
  const r1 = generateRegion(7, 4, "curse");
  const v1 = optionValues({
    player: { x: 32, y: 13, hp: 24, maxHp: 30, stamina: 14, maxStamina: 26, torchFuel: 62, stance: "HOLD", facing: [1, 0], gear: new Set(["torch", "spear", "shield"]), oil: 1, rations: 2, herbs: 2 },
    foes: [makeFoe("hound", 34, 13, "lone")],
    hasGear: (id) => ["torch", "spear", "shield"].includes(id), stance: "HOLD", oilLeft: 1,
    playerTile: ".", region: r1,
  });
  console.log(`  S1 values: ${JSON.stringify(v1)}`);
  eq(winner(v1), "hold", "S1 (lone hound in reach, scarce oil): HOLD wins");
  // S2: outnumbered and hurt, oil in hand, three foes on the landing tile.
  const r2 = generateRegion(7, 4, "curse");
  const s2 = {
    player: { x: 32, y: 14, hp: 12, maxHp: 30, stamina: 14, maxStamina: 26, torchFuel: 62, stance: "HOLD", facing: [1, 0], gear: new Set(["torch", "spear", "shield"]), oil: 3, rations: 2, herbs: 2 },
    foes: [makeFoe("hound", 34, 14, "a"), makeFoe("hound", 33, 15, "b"), makeFoe("wolf", 34, 13, "c")],
    hasGear: (id) => ["torch", "spear", "shield"].includes(id), stance: "HOLD", oilLeft: 3,
    playerTile: ".", region: r2,
  };
  const v2 = optionValues(s2);
  console.log(`  S2 values: ${JSON.stringify(v2)}`);
  eq(winner(v2), "burn", "S2 (outnumbered, hurt, oil in hand): BURN wins");
  // S3: no oil, one hound three out, high ground one step away.
  const r3 = generateRegion(7, 4, "curse");
  r3.tiles[14][33] = "^";
  const s3 = {
    player: { x: 32, y: 14, hp: 30, maxHp: 30, stamina: 14, maxStamina: 26, torchFuel: 62, stance: "HOLD", facing: [1, 0], gear: new Set(["torch", "spear", "shield"]), oil: 0, rations: 2, herbs: 2 },
    foes: [makeFoe("hound", 35, 14, "a")],
    hasGear: (id) => ["torch", "spear", "shield"].includes(id), stance: "HOLD", oilLeft: 0,
    playerTile: ".", region: r3,
  };
  const v3 = optionValues(s3);
  console.log(`  S3 values: ${JSON.stringify(v3)}`);
  eq(winner(v3), "fallback", "S3 (no oil, high ground near): FALL BACK wins");
  ok(new Set([winner(v1), winner(v2), winner(v3)]).size === 3,
    "all three scenarios crown a different option — none is globally dominant");
}

console.log("== 19. autopilot wins all three quests (and death is still possible) ==");
{
  function climbToWin(seed) {
    const g = createGame(seed);
    startRun(g);
    let steps = 0;
    while (g.mode === "play" && steps < 6000) { autopilotTurn(g); steps++; }
    return { mode: g.mode, region: g.regionN, turn: g.turn, kills: g.kills, questDone: g.questDone, steps };
  }
  const curse = climbToWin(7);
  console.log(`  seed 7 (curse): ${JSON.stringify(curse)}`);
  eq(curse.mode, "win", "seed 7 curse quest: the tactical autopilot WINS");
  ok(curse.questDone, "seed 7: quest done before the Summit");
  const relic = climbToWin(6);
  console.log(`  seed 6 (relic): ${JSON.stringify(relic)}`);
  eq(relic.mode, "win", "seed 6 relic quest: the tactical autopilot WINS");
  const beast = climbToWin(8);
  console.log(`  seed 8 (beast): ${JSON.stringify(beast)}`);
  eq(beast.mode, "win", "seed 8 beast quest: the tactical autopilot WINS");
  // Death is still possible, by the live rules: a climber at 1 HP next
  // to a hound dies on the hound's turn. (debugEnd in §11 is the same
  // outcome through the test hook; this one plays it out.)
  const g = createGame(7);
  startRun(g);
  g.player.hp = 1;
  let houndSpot = null;
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const nx = g.player.x + dx;
    const ny = g.player.y + dy;
    if (tileAt(g.region, nx, ny) !== "#") { houndSpot = { x: nx, y: ny }; break; }
  }
  ok(!!houndSpot, "found an open tile next to the player for the hound");
  if (houndSpot) {
    g.foes.push(makeFoe("hound", houndSpot.x, houndSpot.y, "death-hound"));
    waitTurn(g);
    eq(g.mode, "dead", "1 HP next to a hound: the run ends in death");
    ok(g.deathCause.includes("Hound"), "death names the hound");
  }
}

console.log("== 20. advertised keys all work end to end (input audit) ==");
{
  // Every key the footer/title/README advertise, driven through the
  // real handleKey: U herbs (H is HJKL move-left — the R2 P0 bug),
  // HJKL + arrows move, . wait, X/1/2/3 stance, F oil, B bell,
  // R rations, Q map, M mute, Enter start.
  const g = createGame(7);
  eq(g.mode, "title", "audit: starts on title");
  handleKey(g, "Enter", null);
  eq(g.mode, "play", "audit: Enter starts the run");
  g.foes = []; // no foe interference: this section is about keys
  // Find an open 3x3 patch to move around in.
  let spot = null;
  outer3: for (let y = 2; y < MAP_H - 2; y++) {
    for (let x = 3; x < MAP_W - 3; x++) {
      let open = true;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -2; dx <= 2; dx++) {
        if (tileAt(g.region, x + dx, y + dy) !== ".") open = false;
      }
      if (open) { spot = { x, y }; break outer3; }
    }
  }
  ok(!!spot, "audit: found open ground");
  setPlayerPos(g, spot.x, spot.y);
  g.player.stamina = 26;
  const x0 = g.player.x;
  handleKey(g, "h", null);
  eq(g.player.x, x0 - 1, "audit: h moves left (HJKL)");
  handleKey(g, "H", null);
  eq(g.player.x, x0 - 2, "audit: H also moves left — it is NOT herbs");
  handleKey(g, "l", null);
  handleKey(g, "ArrowRight", null);
  eq(g.player.x, x0, "audit: l and ArrowRight move right");
  handleKey(g, "k", null);
  eq(g.player.y, spot.y - 1, "audit: k moves up");
  handleKey(g, "j", null);
  eq(g.player.y, spot.y, "audit: j moves down");
  // Herbs on U/u: count down, HP up, turn spent.
  g.player.hp = 10;
  g.player.herbs = 2;
  const tHerb = g.turn;
  handleKey(g, "U", null);
  eq(g.player.herbs, 1, "audit: U uses one herb");
  eq(g.player.hp, 22, "audit: U heals 12 HP (10 -> 22)");
  eq(g.turn, tHerb + 1, "audit: U spends a turn");
  g.player.hp = 10;
  handleKey(g, "u", null);
  eq(g.player.herbs, 0, "audit: u (unshifted) also uses herbs");
  eq(g.player.hp, 22, "audit: u heals too");
  // Wait, stance, rations, oil, bell, map, mute.
  g.player.stamina = 10;
  handleKey(g, ".", null);
  eq(g.player.stamina, 15, "audit: . waits (+5 stamina)");
  handleKey(g, "2", null);
  eq(g.player.stance, "GUARD", "audit: 2 sets GUARD stance");
  handleKey(g, "x", null);
  eq(g.player.stance, "FALL BACK", "audit: X cycles stance");
  handleKey(g, "1", null);
  eq(g.player.stance, "HOLD", "audit: 1 sets HOLD stance");
  handleKey(g, "3", null);
  eq(g.player.stance, "FALL BACK", "audit: 3 sets FALL BACK stance");
  g.player.rations = 1;
  g.player.hp = 20;
  g.player.stamina = 10;
  handleKey(g, "R", null);
  eq(g.player.rations, 0, "audit: R eats rations");
  eq(g.player.stamina, 20, "audit: R restores 10 stamina");
  g.player.oil = 1;
  g.player.facing = [1, 0];
  const tAim = g.turn;
  handleKey(g, "T", null);
  eq(JSON.stringify(g.player.facing), JSON.stringify([0, 1]), "audit: T aims (facing rotates clockwise)");
  eq(g.turn, tAim, "audit: aiming spends no turn");
  handleKey(g, "t", null); handleKey(g, "t", null); handleKey(g, "t", null);
  eq(JSON.stringify(g.player.facing), JSON.stringify([1, 0]), "audit: T x4 aims full circle back to east");
  const tOil = g.turn;
  handleKey(g, "F", null);
  eq(g.player.oil, 0, "audit: F throws oil");
  eq(g.turn, tOil + 1, "audit: F spends a turn");
  ok(g.fires.size >= 1, "audit: F lights the tile two ahead");
  g.player.gear.add("bell");
  const tBell = g.turn;
  handleKey(g, "B", null);
  eq(g.turn, tBell + 1, "audit: B rings the bell (turn spent)");
  handleKey(g, "q", null);
  eq(g.mode, "questmap", "audit: Q opens the pass map");
  handleKey(g, "Q", null);
  eq(g.mode, "play", "audit: Q returns to play");
  const muted0 = !!g.muted;
  handleKey(g, "m", null);
  eq(!!g.muted, !muted0, "audit: M toggles mute");
  // No advertised key is a dead end: with empty stocks they report, not crash.
  g.player.herbs = 0;
  const tEmpty = g.turn;
  handleKey(g, "U", null);
  eq(g.turn, tEmpty, "audit: U with no herbs spends no turn");
  ok(g.log[g.log.length - 1].includes("No herbs"), "audit: U with no herbs says so");
}

console.log("== 21. real rollouts from natural encounter states ==");
{
  // Depth proof by execution, not by evaluator: four encounter states
  // reached naturally by the autopilot (seed + turn below), each cloned
  // and played 6 turns through the REAL turn engine under four policies
  // (HOLD / GUARD / FALL BACK / BURN). Outcome score is transparent:
  // 2 per HP kept + 1.5 per foe HP removed - 5 per oil spent + 0.2 per
  // stamina left - 100 for death. The best policy must CHANGE with the
  // context, and the outcomes must differ in HP/oil/position/foes.
  function cloneGame(g) {
    const c = createGame(g.seed);
    c.rng = makeRng(`rollout-${g.seed}-${g.turn}`);
    c.quest = g.quest; c.clue = g.clue; c.clueShort = g.clueShort;
    c.rumors = g.rumors; c.clueFound = g.clueFound;
    c.mode = g.mode; c.turn = g.turn; c.kills = g.kills;
    c.regionsVisited = new Set(g.regionsVisited); c.visitedOrder = [...g.visitedOrder];
    c.regions = new Map([...g.regions].map(([n, r]) => [n, {
      ...r, tiles: r.tiles.map((row) => [...row]),
      items: r.items.map((i) => ({ ...i })), foeSpawns: r.foeSpawns.map((f) => ({ ...f })),
      changeNotes: [...(r.changeNotes || [])],
    }]));
    c.regionN = g.regionN; c.region = c.regions.get(g.regionN);
    c.player = { ...g.player, facing: [...g.player.facing], gear: new Set(g.player.gear) };
    c.foes = g.foes.map((f) => ({ ...f }));
    c.fires = new Map(g.fires); c.log = [...g.log];
    c.banner = g.banner; c.bannerUntil = g.bannerUntil;
    c.deathCause = g.deathCause; c.questDone = g.questDone; c.won = g.won;
    c.fov = new Set(g.fov); c.explored = new Set(g.explored);
    c.stats = { ...g.stats }; c.endStats = g.endStats ? { ...g.endStats } : null;
    return c;
  }
  const dist = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
  function attackStep(g) {
    const p = g.player;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      if (g.foes.some((f) => f.alive && f.x === p.x + dx && f.y === p.y + dy)) return movePlayer(g, dx, dy);
      if (hasGear(g, "spear") && g.foes.some((f) => f.alive && f.x === p.x + dx * 2 && f.y === p.y + dy * 2)) return movePlayer(g, dx, dy);
    }
    const near = g.foes.filter((f) => f.alive).sort((a, b) => dist(a, p) - dist(b, p))[0];
    if (near && dist(near, p) <= 6) {
      const tries = Math.abs(near.x - p.x) >= Math.abs(near.y - p.y)
        ? [[Math.sign(near.x - p.x), 0], [0, Math.sign(near.y - p.y)]]
        : [[0, Math.sign(near.y - p.y)], [Math.sign(near.x - p.x), 0]];
      for (const [dx, dy] of tries) {
        if (!dx && !dy) continue;
        const nx = p.x + dx; const ny = p.y + dy;
        const ch = tileAt(g.region, nx, ny);
        if (ch === "#" || ch === "≈" || ch === "<" || ch === ">" || ch === "★" || g.fires.has(`${nx},${ny}`)) continue;
        if (movePlayer(g, dx, dy)) return true;
      }
    }
    return waitTurn(g);
  }
  function act(g, fn) {
    if (g.mode !== "play") return;
    const t = g.turn;
    fn();
    if (g.turn === t && g.mode === "play") waitTurn(g);
  }
  function rollout(base, policy, turns = 6) {
    const g = cloneGame(base);
    const oil0 = g.player.oil;
    const baseHp = g.player.hp;
    const baseKills = g.kills;
    const foeHp0 = g.foes.filter((f) => f.alive).reduce((sum, f) => sum + f.hp, 0);
    for (let t = 0; t < turns && g.mode === "play"; t++) {
      if (policy === "hold") { g.player.stance = "HOLD"; act(g, () => attackStep(g)); }
      else if (policy === "guard") { g.player.stance = "GUARD"; act(g, () => attackStep(g)); }
      else if (policy === "fallback") {
        if (t === 0) {
          g.player.stance = "FALL BACK";
          act(g, () => {
            let best = null;
            for (let y = 0; y < MAP_H; y++) for (let x = 0; x < MAP_W; x++) {
              if (tileAt(g.region, x, y) !== "^") continue;
              const path = findPath(g.region, g.player.x, g.player.y, x, y);
              if (path && path.length && path.length <= 6 && (!best || path.length < best.length)) best = path;
            }
            if (best && !g.foes.some((f) => f.alive && f.x === best[0].x && f.y === best[0].y)) {
              if (movePlayer(g, Math.sign(best[0].x - g.player.x), Math.sign(best[0].y - g.player.y))) return;
            }
            const near = g.foes.filter((f) => f.alive).sort((a, b) => dist(a, g.player) - dist(b, g.player))[0];
            let bestStep = null; let bestD = near ? dist(near, g.player) : 0;
            for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
              const nx = g.player.x + dx; const ny = g.player.y + dy;
              const ch = tileAt(g.region, nx, ny);
              if (ch === "#" || ch === "≈" || ch === "<" || ch === ">" || g.fires.has(`${nx},${ny}`)) continue;
              if (g.foes.some((f) => f.alive && f.x === nx && f.y === ny)) continue;
              const d = near ? Math.abs(near.x - nx) + Math.abs(near.y - ny) : 0;
              if (d > bestD) { bestD = d; bestStep = [dx, dy]; }
            }
            if (bestStep) movePlayer(g, bestStep[0], bestStep[1]);
            else attackStep(g);
          });
        } else { g.player.stance = "HOLD"; act(g, () => attackStep(g)); }
      } else if (policy === "burn") {
        if (t === 0) {
          act(g, () => {
            const near = g.foes.filter((f) => f.alive).sort((a, b) => dist(a, g.player) - dist(b, g.player))[0];
            let ok = false;
            if (near && g.player.oil > 0) {
              const dx = near.x - g.player.x; const dy = near.y - g.player.y;
              g.player.facing = Math.abs(dx) >= Math.abs(dy) ? [Math.sign(dx) || 1, 0] : [0, Math.sign(dy) || 1];
              ok = throwOil(g);
            }
            if (!ok) attackStep(g);
          });
        } else { g.player.stance = "HOLD"; act(g, () => attackStep(g)); }
      }
    }
    const foeHp = g.foes.filter((f) => f.alive).reduce((sum, f) => sum + f.hp, 0);
    const score = (g.mode === "dead" ? -100 : 0) + g.player.hp * 2 + (foeHp0 - foeHp) * 1.5
      - (oil0 - g.player.oil) * 5 + g.player.stamina * 0.2;
    return {
      policy, score: Math.round(score * 10) / 10, hp: g.player.hp, stamina: g.player.stamina,
      oil: g.player.oil, x: g.player.x, y: g.player.y, foeHp,
      alive: g.foes.filter((f) => f.alive).length, mode: g.mode,
      // Concrete outcomes, not just the scalar: damage taken, kills,
      // oil spent, foe HP removed, stamina and position afterward.
      dmgTaken: baseHp - g.player.hp, kills: g.kills - baseKills,
      oilSpent: oil0 - g.player.oil, foeHpRemoved: foeHp0 - foeHp,
    };
  }
  function naturalState(seed, turn) {
    const g = createGame(seed);
    startRun(g);
    let steps = 0;
    while (g.mode === "play" && g.turn < turn && steps < 4000) { autopilotTurn(g); steps++; }
    return g;
  }
  const cases = [
    { seed: 8, turn: 154, want: "burn", note: "wolf 2 out in Pinewood, oil in hand" },
    { seed: 21, turn: 189, want: "guard", note: "hound adjacent in Icefall, shield up" },
    { seed: 42, turn: 126, want: "fallback", note: "wolf adjacent in Pinewood, room to give ground" },
    { seed: 6, turn: 170, want: "hold", note: "snake adjacent in the Scree, full strike ends it" },
  ];
  const winners = new Set();
  for (const c of cases) {
    const base = naturalState(c.seed, c.turn);
    eq(base.turn, c.turn, `rollout seed ${c.seed}: natural state reached at turn ${c.turn} (${c.note})`);
    ok(base.foes.some((f) => f.alive && dist(f, base.player) <= 3),
      `rollout seed ${c.seed} t${c.turn}: a foe is within 3 tiles (ordinary encounter)`);
    const results = ["hold", "guard", "fallback", "burn"].map((pol) => rollout(base, pol));
    for (const r of results) {
      console.log(`  rollout seed ${c.seed} t${c.turn} ${r.policy}: score ${r.score} dmgTaken ${r.dmgTaken} kills ${r.kills} oilSpent ${r.oilSpent} foeHpRemoved ${r.foeHpRemoved} hp ${r.hp} st ${r.stamina} pos ${r.x},${r.y} alive ${r.alive} ${r.mode}`);
    }
    const winner = [...results].sort((a, b) => b.score - a.score)[0].policy;
    winners.add(winner);
    eq(winner, c.want, `rollout seed ${c.seed} t${c.turn}: best policy here is ${c.want.toUpperCase()}`);
    const tuples = new Set(results.map((r) => `${r.hp}|${r.stamina}|${r.oil}|${r.x},${r.y}|${r.foeHp}|${r.alive}`));
    eq(tuples.size, 4, `rollout seed ${c.seed} t${c.turn}: all four policies end in different states`);
    const spread = Math.max(...results.map((r) => r.score)) - Math.min(...results.map((r) => r.score));
    ok(spread >= 5, `rollout seed ${c.seed} t${c.turn}: outcome spread is meaningful (${spread.toFixed(1)})`);
  }
  eq(winners.size, 4, "rollouts: HOLD, GUARD, FALL BACK and BURN each win a different natural context");
}

console.log("== 22. property test: 50 seeds of generation invariants ==");
{
  // Generation invariants only (not "every player decision survives"):
  // 9 regions connected in sequence, every gear cache reachable with
  // the gear obtainable before it, quest gear in hand before the quest
  // region, cairn/objective/summit reachable. Reachability models the
  // real gates: chasm needs rope, rubble needs pick.
  function reachSet(region, sx, sy, gear) {
    const seen = new Set([`${sx},${sy}`]);
    const queue = [{ x: sx, y: sy }];
    while (queue.length) {
      const cur = queue.shift();
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = cur.x + dx; const ny = cur.y + dy;
        if (nx < 0 || ny < 0 || nx >= MAP_W || ny >= MAP_H) continue;
        const ch = tileAt(region, nx, ny);
        if (ch === "#") continue;
        if (ch === "≈" && !gear.has("rope")) continue;
        if (ch === "%" && !gear.has("pick")) continue;
        const k = `${nx},${ny}`;
        if (seen.has(k)) continue;
        seen.add(k);
        queue.push({ x: nx, y: ny });
      }
    }
    return seen;
  }
  let seedsOk = 0;
  const failures = [];
  for (let seed = 1; seed <= 50; seed++) {
    const quest = questForSeed(seed);
    const gear = new Set(["torch"]);
    let questGearAt = null;
    let seedOk = true;
    for (let n = 1; n <= 9; n++) {
      const region = generateRegion(seed, n, quest.id);
      let changed = true;
      while (changed) {
        changed = false;
        const seen = reachSet(region, region.entry.x, region.entry.y, gear);
        for (const item of region.items) {
          if (seen.has(`${item.x},${item.y}`) && !gear.has(item.id)) {
            gear.add(item.id);
            changed = true;
            if (item.id === quest.gear && questGearAt === null) questGearAt = n;
          }
        }
      }
      const seen = reachSet(region, region.entry.x, region.entry.y, gear);
      const need = (cond, what) => { if (!cond) { seedOk = false; failures.push(`seed ${seed} R${n} ${what}`); } };
      need(seen.has(`${region.exit.x},${region.exit.y}`), "exit unreachable");
      for (const item of region.items) need(seen.has(`${item.x},${item.y}`), `item ${item.id} unreachable`);
      if (n === 3) need(!!region.cairn && seen.has(`${region.cairn.x},${region.cairn.y}`), "cairn unreachable");
      if (n === quest.region) need(!!region.objective && seen.has(`${region.objective.x},${region.objective.y}`), "objective unreachable");
      if (n === 9) need(!!region.summit && seen.has(`${region.summit.x},${region.summit.y}`), "summit unreachable");
    }
    if (!(questGearAt !== null && questGearAt < quest.region)) {
      seedOk = false;
      failures.push(`seed ${seed} quest gear ${quest.gear} at R${questGearAt}, quest R${quest.region}`);
    }
    if (seedOk) seedsOk++;
  }
  eq(seedsOk, 50, `property: all 50 seeds satisfy connectivity + gear-before-danger + objective route${failures.length ? " — " + failures.slice(0, 5).join("; ") : ""}`);
}

console.log("== 23. rendered frames: markers, collapsed panel, hierarchy ==");
{
  function fakeCtx2() {
    const calls = [];
    const ctx = {
      fillStyle: "", strokeStyle: "", font: "", textAlign: "", textBaseline: "",
      globalAlpha: 1, lineWidth: 1,
      fillRect() {}, strokeRect() {}, beginPath() {}, moveTo() {}, lineTo() {}, stroke() {}, arc() {}, fill() {},
      measureText(s) { return { width: String(s).length * 8 }; },
      fillText(str, x, y) { calls.push({ text: String(str), x, y, fillStyle: ctx.fillStyle, font: ctx.font }); },
    };
    return { ctx, calls };
  }
  function prep2(game) { game.options = currentOptions(game); game.threatTurns = threat(game); }

  const cover = createGame(7);
  applyShot(cover, "cover", 7);
  const fc = fakeCtx2(); prep2(cover); render(fc.ctx, cover);
  const coverText = fc.calls.map((c) => c.text).join("\n");
  ok(coverText.includes("[red] threatened"), "cover frame: marker legend is drawn");
  ok(coverText.includes("NE crow shoots 2 next") && coverText.includes("west hound fled"),
    "cover frame: threat line accounts for every actor, directionally");
  ok(coverText.includes("spend 1 of 2 oil"), "cover frame: oil quantity explicit");
  ok(coverText.includes("GUARD → east hound") && coverText.includes("6 dmg → east hound 4 HP"),
    "cover frame: GUARD stands as its own option in the panel");
  ok(coverText.includes("↩"), "cover frame: fleeing hound marked ↩ on the board");
  ok(coverText.includes("dotted route"), "cover frame: fallback route labelled dotted");
  ok(coverText.includes("U herbs") && !coverText.includes("H herbs"),
    "cover frame: footer says U herbs, never H herbs");
  ok(fc.calls.some((c) => c.text === "@" && c.font.includes("34px")),
    "cover frame: @ is drawn large (34px, zoomed viewport)");
  ok(fc.calls.some((c) => c.text === "h" && c.font.includes("32px")),
    "cover frame: foes are drawn large (32px)");

  const ret = createGame(7);
  applyShot(ret, "return", 7);
  const fr = fakeCtx2(); prep2(ret); render(fr.ctx, ret);
  const retText = fr.calls.map((c) => c.text).join("\n");
  ok(!retText.includes("CHOOSE YOUR GROUND"), "return frame: combat panel collapsed (no foe close)");
  ok(!retText.includes("the turn is wasted"), "return frame: no 'turn is wasted' panel");
  ok(retText.includes("CROSSING — THE ROPE DECISION"), "return frame: rope crossing is the main panel");
  ok(retText.includes("clue found ✓") && retText.includes("break the curse at R7") && retText.includes("Summit R9"),
    "return frame: quest chain with status verbs (done / fetch / break / summit)");
  ok(retText.includes("ROPE ↓ NOW: 4 turns, stamina 8→1"),
    "return frame: crossing priced in turns + stamina from the engine");
  ok(retText.includes("EAT (R) THEN CROSS: last ration → land 11"),
    "return frame: eating first spends the last ration — opportunity cost shown");
  ok(retText.includes("LOG ← DETOUR: 12 steps past west hound"),
    "return frame: alternative log route priced (steps, landing, recovery)");
  ok(retText.includes("FALLEN PINE (LOG)"), "return frame: fallen pine labelled on the board");
  ok(retText.includes("west hound blocks the road"),
    "return frame: turning back walks into the north hound");
  ok(retText.includes("OLD BRIDGE (GONE)"), "return frame: OLD BRIDGE label drawn");
  ok(retText.includes("BEFORE") && retText.includes("AFTER"), "return frame: before/after inset drawn");
  ok(retText.includes("U herbs") && !retText.includes("H herbs"),
    "return frame: footer says U herbs, never H herbs");

  const quest = createGame(7);
  applyShot(quest, "quest", 7);
  const fq = fakeCtx2(); prep2(quest); render(fq.ctx, quest);
  const questText = fq.calls.map((c) => c.text).join("\n");
  const questName = fq.calls.find((c) => c.text === quest.quest.name);
  ok(questName && questName.font.includes("24px"), "quest frame: quest name is dominant (24px)");
  ok(questText.includes("TRUE CLUE — TRUST THE CAIRN"), "quest frame: TRUE CLUE box is drawn");
  const clueLine = fq.calls.find((c) => c.text.includes("CURSE-STONE WAITS"));
  ok(clueLine && clueLine.font.includes("15px"), "quest frame: clue text enlarged (15px)");
  const routeLine = fq.calls.find((c) => c.text.startsWith("ROUTE:"));
  ok(routeLine && routeLine.font.includes("15px"), "quest frame: route to quest + summit enlarged (15px)");
  const gearLine = fq.calls.find((c) => c.text.includes("Torch → Darkness"));
  ok(gearLine && gearLine.font.includes("11px"), "quest frame: gear table is secondary (11px)");
  for (let n = 1; n <= 9; n++) {
    ok(questText.includes(`${n} ·`), `quest frame: region ${n} card present`);
  }
  eq((questText.match(/RUMOR:/g) || []).length, 2, "quest frame: both rumors retained");
  ok(questText.includes("LEGEND") && questText.includes("All art drawn in ASCII code"),
    "quest frame: legend + credits retained");
  ok(questText.includes("U herbs") && !questText.includes("H herbs"),
    "quest frame: footer says U herbs, never H herbs");
}


console.log("== 24. panel numbers executed + routine-strategy dominance ==");
{
  // A. The cover panel's sentences, executed through the real engine
  // from the exact cover state: strike, GUARD strike, fallback route,
  // and burn must land the numbers the panel prints.
  const freshCover = () => { const g = createGame(7); applyShot(g, "cover", 7); return g; };
  {
    const g = freshCover();
    const east = g.foes.find((f) => f.kind === "hound" && f.x === g.player.x + 2);
    movePlayer(g, 1, 0); // STRIKE east hound
    eq(east.hp, 2, "panel check STRIKE: east hound 10→2 HP");
    ok(east.fledTurns > 0, "panel check STRIKE: east hound flees");
    eq(g.player.hp, 11, "panel check STRIKE: NE crow shoots 2 (HP 13→11)");
    eq(g.player.oil, 2, "panel check STRIKE: oil kept (2)");
  }
  {
    const g = freshCover();
    const east = g.foes.find((f) => f.kind === "hound" && f.x === g.player.x + 2);
    g.player.stance = "GUARD";
    movePlayer(g, 1, 0);
    eq(east.hp, 4, "panel check GUARD: strike 6, east hound 10→4 HP");
    eq(east.fledTurns, 0, "panel check GUARD: hound stays (drawback bites)");
    eq(g.player.hp, 12, "panel check GUARD: crow shot lands 1 not 2 (HP 13→12)");
  }
  {
    const g = freshCover();
    const path = currentOptions(g).markers.fallback.path;
    for (const tile of path) movePlayer(g, Math.sign(tile.x - g.player.x), Math.sign(tile.y - g.player.y));
    eq(tileAt(g.region, g.player.x, g.player.y), "^", "panel check FALL BACK: dotted route ends on ^");
    eq(g.player.hp, 11, "panel check FALL BACK: crow shoots 2 on the way (HP 13→11)");
    eq(g.player.stamina, 8, "panel check FALL BACK: 2 moves cost 2 stamina (10→8)");
  }
  {
    const g = freshCover();
    const east = g.foes.find((f) => f.kind === "hound" && f.x === g.player.x + 2);
    ok(throwOil(g), "panel check BURN: throw lands on the east hound's tile");
    eq(g.player.oil, 1, "panel check BURN: spend 1 of 2 oil (2→1)");
    eq(east.hp, 4, "panel check BURN: fire burns 6 on the spot (10→4 HP)");
    eq(g.player.hp, 11, "panel check BURN: crow still shoots 2 (HP 13→11)");
    const kills0 = g.kills;
    waitTurn(g);
    ok(!east.alive && g.kills === kills0 + 1, "panel check BURN: hound burns to death before it can hit");
    eq(g.player.hp, 11, "panel check BURN: no hound hit lands while it burns");
  }
  // B. The return crossing, executed: rope now vs eat-then-cross.
  {
    const g = createGame(7); applyShot(g, "return", 7);
    const info = crossingInfo({
      region: g.region, player: g.player, foes: g.foes,
      hasGear: (id) => g.player.gear.has(id), quest: g.quest, questDone: g.questDone,
    });
    eq(info.crossTurns, 4, "crossing info: 4 turns to the south bank");
    eq(info.crossStamina, 7, "crossing info: 7 stamina (3 rope tiles x2 + landing step)");
    const t0 = g.turn;
    for (let i = 0; i < 4; i++) movePlayer(g, 0, 1);
    eq(g.player.y, g.region.bridge.y1 + 1, "crossing executed: lands on the south bank");
    eq(g.player.stamina, 1, "crossing executed: stamina 8→1 as priced");
    eq(g.turn, t0 + 4, "crossing executed: 4 turns as priced");
    const hound = g.foes.find((f) => f.kind === "hound");
    ok(hound.y <= 12, "crossing executed: west hound sealed north by the chasm");
  }
  {
    const g = createGame(7); applyShot(g, "return", 7);
    eatRations(g);
    eq(g.player.rations, 0, "eat-then-cross: last ration spent");
    const hound = g.foes.find((f) => f.kind === "hound");
    eq(Math.abs(hound.x - g.player.x) + Math.abs(hound.y - g.player.y), 4,
      "eat-then-cross: west hound closes to 4 while you eat");
    for (let i = 0; i < 4; i++) movePlayer(g, 0, 1);
    eq(g.player.stamina, 11, "eat-then-cross: lands at 11 stamina as priced");
  }
  // C. Dominant routine test: "spear reach + retreat to high ground +
  // recover" against HOLD / GUARD / FALL BACK / BURN, sampled by a
  // predetermined rule — the first ordinary encounter (foe within 3)
  // in each region of six seeds, 8 turns each through the real engine.
  function cloneGame2(g) {
    const c = createGame(g.seed);
    c.rng = makeRng(`routine-${g.seed}-${g.turn}`);
    c.quest = g.quest; c.clue = g.clue; c.clueShort = g.clueShort;
    c.rumors = g.rumors; c.clueFound = g.clueFound;
    c.mode = g.mode; c.turn = g.turn; c.kills = g.kills;
    c.regionsVisited = new Set(g.regionsVisited); c.visitedOrder = [...g.visitedOrder];
    c.regions = new Map([...g.regions].map(([n, r]) => [n, {
      ...r, tiles: r.tiles.map((row) => [...row]),
      items: r.items.map((i) => ({ ...i })), foeSpawns: r.foeSpawns.map((f) => ({ ...f })),
      changeNotes: [...(r.changeNotes || [])],
    }]));
    c.regionN = g.regionN; c.region = c.regions.get(g.regionN);
    c.player = { ...g.player, facing: [...g.player.facing], gear: new Set(g.player.gear) };
    c.foes = g.foes.map((f) => ({ ...f }));
    c.fires = new Map(g.fires); c.log = [...g.log];
    c.banner = g.banner; c.bannerUntil = g.bannerUntil;
    c.deathCause = g.deathCause; c.questDone = g.questDone; c.won = g.won;
    c.fov = new Set(g.fov); c.explored = new Set(g.explored);
    c.stats = { ...g.stats }; c.endStats = g.endStats ? { ...g.endStats } : null;
    return c;
  }
  const dist2 = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
  function strikeStep(g) {
    const p = g.player;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      if (g.foes.some((f) => f.alive && f.x === p.x + dx && f.y === p.y + dy)) return movePlayer(g, dx, dy);
      if (hasGear(g, "spear") && g.foes.some((f) => f.alive && f.x === p.x + dx * 2 && f.y === p.y + dy * 2)) return movePlayer(g, dx, dy);
    }
    return false;
  }
  function chaseStep(g) {
    const p = g.player;
    const near = g.foes.filter((f) => f.alive).sort((a, b) => dist2(a, p) - dist2(b, p))[0];
    if (!near || dist2(near, p) > 6) return false;
    const tries = Math.abs(near.x - p.x) >= Math.abs(near.y - p.y)
      ? [[Math.sign(near.x - p.x), 0], [0, Math.sign(near.y - p.y)]]
      : [[0, Math.sign(near.y - p.y)], [Math.sign(near.x - p.x), 0]];
    for (const [dx, dy] of tries) {
      if (!dx && !dy) continue;
      const ch = tileAt(g.region, p.x + dx, p.y + dy);
      if (ch === "#" || ch === "≈" || ch === "<" || ch === ">" || g.fires.has(`${p.x + dx},${p.y + dy}`)) continue;
      if (movePlayer(g, dx, dy)) return true;
    }
    return false;
  }
  function highStep(g) {
    const p = g.player;
    if (tileAt(g.region, p.x, p.y) === "^") return false;
    let best = null;
    for (let y = 0; y < MAP_H; y++) for (let x = 0; x < MAP_W; x++) {
      if (tileAt(g.region, x, y) !== "^") continue;
      const path = findPath(g.region, p.x, p.y, x, y);
      if (path && path.length && path.length <= 4 && (!best || path.length < best.length)) best = path;
    }
    if (!best || g.foes.some((f) => f.alive && f.x === best[0].x && f.y === best[0].y)) return false;
    return movePlayer(g, Math.sign(best[0].x - p.x), Math.sign(best[0].y - p.y));
  }
  function act2(g, fn) {
    if (g.mode !== "play") return;
    const t = g.turn;
    fn();
    if (g.turn === t && g.mode === "play") waitTurn(g);
  }
  function policyRollout(base, policy, turns = 8) {
    const g = cloneGame2(base);
    const hp0 = g.player.hp;
    const oil0 = g.player.oil;
    const kills0 = g.kills;
    const foeHp0 = g.foes.filter((f) => f.alive).reduce((s, f) => s + f.hp, 0);
    for (let t = 0; t < turns && g.mode === "play"; t++) {
      if (policy === "routine") {
        // The suspected dominant routine: strike at spear reach,
        // retreat to high ground, recover stamina, repeat.
        g.player.stance = "HOLD";
        act2(g, () => {
          if (g.player.stamina >= 2 && strikeStep(g)) return;
          if (highStep(g)) return;
          if (g.player.stamina < 6) return; // recover: wait (+5 stamina)
          if (chaseStep(g)) return;
        });
      } else if (policy === "hold") {
        g.player.stance = "HOLD";
        act2(g, () => { if (!strikeStep(g)) chaseStep(g); });
      } else if (policy === "guard") {
        g.player.stance = "GUARD";
        act2(g, () => { if (!strikeStep(g)) chaseStep(g); });
      } else if (policy === "fallback") {
        g.player.stance = t === 0 ? "FALL BACK" : "HOLD";
        act2(g, () => { if (t === 0 && highStep(g)) return; if (!strikeStep(g)) chaseStep(g); });
      } else if (policy === "burn") {
        g.player.stance = "HOLD";
        act2(g, () => {
          if (t === 0 && g.player.oil > 0) {
            const near = g.foes.filter((f) => f.alive).sort((a, b) => dist2(a, g.player) - dist2(b, g.player))[0];
            if (near) {
              const dx = near.x - g.player.x;
              const dy = near.y - g.player.y;
              g.player.facing = Math.abs(dx) >= Math.abs(dy) ? [Math.sign(dx) || 1, 0] : [0, Math.sign(dy) || 1];
              if (throwOil(g)) return;
            }
          }
          if (!strikeStep(g)) chaseStep(g);
        });
      }
    }
    const foeHp = g.foes.filter((f) => f.alive).reduce((s, f) => s + f.hp, 0);
    const score = (g.mode === "dead" ? -100 : 0) + g.player.hp * 2 + (foeHp0 - foeHp) * 1.5
      - (oil0 - g.player.oil) * 5 + g.player.stamina * 0.2;
    return {
      policy, score: Math.round(score * 10) / 10, hp: g.player.hp,
      dmgTaken: hp0 - g.player.hp, kills: g.kills - kills0,
      oilSpent: oil0 - g.player.oil, stamina: g.player.stamina,
      x: g.player.x, y: g.player.y, alive: g.foes.filter((f) => f.alive).length, mode: g.mode,
    };
  }
  const sampled = [];
  for (const seed of [6, 7, 8, 11, 13, 21]) {
    const g = createGame(seed);
    startRun(g);
    const seenRegions = new Set();
    let steps = 0;
    while (g.mode === "play" && steps < 3000 && sampled.length < 30) {
      autopilotTurn(g);
      steps++;
      if (!seenRegions.has(g.regionN) &&
          g.foes.some((f) => f.alive && dist2(f, g.player) <= 3)) {
        seenRegions.add(g.regionN);
        sampled.push({ seed, turn: g.turn, region: g.regionN, base: cloneGame2(g) });
      }
    }
  }
  ok(sampled.length >= 18, `routine test: ${sampled.length} ordinary encounters sampled by predetermined rule`);
  let routineWins = 0;
  const beatenBy = {};
  const totals = {};
  for (const s of sampled) {
    const results = ["routine", "hold", "guard", "fallback", "burn"].map((pol) => policyRollout(s.base, pol));
    const winner = [...results].sort((a, b) => b.score - a.score)[0];
    if (winner.policy === "routine") routineWins++;
    else beatenBy[winner.policy] = (beatenBy[winner.policy] || 0) + 1;
    for (const r of results) {
      totals[r.policy] = totals[r.policy] || { score: 0, dmg: 0, kills: 0, oil: 0 };
      totals[r.policy].score += r.score;
      totals[r.policy].dmg += r.dmgTaken;
      totals[r.policy].kills += r.kills;
      totals[r.policy].oil += r.oilSpent;
    }
    console.log(`  routine-test seed${s.seed} t${s.turn} R${s.region}: ` +
      results.map((r) => `${r.policy}=${r.score}(dmg${r.dmgTaken},k${r.kills},oil${r.oilSpent},st${r.stamina})`).join(" "));
  }
  console.log(`  routine wins ${routineWins}/${sampled.length}; beaten by ${JSON.stringify(beatenBy)}; totals ${JSON.stringify(totals)}`);
  ok(routineWins < sampled.length,
    `routine is not dominant: wins ${routineWins}/${sampled.length} sampled encounters`);
  ok(Object.keys(beatenBy).length >= 2,
    `routine is beaten by at least two different policies (${Object.keys(beatenBy).join(", ")})`);
  ok((beatenBy.burn || 0) >= 1,
    `BURN wins ordinary encounters in the benchmark (${beatenBy.burn || 0}/${sampled.length} — splash wall splits packs)`);
}


console.log("== 25. R5 depth: splash wall, rally, guard plan, log route, quest fate ==");
{
  const freshCover = () => { const g = createGame(7); applyShot(g, "cover", 7); return g; };
  // A. The splash wall splits the pack: 3 fire tiles, the leopard's
  // first hit delayed past its no-burn timing (hits in 4 unburned).
  {
    const g = freshCover();
    const leopard = g.foes.find((f) => f.kind === "leopard");
    ok(throwOil(g), "splash: throw lands east");
    eq(g.fires.size, 3, "splash: oil spreads 3 tiles wide (a wall, not a point)");
    ok([...g.fires.keys()].every((k) => k.startsWith(`${g.player.x + 2},`)),
      "splash: wall stands across the east approach");
    let leopardHitTurn = null;
    const hp0 = g.player.hp;
    for (let t = 2; t <= 7 && leopardHitTurn === null; t++) {
      const before = g.player.hp;
      waitTurn(g);
      if (g.log.some((l) => l.includes("leopard hits you"))) leopardHitTurn = t;
    }
    ok(leopardHitTurn === null || leopardHitTurn >= 6,
      `splash: leopard detours around the wall, first hit turn ${leopardHitTurn} (unburned: 4)`);
    ok(!leopard.alive || leopard.hp === 10, "splash: leopard was delayed, not burned — geometry, not damage");
  }
  // B. Rally: striking the east hound into the leopard buys turns, not
  // removal — it rallies and is back hitting on the panel's turn 7.
  // (Player healed in the clone so the forecast can run to its hit.)
  {
    const g = freshCover();
    const east = g.foes.find((f) => f.kind === "hound" && f.x === g.player.x + 2);
    movePlayer(g, 1, 0); // STRIKE: 8 dmg, it flees toward the leopard
    eq(east.hp, 2, "rally: east hound struck to 2 HP");
    g.player.hp = 30;
    let rallyTurn = null;
    let hitTurn = null;
    for (let t = 2; t <= 8; t++) {
      waitTurn(g);
      if (east.rallied && rallyTurn === null) rallyTurn = t;
      if (hitTurn === null && g.log.some((l) => l.includes("hound hits you"))) hitTurn = t;
    }
    ok(east.rallied, `rally: hound that fled into its pack rallies (turn ${rallyTurn}) and will not flee again`);
    eq(hitTurn, 7, "rally: rallied hound back hitting on turn 7, as the panel prices");
    const west = g.foes.find((f) => f.kind === "hound" && f.x < g.player.x);
    ok(!west.rallied, "rally: the west hound fled alone and never rallied");
  }
  // C. The GUARD plan executed: braced strike, then finish it in reach
  // before it hits; the leopard closes into the gap.
  {
    const g = freshCover();
    const east = g.foes.find((f) => f.kind === "hound" && f.x === g.player.x + 2);
    const leopard = g.foes.find((f) => f.kind === "leopard");
    g.player.stance = "GUARD";
    movePlayer(g, 1, 0);
    eq(g.player.hp, 12, "guard plan: crow lands 1 not 2 (HP 13→12)");
    movePlayer(g, 1, 0); // next 6-dmg strike kills the 4 HP hound
    ok(!east.alive, "guard plan: second braced strike kills it before it ever hits");
    eq(g.player.hp, 12, "guard plan: no hound hit, crow on cooldown (HP stays 12)");
    ok(Math.abs(leopard.x - g.player.x) + Math.abs(leopard.y - g.player.y) <= 2,
      "guard plan: the leopard closes into the gap, as priced");
  }
  // D. Return routes executed: direct landing is a trap to wait on;
  // the log detour lands far from the brigand and recovers safely.
  {
    const g = createGame(7); applyShot(g, "return", 7);
    const info = crossingInfo({
      region: g.region, player: g.player, foes: g.foes,
      hasGear: (id) => g.player.gear.has(id), quest: g.quest,
      questDone: g.questDone, clueFound: g.clueFound,
    });
    eq(info.detour.steps, 12, "log route: 12 steps priced from real paths");
    eq(info.detour.foeDist, 13, "log route: lands 13 from the brigand");
    eq(info.waitHitIn, 4, "direct route: waiting at the landing = brigand hit in 4");
    for (let i = 0; i < 4; i++) movePlayer(g, 0, 1);
    let hitWait = null;
    for (let t = 1; t <= 6 && hitWait === null; t++) {
      waitTurn(g);
      if (g.log.some((l) => l.includes("brigand hits you"))) hitWait = t;
    }
    eq(hitWait, 4, "direct route executed: brigand hits on the 4th wait, as priced");
  }
  {
    const g = createGame(7); applyShot(g, "return", 7);
    const info = crossingInfo({
      region: g.region, player: g.player, foes: g.foes,
      hasGear: (id) => g.player.gear.has(id), quest: g.quest,
      questDone: g.questDone, clueFound: g.clueFound,
    });
    eatRations(g); // the detour's price: the ration, spent on the road
    let guard = 0;
    while (!(g.player.x === info.detour.landing.x && g.player.y === info.detour.landing.y) && guard++ < 40) {
      const target = (g.player.x === info.detour.x && g.player.y >= 12)
        ? info.detour.landing : { x: info.detour.x, y: 12 };
      const path = findPath(g.region, g.player.x, g.player.y, target.x, target.y);
      if (!path || !path.length) break;
      const t0 = g.turn;
      movePlayer(g, Math.sign(path[0].x - g.player.x), Math.sign(path[0].y - g.player.y));
      if (g.turn === t0) waitTurn(g);
    }
    eq(g.player.y, info.detour.landing.y, "log route executed: lands on the south bank via the pine");
    const brigand = g.foes.find((f) => f.kind === "brigand");
    ok(Math.abs(brigand.x - g.player.x) + Math.abs(brigand.y - g.player.y) >= 10,
      "log route executed: brigand far away at landing");
    const hpLand = g.player.hp;
    for (let i = 0; i < 3; i++) waitTurn(g);
    eq(g.player.hp, hpLand, "log route executed: three recovery waits, no hit — the safe bank is real");
    ok(g.player.stamina >= 15, `log route executed: stamina recovered to ${g.player.stamina} for the charm walk`);
  }
  // E. Quest status verbs + death fate, rendered.
  {
    const g = createGame(7); applyShot(g, "return", 7);
    const held = crossingInfo({
      region: g.region, player: g.player, foes: g.foes,
      hasGear: (id) => id === "charm" || g.player.gear.has(id), quest: g.quest,
      questDone: false, clueFound: true,
    });
    ok(held.questLine.includes("Warding Charm in pack ✓"),
      "quest status: gear held reads as done, curse still to break");
    const calls = [];
    const ctx = {
      fillStyle: "", strokeStyle: "", font: "", textAlign: "", textBaseline: "",
      globalAlpha: 1, lineWidth: 1,
      fillRect() {}, strokeRect() {}, beginPath() {}, moveTo() {}, lineTo() {}, stroke() {}, arc() {}, fill() {},
      measureText(t) { return { width: String(t).length * 8 }; },
      fillText(t, x, y) { calls.push({ text: String(t), x, y, fillStyle: ctx.fillStyle, font: ctx.font }); },
    };
    const end = createGame(7); applyShot(end, "end", 7);
    end.options = currentOptions(end);
    render(ctx, end);
    const endText = calls.map((c) => c.text).join("\n");
    ok(endText.includes("The curse outlived you; the Warding Charm was never found."),
      "death frame: the quest's fate closes the chain");
  }
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
