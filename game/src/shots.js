// shots.js — deterministic screenshot scenes (?shot=cover|quest|return|end).
// One job: put the game in an exact, screenshot-ready state using only
// the game's own code paths (loadRegion, setPlayerPos, debugEnd). The
// seed never changes the shot's story — only the mountain's details.
import { loadRegion, setPlayerPos, debugEnd, exploreRegion, movePlayer } from "./game.js";
import { tileAt, isWalkableTile } from "./world.js";

function nearestOpen(game, x, y) {
  for (let r = 0; r <= 6; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        const nx = x + dx;
        const ny = y + dy;
        const ch = tileAt(game.region, nx, ny);
        if (isWalkableTile(ch) || ch === "=" || ch === "~" || ch === "," || ch === "T") {
          if (game.foes.some((f) => f.alive && f.x === nx && f.y === ny)) continue;
          return { x: nx, y: ny };
        }
      }
    }
  }
  return { x, y };
}

function armPlayer(game, gearIds, extra = {}) {
  for (const id of gearIds) game.player.gear.add(id);
  Object.assign(game.player, extra);
}

export function applyShot(game, shot, seed = 7) {
  game.bigChoice = false;
  game.returnMode = false;
  game.banner = "";
  if (shot === "cover") {
    // Mid-run, region 4 (Icefall): @ on the frozen bridge chokepoint,
    // two hounds closing, a crow harrying — three ways out, numbers shown.
    game.mode = "play";
    loadRegion(game, 4);
    const b = game.region.bridge;
    const by = Math.floor((b.y0 + b.y1) / 2);
    // Stand at the crossing itself (bridge column x road row): east and
    // west are open road, so the burn target two tiles east is real
    // ground, not a wall. Among the bridge tiles, take the one with the
    // most open ground in view and no high ground adjacent — FALL BACK's
    // +2 must be earned by moving, not handed to the player for free.
    let bestSpot = { x: b.x, y: by, open: -1 };
    for (let y = b.y0; y <= b.y1; y++) {
      // The big choice panel starts at map row 14: @ and the foes must
      // stand at row 13 or above, or the panel hides the fight.
      if (y > 13) continue;
      const ch = tileAt(game.region, b.x, y);
      if (ch !== "=" && ch !== ".") continue;
      const target = tileAt(game.region, b.x + 2, y);
      if (target !== "=" && target !== "." && target !== "~" && target !== ",") continue;
      let open = 0;
      let highNear = false;
      for (let yy = y - 9; yy <= y + 9; yy++) {
        for (let xx = b.x - 9; xx <= b.x + 9; xx++) {
          if (xx < 0 || yy < 0 || xx >= 64 || yy >= 28) continue;
          if (Math.abs(xx - b.x) + Math.abs(yy - y) > 11) continue;
          const t = tileAt(game.region, xx, yy);
          if (t !== "#") open++;
          if (Math.abs(xx - b.x) + Math.abs(yy - y) === 1 && t === "^") highNear = true;
        }
      }
      if (!highNear && open > bestSpot.open) bestSpot = { x: b.x, y, open };
    }
    if (bestSpot.open < 0) {
      // No bridge tile is free of high ground: clear the ^ tiles next
      // to the crossing so FALL BACK's +2 is earned, not handed over.
      bestSpot = { x: b.x, y: by, open: 0 };
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        if (tileAt(game.region, b.x + dx, by + dy) === "^") game.region.tiles[by + dy][b.x + dx] = ".";
      }
    }
    setPlayerPos(game, bestSpot.x, bestSpot.y);
    const py = bestSpot.y;
    const px = bestSpot.x;
    // Mid-run: the climber has scouted this region on the way in, so the
    // map renders full — bright in FOV, dimmed memory outside it.
    exploreRegion(game);
    // Hurt mid-run (13 HP): at full health preserving oil would look
    // free. At 13 HP with a pack closing, every option costs something
    // the judge can see.
    armPlayer(game, ["rope", "spear", "shield", "crampons", "boots", "charm", "pick"], {
      hp: 13, stamina: 12, torchFuel: 62, oil: 2, rations: 2, herbs: 2,
    });
    // The pick east of the bridge is already in the climber's pack —
    // otherwise its glyph sits under the leopard and hides the foe.
    for (const it of game.region.items) if (it.id === "pick") it.taken = true;
    game.turn = 46; // the staged attack below spends turn 47
    game.kills = 5;
    game.clueFound = true;
    game.regionsVisited = new Set([1, 2, 3, 4]);
    game.visitedOrder = [1, 2, 3, 4];
    // Stage the encounter on the bridge, in full view, then play one
    // real turn of it. The west hound is inside spear reach behind the
    // climber; the east hound and a leopard close along the east road;
    // the crow harries from the north-east. The climber STRIKES the
    // west hound through the real turn engine — the log's last lines
    // are that hit and its consequence (the west hound flees), while
    // the east hound steps onto the exact tile the oil would burn,
    // the leopard closes behind it, and the crow moves into shooting
    // range. The frame's decision is the next turn: strike the east
    // hound (8 dmg, it flees), fall back to the ^ (crow shoots on the
    // way, then 10 dmg), or spend 1 of 2 oil and set the east hound
    // alight where it stands. T aim (free) turns the throw east.
    const hounds = game.foes.filter((f) => f.kind === "hound");
    const leopard = game.foes.find((f) => f.kind === "leopard");
    const crow = game.foes.find((f) => f.kind === "crow");
    const spots = [
      nearestOpen(game, px - 2, py),     // west hound: spear reach, struck
      nearestOpen(game, px + 3, py),     // east hound: closes onto burn tile
      nearestOpen(game, px + 5, py),     // leopard: closes behind it
      nearestOpen(game, px + 1, py - 3), // crow: steps into shooting range
    ];
    if (hounds[0]) { hounds[0].x = spots[0].x; hounds[0].y = spots[0].y; }
    if (hounds[1]) { hounds[1].x = spots[1].x; hounds[1].y = spots[1].y; }
    if (leopard) { leopard.x = spots[2].x; leopard.y = spots[2].y; }
    if (crow) { crow.x = spots[3].x; crow.y = spots[3].y; }
    game.log = [
      "REGION 4/9 — Icefall. The frozen bridge is the only way on.",
      "CAIRN (region 3): the curse waits in region 7 — bring the charm.",
      "Hounds both ways, leopard behind the east hound, crow NE. HP 13.",
    ];
    movePlayer(game, -1, 0); // spear reach 2 west: the hit the log records
    game.player.facing = [1, 0]; // T aim x2 (free): throw pointed east
    game.bigChoice = true;
    return true;
  }
  if (shot === "quest") {
    // The whole pass at a glance: 9 regions, quest, true clue, gear table.
    game.mode = "questmap";
    loadRegion(game, 4);
    game.regionsVisited = new Set([1, 2, 3, 4]);
    game.visitedOrder = [1, 2, 3, 4];
    game.clueFound = true;
    game.turn = 47;
    return true;
  }
  if (shot === "return") {
    // The way back through region 5: the bridge you crossed is gone.
    game.mode = "play";
    loadRegion(game, 5);
    loadRegion(game, 5); // second entry: the pass has changed
    const b = game.region.bridge;
    const by = Math.floor((b.y0 + b.y1) / 2);
    // Stand ON the north road, one tile from the ruined crossing: @
    // looks straight down the ghost of the bridge at the chasm, and the
    // rope decision is the next thing the player must make. (The
    // before/after panel now sits low on the frame, so nothing here is
    // hidden behind it.)
    const spot = nearestOpen(game, b.x, by - 2);
    setPlayerPos(game, spot.x, spot.y);
    // The way back: the whole pass is remembered, dimmed — including the
    // collapsed bridge, which memory shows in its CURRENT (gone) state.
    exploreRegion(game);
    // Tired, one ration left, quest gear (the Warding Charm) on the
    // south bank: crossing now lands exhausted beside the brigand;
    // eating first spends the last ration while the north hound
    // closes; turning back abandons the charm the curse needs.
    armPlayer(game, ["rope", "spear", "shield", "crampons"], {
      hp: 14, stamina: 8, torchFuel: 40, oil: 1, rations: 1, herbs: 1,
    });
    game.turn = 88;
    game.kills = 9;
    game.clueFound = true;
    game.regionsVisited = new Set([1, 2, 3, 4, 5, 6]);
    game.visitedOrder = [1, 2, 3, 4, 5, 6];
    game.player.facing = [0, 1]; // south, across the chasm where the bridge was
    // The region's own foes, staged where the decision can see them:
    // the hound closing along the north road behind the climber (so
    // waiting here is not safe), the brigand holding the south bank
    // east of the landing (so crossing is not free either).
    const hound = game.foes.find((f) => f.kind === "hound");
    const brigand = game.foes.find((f) => f.kind === "brigand");
    const hSpot = nearestOpen(game, spot.x - 5, spot.y);
    const bSpot = nearestOpen(game, b.x + 5, b.y1 + 1);
    if (hound) { hound.x = hSpot.x; hound.y = hSpot.y; }
    if (brigand) { brigand.x = bSpot.x; brigand.y = bSpot.y; }
    game.log = [
      "REGION 5/9 — Chasm Bridge. Back for the Warding Charm.",
      "THE BRIDGE HAS COLLAPSED — rope at the posts, or the pine log west.",
      "A hound closes on the north road; a brigand holds the south bank.",
    ];
    game.returnMode = true;
    return true;
  }
  if (shot === "end") {
    // Death ends the run: outcome, stats, score, credits.
    game.mode = "play";
    loadRegion(game, 5);
    setPlayerPos(game, game.region.entry.x, game.region.entry.y);
    // The remembered pass shows dimmed behind the death overlay.
    exploreRegion(game);
    armPlayer(game, ["rope", "spear", "shield", "crampons", "boots"], {
      hp: 0, stamina: 6, torchFuel: 12, oil: 0, rations: 0, herbs: 0,
    });
    game.turn = 132;
    game.kills = 11;
    game.clueFound = true;
    game.questDone = false;
    game.regionsVisited = new Set([1, 2, 3, 4, 5]);
    game.visitedOrder = [1, 2, 3, 4, 5];
    debugEnd(game, "Slain by the Pass Hound on the Chasm Bridge");
    return true;
  }
  return false;
}
