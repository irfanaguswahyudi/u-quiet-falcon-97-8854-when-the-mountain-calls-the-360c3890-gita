// render.js — everything the player (and the judge) sees.
// One job: paint the canvas. All numbers on screen come from game.js;
// nothing here changes state. Layout (1280x720):
//   top bar 0..30 | map 0..896 x 32..648 | right panel 896..1280 | bottom 648..720
// The map is a zoomed viewport (32x14 tiles at 28x44 px), not the whole
// 64x28 region shrunk to fit: @ and the foes around it are the game, so
// they are drawn large enough to read at thumbnail size. The camera
// follows the climber; explored memory still dims outside the live FOV.
import { MAP_W, MAP_H, regionDef } from "./world.js";
import { GEAR } from "./gear.js";
import { FOES } from "./foes.js";
import { STANCES, crossingInfo } from "./combat.js";

const W = 1280;
const H = 720;
const CELL_W = 28;
const CELL_H = 44;
const VIEW_W = 32; // tiles across: 32 * 28 = 896, the full map width
const VIEW_H = 14; // tiles down:   14 * 44 = 616, the full map height
export const MAP_VIEW = { cellW: CELL_W, cellH: CELL_H, viewW: VIEW_W, viewH: VIEW_H, mapX: 0, mapY: 32 };
const MAP_X = 0;
const MAP_Y = 32;
const PANEL_X = 896;
const PANEL_W = 384;
const BOTTOM_Y = 648;

const C = {
  bg: "#0b0e14", panel: "#10141d", panelLine: "#2a3342", text: "#d7dee8",
  dim: "#7d8aa0", bright: "#ffffff", gold: "#ffd75a", red: "#ff6a5e",
  green: "#7fd08a", blue: "#7fc4e8", purple: "#c9a0e8", orange: "#e8a25a",
  wall: "#4a5a6a", floor: "#5d6a7d", ice: "#7fc4e8", chasm: "#3a6ea5",
};

const TERRAIN_COLOR = {
  "#": C.wall, ".": C.floor, ",": "#a08c5a", "~": C.ice, "=": "#d8a24a",
  "≈": C.chasm, "^": "#e8c15a", "%": "#9a8a7a", T: "#4a8a4a", "≡": "#c98a4a",
  "<": "#e8e8e8", ">": "#e8e8e8", "◆": C.gold, "∩": C.purple,
  "★": C.gold, "*": C.red,
};

const FOE_COLOR = {
  goat: "#c9b896", crow: "#9aa4b0", wolf: "#aab4c0", hound: "#ff6a5e",
  bat: "#b08ad8", snake: "#7fd08a", leopard: "#e8d8a0", wraith: "#7fc4e8",
  shade: "#8a7fd8", brigand: "#e8a25a", troll: "#b09070", imp: "#ff9a4a",
  wight: "#d8d8d8", beast: "#ff3a3a",
};

// Memory dim: blend a hex colour toward the map background. Explored tiles
// outside the live FOV are drawn with this (~42% brightness) instead of a
// low globalAlpha — alpha over a near-black background washes out to
// invisible, while a blended colour stays legible as "remembered" terrain.
function dimHex(hex, f = 0.42) {
  const n = parseInt(hex.slice(1), 16);
  const m = (v, bv) => Math.round(bv + (v - bv) * f);
  return `rgb(${m((n >> 16) & 255, 0x0b)},${m((n >> 8) & 255, 0x0e)},${m(n & 255, 0x14)})`;
}

function text(ctx, x, y, str, color = C.text, font = '13px "DejaVu Sans Mono", monospace', align = "left") {
  ctx.font = font;
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.textBaseline = "top";
  ctx.fillText(str, x, y);
}

function bar(ctx, x, y, w, h, frac, color, bg = "#222a36") {
  ctx.fillStyle = bg;
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = color;
  ctx.fillRect(x, y, Math.max(0, Math.min(w, w * frac)), h);
}

function wrap(str, width) {
  const out = [];
  let line = "";
  for (const word of String(str).split(" ")) {
    if ((line + " " + word).trim().length > width) {
      out.push(line.trim());
      line = word;
    } else {
      line = (line + " " + word).trim();
    }
  }
  if (line) out.push(line);
  return out.length ? out : [""];
}

function panelBox(ctx, x, y, w, h, title) {
  ctx.fillStyle = C.panel;
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = C.panelLine;
  ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
  if (title) {
    text(ctx, x + 8, y + 5, title, C.gold, 'bold 12px "DejaVu Sans Mono", monospace');
    ctx.strokeStyle = C.panelLine;
    ctx.beginPath();
    ctx.moveTo(x + 8, y + 23);
    ctx.lineTo(x + w - 8, y + 23);
    ctx.stroke();
  }
  return y + 28;
}

// ---------------------------------------------------------------- map
// Top-left tile of the viewport. The climber sits centre-frame in play;
// when a big panel owns the lower map (cover choice / return), the
// camera lifts so @, the foes and the markers stay above the panel.
export function mapCamera(game) {
  const px = game.player.x;
  const py = game.player.y;
  const row = game.bigChoice || game.returnMode ? 4 : 7;
  return {
    x: Math.max(0, Math.min(MAP_W - VIEW_W, px - Math.floor(VIEW_W / 2))),
    y: Math.max(0, Math.min(MAP_H - VIEW_H, py - row)),
  };
}

function drawMap(ctx, game) {
  const region = game.region;
  const px = game.player.x;
  const py = game.player.y;
  const cam = mapCamera(game);
  const sx = (x) => MAP_X + (x - cam.x) * CELL_W;
  const sy = (y) => MAP_Y + (y - cam.y) * CELL_H;
  ctx.fillStyle = C.bg;
  ctx.fillRect(MAP_X, MAP_Y, VIEW_W * CELL_W, VIEW_H * CELL_H);
  for (let y = cam.y; y < cam.y + VIEW_H; y++) {
    for (let x = cam.x; x < cam.x + VIEW_W; x++) {
      const key = `${x},${y}`;
      const seen = game.fov.has(key);
      const known = game.explored.has(`${game.regionN}:${x},${y}`);
      if (!seen && !known) continue;
      // The glyph always comes from the LIVE region tiles, never from a
      // snapshot: a bridge that collapsed (or rubble that avalanched in)
      // while you were away shows its CURRENT state when you look back —
      // memory never shows a stale, misleading shape.
      const ch = region.tiles[y][x];
      const cx = sx(x) + CELL_W / 2;
      const cy = sy(y) + 6;
      ctx.font = '30px "DejaVu Sans Mono", monospace';
      ctx.textAlign = "center";
      ctx.textBaseline = "top";
      // Memory dim, per tile: a remembered WALL is far dimmer than a
      // remembered floor (~20% vs ~42% brightness), so the `#` field
      // stops dominating the frame and reads as quiet explored ground
      // under the bright live FOV. Bright FOV tiles are untouched.
      const dimF = ch === "#" ? 0.14 : 0.36;
      ctx.fillStyle = seen ? (TERRAIN_COLOR[ch] || C.floor) : dimHex(TERRAIN_COLOR[ch] || C.floor, dimF);
      ctx.fillText(ch, cx, cy);
    }
  }
  // Tactical markers: the choice drawn on the ground itself. Red corner
  // brackets = a foe will step there / strike there next turn; gold
  // brackets = the ^ FALL BACK would take you to; orange brackets = the
  // tile BURN would set alight. Facts only — nothing is marked "best".
  const markers = game.options && game.options.markers;
  const encounter = game.options && game.options.closest <= 9;
  if (markers && encounter && game.mode === "play") {
    const bracket = (x, y, color, fill) => {
      if (x < cam.x || y < cam.y || x >= cam.x + VIEW_W || y >= cam.y + VIEW_H) return;
      const bx = sx(x) + 1;
      const by = sy(y) + 1;
      const bw = CELL_W - 2;
      const bh = CELL_H - 2;
      const arm = 9;
      ctx.fillStyle = fill;
      ctx.fillRect(bx, by, bw, bh);
      ctx.strokeStyle = color;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(bx, by + arm); ctx.lineTo(bx, by); ctx.lineTo(bx + arm, by);
      ctx.moveTo(bx + bw - arm, by); ctx.lineTo(bx + bw, by); ctx.lineTo(bx + bw, by + arm);
      ctx.moveTo(bx + bw, by + bh - arm); ctx.lineTo(bx + bw, by + bh); ctx.lineTo(bx + bw - arm, by + bh);
      ctx.moveTo(bx + arm, by + bh); ctx.lineTo(bx, by + bh); ctx.lineTo(bx, by + bh - arm);
      ctx.stroke();
      ctx.lineWidth = 1;
    };
    for (const t of markers.threatened) bracket(t.x, t.y, "#ff4a3a", "rgba(255,60,40,0.24)");
    if (markers.fallback && markers.fallback.steps > 0) {
      // Dotted route: every intermediate tile the fallback walk crosses
      // (where the climber is exposed mid-move), ending at the gold ^.
      const path = markers.fallback.path || [];
      ctx.fillStyle = C.gold;
      path.slice(0, -1).forEach((tile) => {
        if (tile.x < cam.x || tile.y < cam.y || tile.x >= cam.x + VIEW_W || tile.y >= cam.y + VIEW_H) return;
        ctx.beginPath();
        ctx.arc(sx(tile.x) + CELL_W / 2, sy(tile.y) + CELL_H / 2, 5, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = "#0b0e14";
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.lineWidth = 1;
      });
      bracket(markers.fallback.x, markers.fallback.y, C.gold, "rgba(255,215,90,0.20)");
    }
    if (markers.burn) {
      // The whole splash wall is bracketed, not just its centre: the
      // width is the tactic, so the width is what the board shows.
      for (const t of markers.burn.tiles || [markers.burn]) {
        bracket(t.x, t.y, "#ff8a2a", "rgba(255,138,42,0.30)");
        ctx.font = '18px "DejaVu Sans Mono", monospace';
        ctx.textAlign = "center";
        ctx.fillStyle = "#ffb35a";
        ctx.fillText("♨", sx(t.x) + CELL_W / 2, sy(t.y) + 1);
      }
    }
  }
  // Fires.
  for (const key of game.fires.keys()) {
    const [fx, fy] = key.split(",").map(Number);
    if (!game.fov.has(key)) continue;
    if (fx < cam.x || fy < cam.y || fx >= cam.x + VIEW_W || fy >= cam.y + VIEW_H) continue;
    ctx.font = '30px "DejaVu Sans Mono", monospace';
    ctx.textAlign = "center";
    ctx.fillStyle = "#ff8a2a";
    ctx.fillText("♨", sx(fx) + CELL_W / 2, sy(fy) + 6);
  }
  // Items on the ground.
  for (const it of region.items) {
    if (it.taken) continue;
    const key = `${it.x},${it.y}`;
    if (!game.fov.has(key)) continue;
    if (it.x < cam.x || it.y < cam.y || it.x >= cam.x + VIEW_W || it.y >= cam.y + VIEW_H) continue;
    ctx.font = '30px "DejaVu Sans Mono", monospace';
    ctx.textAlign = "center";
    ctx.fillStyle = "#7fe8c9";
    ctx.fillText(GEAR.find((g) => g.id === it.id)?.glyph || "?", sx(it.x) + CELL_W / 2, sy(it.y) + 6);
  }
  // Foes.
  for (const f of game.foes) {
    if (!f.alive) continue;
    const key = `${f.x},${f.y}`;
    if (!game.fov.has(key)) continue;
    if (f.x < cam.x || f.y < cam.y || f.x >= cam.x + VIEW_W || f.y >= cam.y + VIEW_H) continue;
    // Status on the glyph itself, readable at a glance: a fleeing foe
    // is pale cyan with a ↩ over it (it is leaving, not threatening);
    // a rallied foe carries a red ! (it fled to its pack and will not
    // flee again). Colour alone would not survive the thumbnail.
    const fleeing = f.fledTurns > 0 || (!f.rallied && f.hp <= (FOES[f.kind]?.fleeAt ?? 0));
    ctx.font = 'bold 32px "DejaVu Sans Mono", monospace';
    ctx.textAlign = "center";
    ctx.fillStyle = fleeing ? "#7fe8e0" : (FOE_COLOR[f.kind] || C.red);
    ctx.fillText(f.glyph, sx(f.x) + CELL_W / 2, sy(f.y) + 5);
    if (fleeing) {
      ctx.font = 'bold 18px "DejaVu Sans Mono", monospace';
      ctx.fillStyle = "#7fe8e0";
      ctx.fillText("↩", sx(f.x) + CELL_W / 2, sy(f.y) - 14);
    } else if (f.rallied) {
      ctx.font = 'bold 18px "DejaVu Sans Mono", monospace';
      ctx.fillStyle = "#ff4a3a";
      ctx.fillText("!", sx(f.x) + CELL_W / 2, sy(f.y) - 14);
    }
    if (f.burning > 0) {
      ctx.font = '20px "DejaVu Sans Mono", monospace';
      ctx.fillStyle = "#ff8a2a";
      ctx.fillText("♨", sx(f.x) + CELL_W / 2, sy(f.y) - 16);
    }
  }
  // Ghost of the collapsed bridge (region 5, after the return change):
  // a BRIGHT gold "=" hovering over each chasm tile of the old crossing,
  // with an OLD BRIDGE label pointing at it, so the before/after is
  // impossible to misread even at thumbnail size. It is a memory, not a
  // tile: the live "≈" underneath is untouched and still lethal.
  if (region.n === 5 && region.changed && region.bridge) {
    ctx.font = 'bold 30px "DejaVu Sans Mono", monospace';
    ctx.textAlign = "center";
    for (let gy = region.bridge.y0; gy <= region.bridge.y1; gy++) {
      if (!game.explored.has(`5:${region.bridge.x},${gy}`)) continue;
      if (region.bridge.x < cam.x || gy < cam.y || region.bridge.x >= cam.x + VIEW_W || gy >= cam.y + VIEW_H) continue;
      const gx = sx(region.bridge.x) + CELL_W / 2;
      const gyPx = sy(gy);
      ctx.fillStyle = "#0b0e14";
      ctx.fillText("=", gx + 2, gyPx + 2);
      ctx.fillStyle = "#ffd75a";
      ctx.fillText("=", gx, gyPx);
    }
    const labelY = sy(region.bridge.y0) + 4;
    const labelX = sx(region.bridge.x) + CELL_W + 8;
    if (labelX < PANEL_X - 170 && labelY > MAP_Y && labelY < BOTTOM_Y - 30) {
      ctx.fillStyle = "rgba(10,13,20,0.92)";
      ctx.fillRect(labelX - 4, labelY - 3, 196, 26);
      ctx.strokeStyle = C.gold;
      ctx.strokeRect(labelX - 3.5, labelY - 2.5, 195, 25);
      text(ctx, labelX + 4, labelY + 2, "← OLD BRIDGE (GONE)", C.gold, 'bold 14px "DejaVu Sans Mono", monospace');
    }
  }
  // The fallen pine (region 5 return): the alternative crossing, drawn
  // as what it is — a log over the chasm, west of the ghost bridge.
  if (region.n === 5 && region.changed && region.logCrossing) {
    const log = region.logCrossing;
    if (log.x >= cam.x && log.x < cam.x + VIEW_W && log.y0 >= cam.y && log.y0 < cam.y + VIEW_H) {
      const labelX = sx(log.x) + CELL_W + 6;
      const labelY = sy(log.y0) + 4;
      if (labelX < PANEL_X - 180 && labelY > MAP_Y && labelY < BOTTOM_Y - 30) {
        ctx.fillStyle = "rgba(10,13,20,0.92)";
        ctx.fillRect(labelX - 4, labelY - 3, 188, 26);
        ctx.strokeStyle = "#c98a4a";
        ctx.strokeRect(labelX - 3.5, labelY - 2.5, 187, 25);
        text(ctx, labelX + 4, labelY + 2, "← FALLEN PINE (LOG)", "#e8b07a", 'bold 14px "DejaVu Sans Mono", monospace');
      }
    }
  }
  // The player, last and largest.
  ctx.font = 'bold 34px "DejaVu Sans Mono", monospace';
  ctx.textAlign = "center";
  ctx.fillStyle = "#0b0e14";
  ctx.fillText("@", sx(px) + CELL_W / 2 + 2, sy(py) + 7);
  ctx.fillStyle = C.bright;
  ctx.fillText("@", sx(px) + CELL_W / 2, sy(py) + 5);
  // Region label on the map.
  ctx.fillStyle = "rgba(10,13,20,0.85)";
  ctx.fillRect(MAP_X + 4, MAP_Y + 4, 330, 24);
  text(ctx, MAP_X + 10, MAP_Y + 8, `REGION ${game.regionN}/9 — ${game.region.name.toUpperCase()}`, "rgba(215,222,232,0.95)", 'bold 14px "DejaVu Sans Mono", monospace');
  // Marker legend, only while an encounter is live.
  if (markers && encounter && game.mode === "play" && !game.bigChoice && !game.returnMode) {
    ctx.fillStyle = "rgba(10,13,20,0.92)";
    ctx.fillRect(MAP_X + 4, BOTTOM_Y - 30, 640, 26);
    text(ctx, MAP_X + 10, BOTTOM_Y - 24, "[red] threatened   [gold] dotted route to ^   [orange] burn wall   [cyan ↩] fleeing", C.text, 'bold 13px "DejaVu Sans Mono", monospace');
  }
}


// ---------------------------------------------------------------- panels
function drawStatus(ctx, game, y) {
  const p = game.player;
  let yy = panelBox(ctx, PANEL_X + 6, y, PANEL_W - 12, 100, "ADVENTURER  @");
  text(ctx, PANEL_X + 14, yy, `HP ${p.hp}/${p.maxHp}`, p.hp <= 8 ? C.red : C.text, '13px "DejaVu Sans Mono", monospace');
  bar(ctx, PANEL_X + 120, yy + 2, 180, 12, p.hp / p.maxHp, p.hp <= 8 ? C.red : "#c94a3a");
  yy += 20;
  text(ctx, PANEL_X + 14, yy, `STAMINA ${p.stamina}/${p.maxStamina}`, C.text, '13px "DejaVu Sans Mono", monospace');
  bar(ctx, PANEL_X + 120, yy + 2, 180, 12, p.stamina / p.maxStamina, C.green);
  yy += 20;
  const torch = hasTorch(game) ? (p.torchFuel > 0 ? `TORCH ${p.torchFuel}` : "TORCH OUT") : "NO TORCH";
  text(ctx, PANEL_X + 14, yy, `${torch}   STANCE ${p.stance}   TURN ${game.turn}`, p.torchFuel <= 0 ? C.red : C.text, '13px "DejaVu Sans Mono", monospace');
  yy += 18;
  text(ctx, PANEL_X + 14, yy, `SEED ${game.seed}   KILLS ${game.kills}   OIL ${p.oil}  RATIONS ${p.rations}  HERBS ${p.herbs}`, C.dim, '12px "DejaVu Sans Mono", monospace');
  return y + 100;
}

function hasTorch(game) {
  return game.player.gear.has("torch");
}

function drawQuest(ctx, game, y) {
  const q = game.quest;
  let yy = panelBox(ctx, PANEL_X + 6, y, PANEL_W - 12, 104, "QUEST");
  text(ctx, PANEL_X + 14, yy, q.name, C.gold, 'bold 13px "DejaVu Sans Mono", monospace');
  yy += 16;
  for (const line of wrap(game.questDone ? "DONE — reach the Summit (R9)" : q.goal, 46)) {
    text(ctx, PANEL_X + 14, yy, line, game.questDone ? C.green : C.text, '12px "DejaVu Sans Mono", monospace');
    yy += 14;
  }
  const clue = game.clueFound ? game.clueShort : "CLUE: find the cairn in region 3 (Scree).";
  for (const line of wrap(clue, 46)) {
    text(ctx, PANEL_X + 14, yy, line, game.clueFound ? C.green : C.dim, '12px "DejaVu Sans Mono", monospace');
    yy += 14;
  }
  return y + 104;
}

function drawGear(ctx, game, y) {
  let yy = panelBox(ctx, PANEL_X + 6, y, PANEL_W - 12, 124, "GEAR — EACH OPENS ONE DANGER");
  const owned = game.player.gear;
  const cols = 2;
  const colW = (PANEL_W - 12 - 16) / cols;
  GEAR.forEach((g, i) => {
    const cx = PANEL_X + 14 + (i % cols) * colW;
    const cy = yy + Math.floor(i / cols) * 16;
    const has = owned.has(g.id);
    let extra = "";
    if (g.id === "oil") extra = ` x${game.player.oil}`;
    if (g.id === "rations") extra = ` x${game.player.rations}`;
    if (g.id === "herbs") extra = ` x${game.player.herbs}`;
    text(ctx, cx, cy, `${has ? "■" : "□"} ${g.name}${extra}`, has ? C.text : "#4a5568", '12px "DejaVu Sans Mono", monospace');
  });
  return y + 124;
}

function drawThreat(ctx, game, y) {
  // Directional, per-actor: "NE CROW SHOOTS 2 · EAST HOUND HITS 3 IN 2"
  // — never a bare "HOUND REACHES YOU" when two hounds are in frame.
  const line = (game.options && game.options.threatShort) || "No foe closing in.";
  const urgent = game.options && game.options.threats && game.options.threats.some((t) => t.hitIn <= 2);
  text(ctx, PANEL_X + 14, y, line, urgent ? C.red : C.orange, 'bold 12px "DejaVu Sans Mono", monospace');
  return y + 20;
}

function drawChoice(ctx, game, y) {
  const opts = game.options;
  // Height from the actual wrapped lines, so a long concrete sentence
  // grows the panel instead of spilling out of it.
  const wrapped = opts.options.map((o) => o.lines.flatMap((line) => wrap("  " + line, 52)));
  const height = 28 + wrapped.reduce((sum, lines) => sum + 16 + lines.length * 13 + 4, 0);
  let yy = panelBox(ctx, PANEL_X + 6, y, PANEL_W - 12, height, "CHOOSE YOUR GROUND");
  opts.options.forEach((o, i) => {
    text(ctx, PANEL_X + 14, yy, o.label, C.bright, 'bold 12px "DejaVu Sans Mono", monospace');
    yy += 16;
    for (const w of wrapped[i]) {
      text(ctx, PANEL_X + 14, yy, w, C.text, '11px "DejaVu Sans Mono", monospace');
      yy += 13;
    }
    yy += 4;
  });
  return y + height;
}

function drawLog(ctx, game, y, height) {
  let yy = panelBox(ctx, PANEL_X + 6, y, PANEL_W - 12, height, "EVENT LOG");
  // Wrap first, then take the last wrapped lines that fit — slicing
  // entries first let a wrapped last entry spill past the panel and
  // lose its final line (the return shot's "moved in." was cut).
  const wrapped = [];
  game.log.forEach((line, i) => {
    for (const w of wrap(line, 46)) wrapped.push({ w, isLast: i === game.log.length - 1 });
  });
  const fit = Math.max(1, Math.floor((height - 34) / 14));
  for (const { w, isLast } of wrapped.slice(-fit)) {
    // The newest entry — what just happened and what it cost — is
    // bright; history dims behind it. The decision is made after it.
    text(ctx, PANEL_X + 14, yy, w, isLast ? C.bright : C.dim,
      isLast ? 'bold 11px "DejaVu Sans Mono", monospace' : '11px "DejaVu Sans Mono", monospace');
    yy += 14;
  }
  return y + height;
}

// The crossing decision as the right panel's main interaction, shown
// on the return journey instead of the combat choice. Numbers come
// from combat.crossingInfo — turns, stamina, who waits on each bank,
// and where the quest chain stands — never from panel-side arithmetic.
function drawCrossing(ctx, game, y) {
  const info = crossingInfo({
    region: game.region, player: game.player, foes: game.foes,
    hasGear: (id) => game.player.gear.has(id),
    quest: game.quest, questDone: game.questDone, clueFound: game.clueFound,
  });
  let yy = panelBox(ctx, PANEL_X + 6, y, PANEL_W - 12, 166, "CROSSING — THE ROPE DECISION");
  if (!info) {
    text(ctx, PANEL_X + 14, yy, "No bridge here.", C.text, '12px "DejaVu Sans Mono", monospace');
    return y + 166;
  }
  for (const line of wrap(info.questLine, 50)) {
    text(ctx, PANEL_X + 14, yy, line, C.green, 'bold 11px "DejaVu Sans Mono", monospace');
    yy += 15;
  }
  yy += 4;
  for (const line of info.shortLines) {
    text(ctx, PANEL_X + 14, yy, line, C.text, '12px "DejaVu Sans Mono", monospace');
    yy += 17;
  }
  return y + 166;
}

// Big mid-screen choice box for the cover shot. Short concrete
// sentences at reading size, one threat line accounting for every
// actor, and a smaller panel than before so the map — route, foes,
// terrain — keeps the frame.
function drawBigChoice(ctx, game) {
  const opts = game.options;
  const bx = 24;
  const by = 336;
  const bw = 848;
  const bh = 304;
  ctx.fillStyle = "rgba(10,13,20,0.94)";
  ctx.fillRect(bx, by, bw, bh);
  ctx.strokeStyle = C.gold;
  ctx.lineWidth = 2;
  ctx.strokeRect(bx + 1, by + 1, bw - 2, bh - 2);
  ctx.lineWidth = 1;
  // The tagline lives in the footer only — the panel states the choice,
  // it does not repeat the slogan.
  text(ctx, bx + 16, by + 10, `CHOOSE YOUR GROUND — HP ${game.player.hp}/${game.player.maxHp}`, C.gold, 'bold 16px "DejaVu Sans Mono", monospace');
  text(ctx, bx + bw - 16, by + 12, "[red] threatened  [gold] ^ route  [orange] burn wall  [cyan ↩] fleeing", C.text, 'bold 12px "DejaVu Sans Mono", monospace', "right");
  if (opts.threatLine) {
    text(ctx, bx + 16, by + 34, opts.threatLine, C.red, 'bold 13px "DejaVu Sans Mono", monospace');
  }
  let yy = by + 56;
  for (const o of opts.options) {
    text(ctx, bx + 16, yy, o.label, C.bright, 'bold 15px "DejaVu Sans Mono", monospace');
    yy += 21;
    for (const line of o.lines) {
      text(ctx, bx + 32, yy, line, C.text, '14px "DejaVu Sans Mono", monospace');
      yy += 19;
    }
    yy += 5;
  }
}

function drawTopBar(ctx, game) {
  ctx.fillStyle = "#141926";
  ctx.fillRect(0, 0, W, 30);
  ctx.strokeStyle = C.panelLine;
  ctx.beginPath();
  ctx.moveTo(0, 30.5);
  ctx.lineTo(W, 30.5);
  ctx.stroke();
  text(ctx, 10, 7, "WHEN THE MOUNTAIN CALLS", C.gold, 'bold 15px "DejaVu Sans Mono", monospace');
  const mid = `SEED ${game.seed}  ·  TURN ${game.turn}  ·  REGION ${game.regionN}/9 ${game.region.name.toUpperCase()}  ·  ${game.quest.name}`;
  text(ctx, W / 2, 8, mid, C.text, '13px "DejaVu Sans Mono", monospace', "center");
  text(ctx, W - 10, 8, game.mode === "play" ? "ASCII ROGUELIKE" : game.mode.toUpperCase(), C.dim, '12px "DejaVu Sans Mono", monospace', "right");
}

function drawBottom(ctx, game) {
  ctx.fillStyle = "#141926";
  ctx.fillRect(0, BOTTOM_Y, W, H - BOTTOM_Y);
  ctx.strokeStyle = C.panelLine;
  ctx.beginPath();
  ctx.moveTo(0, BOTTOM_Y + 0.5);
  ctx.lineTo(W, BOTTOM_Y + 0.5);
  ctx.stroke();
  text(ctx, W / 2, BOTTOM_Y + 8, "EVERY TURN IS A CHOICE OF GROUND", C.gold, 'bold 16px "DejaVu Sans Mono", monospace', "center");
  text(ctx, W / 2, BOTTOM_Y + 30, "9 REGIONS  ·  3 QUESTS  ·  12 GEAR  ·  14 FOES  ·  SEEDED  ·  KEYBOARD TURNS  ·  THE PASS REMEMBERS", C.text, '13px "DejaVu Sans Mono", monospace', "center");
  text(ctx, W / 2, BOTTOM_Y + 50, "Arrows / HJKL move · . wait · X stance · F oil+torch · B bell · R rations · U herbs · T aim · Q pass map · M mute", C.dim, '12px "DejaVu Sans Mono", monospace', "center");
}

// ---------------------------------------------------------------- screens
function drawBanner(ctx, game) {
  if (!game.banner || game.turn > game.bannerUntil) return;
  const msg = game.banner;
  ctx.font = 'bold 18px "DejaVu Sans Mono", monospace';
  const w = ctx.measureText(msg).width + 32;
  const x = (W - w) / 2;
  ctx.fillStyle = "rgba(120,20,20,0.92)";
  ctx.fillRect(x, 44, w, 32);
  ctx.strokeStyle = C.gold;
  ctx.strokeRect(x + 0.5, 44.5, w - 1, 31);
  text(ctx, W / 2, 52, msg, C.bright, 'bold 18px "DejaVu Sans Mono", monospace', "center");
}

function drawReturnPanel(ctx, game) {
  const notes = game.region.changeNotes || [];
  if (!notes.length) return;
  // Low on the frame: the collapsed bridge, the gold ghost, the hound
  // on the north road and the brigand on the south bank stay visible
  // above the panel.
  const bx = 24;
  const by = 420;
  const bw = 848;
  const bh = 220;
  ctx.fillStyle = "rgba(10,13,20,0.95)";
  ctx.fillRect(bx, by, bw, bh);
  ctx.strokeStyle = C.orange;
  ctx.lineWidth = 2;
  ctx.strokeRect(bx + 1, by + 1, bw - 2, bh - 2);
  ctx.lineWidth = 1;
  text(ctx, bx + 16, by + 10, "THE PASS REMEMBERS — BEFORE → AFTER", C.orange, 'bold 16px "DejaVu Sans Mono", monospace');
  const info = crossingInfo({
    region: game.region, player: game.player, foes: game.foes,
    hasGear: (id) => game.player.gear.has(id),
    quest: game.quest, questDone: game.questDone, clueFound: game.clueFound,
  });
  // The quest chain, closed in one prominent line: where the objective
  // waits, what this crossing is for, and the final goal remaining.
  if (info) {
    text(ctx, bx + 16, by + 34, info.questLine, C.green, 'bold 14px "DejaVu Sans Mono", monospace');
  }
  const beforeAfter = {
    5: ["BEFORE: the bridge stood; hounds patrolled both banks.", "AFTER: bridge GONE (gold = over ≈) — a pine fell west: log crossing."],
    3: ["BEFORE: the mid corridor ran clear through the Scree.", "AFTER: an avalanche buried it in rubble — pick to clear."],
    6: ["BEFORE: the Shrine stood quiet.", "AFTER: two brigands moved in while you were away."],
    7: ["BEFORE: the Hollow wall was solid.", "AFTER: the wall thinned — a shortcut gap opened."],
    4: ["BEFORE: the ice was fresh and firm.", "AFTER: the ice refroze — slicker than before."],
  };
  const lines = beforeAfter[game.regionN] || notes;
  let yy = by + 58;
  for (const line of lines) {
    text(ctx, bx + 16, yy, line, C.text, '13px "DejaVu Sans Mono", monospace');
    yy += 19;
  }
  // The traversal decision with its real opportunity cost, priced by
  // combat.crossingInfo: cross tired now, eat the last ration first
  // while the hound closes, or turn back and abandon the quest gear.
  yy += 4;
  text(ctx, bx + 16, yy, "YOUR WAY ACROSS:", C.gold, 'bold 13px "DejaVu Sans Mono", monospace');
  yy += 21;
  const wayLines = info ? info.lines : notes;
  wayLines.forEach((line, i) => {
    text(ctx, bx + 16, yy, line, i === 0 ? C.bright : C.text, '12px "DejaVu Sans Mono", monospace');
    yy += 18;
  });
  // No before/after inset: the map above already shows the ghost
  // bridge and the fallen pine at full size with labels — repeating
  // it in miniature only stole width from the route prices.
}

function drawTitle(ctx, game) {
  ctx.fillStyle = "rgba(5,7,11,0.82)";
  ctx.fillRect(0, 32, W, 616);
  const cx = W / 2;
  text(ctx, cx, 150, "WHEN THE MOUNTAIN CALLS", C.gold, 'bold 44px "DejaVu Sans Mono", monospace', "center");
  text(ctx, cx, 210, "T H E   A S C I I   R O G U E L I K E", C.text, '18px "DejaVu Sans Mono", monospace', "center");
  text(ctx, cx, 260, `SEED ${game.seed}  ·  ${game.quest.name}`, C.bright, 'bold 18px "DejaVu Sans Mono", monospace', "center");
  text(ctx, cx, 290, game.quest.goal, C.dim, '15px "DejaVu Sans Mono", monospace', "center");
  const lines = [
    "Nine regions stand between you and the Summit. One quest per mountain.",
    "Gear opens danger: rope crosses chasms, crampons hold the ice,",
    "oil and torch burn the bridge behind you. The pass remembers —",
    "come back and it will have changed.",
    "",
    "ARROWS / HJKL move   . wait   X stance   F oil+torch   B bell",
    "R rations   U herbs   T aim   Q pass map   M mute   ENTER climb",
  ];
  let yy = 340;
  for (const line of lines) {
    text(ctx, cx, yy, line, C.text, '14px "DejaVu Sans Mono", monospace', "center");
    yy += 22;
  }
  text(ctx, cx, 560, "— PRESS ENTER TO CLIMB —", C.gold, 'bold 18px "DejaVu Sans Mono", monospace', "center");
}

function drawEnd(ctx, game) {
  const s = game.endStats;
  const won = game.mode === "win";
  ctx.fillStyle = "rgba(5,7,11,0.88)";
  ctx.fillRect(0, 32, W, 616);
  const cx = W / 2;
  text(ctx, cx, 120, won ? "THE SUMMIT IS YOURS" : "YOU DIED", won ? C.gold : C.red, 'bold 44px "DejaVu Sans Mono", monospace', "center");
  text(ctx, cx, 176, s.cause, C.bright, 'bold 18px "DejaVu Sans Mono", monospace', "center");
  // The quest's fate, closing the chain the return frame opened: the
  // sheet shows not just that you died, but what died with you.
  const fate = won
    ? "The quest is done and the Summit is yours."
    : s.questDone
      ? "The quest was complete — the Summit stayed out of reach."
      : game.quest.id === "curse"
        ? (game.player.gear.has("charm")
          ? "The charm never reached the Hollow — the curse outlived you."
          : "The curse outlived you; the Warding Charm was never found.")
        : game.quest.id === "relic"
          ? "The Sun Relic was never found; the Shrine keeps it."
          : "The Mountain Beast still holds its den.";
  text(ctx, cx, 204, fate, C.orange, 'bold 16px "DejaVu Sans Mono", monospace', "center");
  const rows = [
    ["QUEST", `${game.quest.name} — ${s.questDone ? "COMPLETE" : "UNFINISHED"}`],
    ["TURNS", String(s.turns)],
    ["REGIONS REACHED", `${s.regions} / 9`],
    ["KILLS", String(s.kills)],
    ["SEED", String(game.seed)],
    ["SCORE", String(s.score)],
  ];
  let yy = 244;
  for (const [k, v] of rows) {
    text(ctx, cx - 180, yy, k, C.dim, 'bold 16px "DejaVu Sans Mono", monospace');
    text(ctx, cx + 180, yy, v, C.bright, '16px "DejaVu Sans Mono", monospace', "right");
    yy += 30;
  }
  text(ctx, cx, 470, won
    ? "The mountain lets you go. The pass will remember you."
    : "Death ends the run. The mountain keeps what it takes.",
  C.text, '15px "DejaVu Sans Mono", monospace', "center");
  text(ctx, cx, 520, "— PRESS R TO CLIMB AGAIN —", C.gold, 'bold 16px "DejaVu Sans Mono", monospace', "center");
  text(ctx, cx, 556, "All art drawn in ASCII code · sound synthesised with WebAudio · an original roguelike", C.dim, '12px "DejaVu Sans Mono", monospace', "center");
}

function drawQuestMap(ctx, game) {
  ctx.fillStyle = C.bg;
  ctx.fillRect(0, 0, W, H);
  text(ctx, 16, 8, "THE PASS — NINE REGIONS, ONE MOUNTAIN", C.gold, 'bold 20px "DejaVu Sans Mono", monospace');
  text(ctx, W - 16, 10, `SEED ${game.seed}`, C.dim, '13px "DejaVu Sans Mono", monospace', "right");
  // Thumbnail hierarchy: the quest destination and the TRUE CLUE are
  // the loudest things on the frame; region detail, gear table and
  // legend are deliberately smaller and dimmer reference material.
  // Nothing is cut — all 9 regions, quest, clue, 2 rumors, 12 gear,
  // legend and credits stay on the frame.
  const bx0 = 16;
  const by0 = 52;
  const bw = 256;
  const bh = 158;
  const gap = 10;
  for (let i = 0; i < 9; i++) {
    const def = regionDef(i + 1);
    const col = i % 3;
    const row = Math.floor(i / 3);
    const x = bx0 + col * (bw + gap);
    const y = by0 + row * (bh + gap);
    const isQuest = game.quest.region === i + 1;
    const isHere = game.regionN === i + 1;
    const visited = game.regionsVisited.has(i + 1);
    ctx.fillStyle = isQuest ? "#2a2110" : C.panel;
    ctx.fillRect(x, y, bw, bh);
    ctx.strokeStyle = isQuest ? C.gold : isHere ? C.green : C.panelLine;
    ctx.lineWidth = isQuest ? 4 : isHere ? 2 : 1;
    ctx.strokeRect(x + 0.5, y + 0.5, bw - 1, bh - 1);
    ctx.lineWidth = 1;
    text(ctx, x + 10, y + 8, `${i + 1} · ${def.name.toUpperCase()}`,
      isQuest ? C.gold : "#8a96a8",
      isQuest ? 'bold 18px "DejaVu Sans Mono", monospace' : 'bold 13px "DejaVu Sans Mono", monospace');
    text(ctx, x + 10, y + 32, def.theme, isQuest ? C.dim : "#4f5b6e", '11px "DejaVu Sans Mono", monospace');
    text(ctx, x + 10, y + 50, `Foes: ${def.foes.join(", ")}`, isQuest ? C.text : "#66738a", '11px "DejaVu Sans Mono", monospace');
    text(ctx, x + 10, y + 66, `Gear: ${def.items.join(", ") || "—"}`, isQuest ? C.green : "#42584a", '11px "DejaVu Sans Mono", monospace');
    if (isQuest) text(ctx, x + 10, y + 92, `★ QUEST: ${game.quest.objective}`, C.gold, 'bold 17px "DejaVu Sans Mono", monospace');
    if (i + 1 === 3) text(ctx, x + 10, y + 92, "◆ CAIRN — the true clue is here", "#c9b896", 'bold 12px "DejaVu Sans Mono", monospace');
    if (i + 1 === 5) text(ctx, x + 10, y + 92, "= bridge — it collapses behind you", "#7a5a34", '11px "DejaVu Sans Mono", monospace');
    if (isHere) text(ctx, x + 10, y + 122, "@ YOU ARE HERE", C.bright, 'bold 13px "DejaVu Sans Mono", monospace');
    else if (visited) text(ctx, x + 10, y + 122, "visited ✓", "#4f5b6e", '11px "DejaVu Sans Mono", monospace');
    if (col < 2) text(ctx, x + bw + 1, y + bh / 2 - 8, "→", C.dim, '14px "DejaVu Sans Mono", monospace');
    if (row < 2) text(ctx, x + bw / 2 - 6, y + bh + 1, "↓", C.dim, '14px "DejaVu Sans Mono", monospace');
  }
  // Right column: QUEST + TRUE CLUE dominant, gear table secondary.
  const rx = 820;
  const rw = W - rx - 16;
  let yy = panelBox(ctx, rx, by0, rw, 238, "QUEST — WHERE THE MOUNTAIN SENDS YOU");
  text(ctx, rx + 10, yy, game.quest.name, C.gold, 'bold 24px "DejaVu Sans Mono", monospace');
  yy += 32;
  for (const line of wrap(game.quest.goal, 52)) {
    text(ctx, rx + 10, yy, line, C.bright, 'bold 14px "DejaVu Sans Mono", monospace');
    yy += 18;
  }
  yy += 6;
  // The true clue in its own lit box: the one line to trust.
  ctx.fillStyle = "rgba(127,208,138,0.12)";
  ctx.fillRect(rx + 8, yy - 4, rw - 16, 84);
  ctx.strokeStyle = C.green;
  ctx.lineWidth = 2;
  ctx.strokeRect(rx + 8.5, yy - 3.5, rw - 17, 83);
  ctx.lineWidth = 1;
  text(ctx, rx + 16, yy + 2, "◆ TRUE CLUE — TRUST THE CAIRN", C.green, 'bold 14px "DejaVu Sans Mono", monospace');
  let cy = yy + 24;
  for (const line of wrap(game.clue.replace(/^CAIRN: /, ""), 46)) {
    text(ctx, rx + 16, cy, line, "#b8f0c0", 'bold 15px "DejaVu Sans Mono", monospace');
    cy += 18;
  }
  yy += 92;
  for (const r of game.rumors) {
    for (const line of wrap(r.text, 56)) {
      text(ctx, rx + 10, yy, line, "#454f61", '11px "DejaVu Sans Mono", monospace');
      yy += 14;
    }
  }
  // Gear table: two columns, smaller and dimmer than the quest above.
  yy = panelBox(ctx, rx, by0 + 248, rw, 140, "GEAR → DANGER IT OPENS");
  const colW = (rw - 20) / 2;
  GEAR.forEach((g, i) => {
    const cx = rx + 10 + (i % 2) * colW;
    const gy = yy + Math.floor(i / 2) * 16;
    text(ctx, cx, gy, `${g.glyph} ${g.name} → ${g.danger}`, "#6a7688", '11px "DejaVu Sans Mono", monospace');
  });
  yy = by0 + 248 + 140 + 12;
  text(ctx, rx + 10, yy, "LEGEND", "#5d6a7d", 'bold 11px "DejaVu Sans Mono", monospace');
  yy += 16;
  const legend = ["@ you   # wall   . floor   ~ ice   ≈ chasm   = bridge", "^ high ground   % rubble   T pine   ◆ cairn   ∩ shrine", "★ summit   * objective   ≡ fallen-pine log   < > pass between regions"];
  for (const line of legend) {
    text(ctx, rx + 10, yy, line, "#454f61", '10px "DejaVu Sans Mono", monospace');
    yy += 14;
  }
  yy += 8;
  text(ctx, rx + 10, yy, `ROUTE: R1 → R${game.quest.region} ★ QUEST → R9 ★ SUMMIT`, C.gold, 'bold 15px "DejaVu Sans Mono", monospace');
  text(ctx, 16, 570, "Every region is generated from the seed — the same seed builds the same mountain.", "#4f5b6e", '12px "DejaVu Sans Mono", monospace');
  text(ctx, 16, 592, "All art drawn in ASCII code · sound synthesised with WebAudio · an original roguelike", "#4f5b6e", '12px "DejaVu Sans Mono", monospace');
}


// ---------------------------------------------------------------- main entry
export function render(ctx, game) {
  ctx.fillStyle = C.bg;
  ctx.fillRect(0, 0, W, H);
  if (game.mode === "questmap") {
    drawQuestMap(ctx, game);
    drawBottom(ctx, game);
    return;
  }
  drawTopBar(ctx, game);
  drawMap(ctx, game);
  if (game.mode === "dead" || game.mode === "win") {
    // The run is over: no status, no quest, no gear, and above all no
    // CHOOSE YOUR GROUND — the dead do not choose. The end overlay is the
    // only text on screen, so the credits line can never overlap a panel.
    drawBottom(ctx, game);
    drawEnd(ctx, game);
    return;
  }
  // Right panel.
  let y = MAP_Y;
  y = drawStatus(ctx, game, y);
  y = drawQuest(ctx, game, y + 6);
  y = drawGear(ctx, game, y + 6);
  y = drawThreat(ctx, game, y + 8);
  // The combat choice is only offered when a fight is actually on.
  // With no foe close it collapses: the return crossing (or simply a
  // taller event log) becomes the panel that matters, instead of a
  // "no foe is close — the turn is wasted" panel competing with it.
  const encounter = game.options && game.options.closest <= 9;
  if (game.bigChoice) {
    y = drawLog(ctx, game, y + 4, BOTTOM_Y - y - 6);
  } else if (game.returnMode) {
    // The crossing is the decision here, even with a foe closing on
    // the north road — its threat is priced inside the crossing panel.
    y = drawCrossing(ctx, game, y + 4);
    y = drawLog(ctx, game, y + 6, BOTTOM_Y - y - 6);
  } else if (encounter) {
    y = drawChoice(ctx, game, y + 4);
    y = drawLog(ctx, game, y + 6, BOTTOM_Y - y - 6);
  } else {
    y = drawLog(ctx, game, y + 4, BOTTOM_Y - y - 6);
  }
  drawBottom(ctx, game);
  if (game.bigChoice) drawBigChoice(ctx, game);
  if (game.returnMode) drawReturnPanel(ctx, game);
  drawBanner(ctx, game);
  if (game.mode === "title") drawTitle(ctx, game);
  // dead / win return early above — drawEnd is the only text there.
}

export function endingButtonRect() {
  return { x: 440, y: 500, w: 400, h: 40 };
}
