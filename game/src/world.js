// world.js — the nine regions of the mountain pass.
// One job: generate each region's map from the seed, and remember how the
// pass changes when you walk it again. Generation is a pure function of
// (seed, regionIndex): same seed, same mountain, every time.
//
// Tiles: '#' wall  '.' floor  ',' scree  '~' ice  '=' bridge  '≈' chasm
//         '^' high ground  '%' rubble  'T' pine  '≡' fallen-pine log
//         '<' entry  '>' exit
//         '◆' cairn  '∩' shrine  '★' summit stone  '*' objective
import { makeRng, fnvHash } from "./rng.js";

export const MAP_W = 64;
export const MAP_H = 28;

export const REGIONS = [
  { n: 1, name: "Foothills",     theme: "grass and goat-tracks", dark: false, foes: ["goat", "crow"],      items: ["rations", "boots"] },
  { n: 2, name: "Pinewood",      theme: "pine and shadow",       dark: false, foes: ["wolf", "bat"],        items: ["rope", "oil"] },
  { n: 3, name: "Scree",         theme: "loose rock, one cairn", dark: false, foes: ["snake", "goat"],      items: ["crampons", "shield"] },
  { n: 4, name: "Icefall",       theme: "ice and a frozen bridge", dark: false, foes: ["wraith", "leopard"], items: ["spear", "pick", "herbs"] },
  { n: 5, name: "Chasm Bridge",  theme: "a bridge over nothing", dark: false, foes: ["hound", "brigand"],  items: ["charm", "herbs"] },
  { n: 6, name: "Shrine",        theme: "old stones, quiet",     dark: false, foes: ["imp", "brigand"],     items: ["bell", "rations"] },
  { n: 7, name: "Cursed Hollow", theme: "dark that drinks light", dark: true,  foes: ["shade", "wight"],     items: ["herbs", "oil"] },
  { n: 8, name: "Beast Den",     theme: "bones and old kills",   dark: false, foes: ["beast", "troll"],     items: ["spear", "rations"] },
  { n: 9, name: "Summit",        theme: "wind and the whole world", dark: false, foes: ["leopard", "wraith"], items: [] },
];

export function regionDef(n) {
  return REGIONS[n - 1];
}

function emptyTiles() {
  const t = [];
  for (let y = 0; y < MAP_H; y++) t.push(new Array(MAP_W).fill("#"));
  return t;
}

function carveRoom(tiles, x, y, w, h, floor = ".") {
  for (let yy = y; yy < y + h; yy++) {
    for (let xx = x; xx < x + w; xx++) {
      if (xx > 0 && xx < MAP_W - 1 && yy > 0 && yy < MAP_H - 1) tiles[yy][xx] = floor;
    }
  }
}

function carveCorridor(tiles, x0, y0, x1, y1, floor = ".") {
  let x = x0;
  let y = y0;
  while (x !== x1) {
    if (tiles[y] && tiles[y][x] === "#") tiles[y][x] = floor;
    x += Math.sign(x1 - x);
  }
  while (y !== y1) {
    if (tiles[y] && tiles[y][x] === "#") tiles[y][x] = floor;
    y += Math.sign(y1 - y);
  }
}

function isFloor(ch) {
  return ch !== "#" && ch !== "≈";
}

// Generate one region. Pure in (seed, regionIndex, questId).
export function generateRegion(seed, regionIndex, questId) {
  const rng = makeRng(`mountain-${seed}-r${regionIndex}`);
  const def = regionDef(regionIndex);
  const tiles = emptyTiles();
  const rooms = [];
  const roomCount = 6 + rng.int(0, 2);
  for (let i = 0; i < roomCount; i++) {
    const w = rng.int(8, 14);
    const h = rng.int(5, 8);
    const x = rng.int(2, MAP_W - w - 3);
    const y = rng.int(2, MAP_H - h - 3);
    carveRoom(tiles, x, y, w, h);
    rooms.push({ x: x + Math.floor(w / 2), y: y + Math.floor(h / 2), w, h, rx: x, ry: y });
  }
  rooms.sort((a, b) => a.x - b.x);
  for (let i = 1; i < rooms.length; i++) {
    carveCorridor(tiles, rooms[i - 1].x, rooms[i - 1].y, rooms[i].x, rooms[i].y);
  }
  // A branch corridor so the map is never a single line.
  if (rooms.length > 3) {
    carveCorridor(tiles, rooms[0].x, rooms[0].y, rooms[rooms.length - 1].x, rooms[rooms.length - 1].y);
  }

  const entry = { x: rooms[0].x, y: rooms[0].y };
  const exit = { x: rooms[rooms.length - 1].x, y: rooms[rooms.length - 1].y };
  tiles[entry.y][entry.x] = "<";
  tiles[exit.y][exit.x] = ">";

  // Theme dressing, per region.
  const floors = [];
  for (let y = 1; y < MAP_H - 1; y++) {
    for (let x = 1; x < MAP_W - 1; x++) if (tiles[y][x] === ".") floors.push({ x, y });
  }
  const shuffled = rng.shuffle(floors);
  function scatter(ch, count, near) {
    let placed = 0;
    for (const p of shuffled) {
      if (placed >= count) break;
      if (near && Math.abs(p.x - near.x) + Math.abs(p.y - near.y) < 3) continue;
      if (tiles[p.y][p.x] !== ".") continue;
      tiles[p.y][p.x] = ch;
      placed++;
    }
    return placed;
  }
  if (regionIndex === 1) scatter(",", 14);
  if (regionIndex === 2) scatter("T", 16);
  if (regionIndex === 3) { scatter("%", 16); scatter(",", 10); }
  if (regionIndex === 4) { scatter("~", 18); scatter("^", 6); }
  if (regionIndex === 6) scatter("^", 6);
  if (regionIndex === 7) scatter("%", 10);
  if (regionIndex === 8) scatter("%", 12);
  if (regionIndex === 9) { scatter("~", 8); scatter("^", 8); }

  // Region 4: a frozen bridge over a chasm stream (the cover's chokepoint).
  let bridge = null;
  if (regionIndex === 4) {
    const by = rooms[1].y;
    const bx = Math.floor(MAP_W / 2);
    for (let y = 1; y < MAP_H - 1; y++) {
      if (tiles[y][bx] === "." || tiles[y][bx] === "~") tiles[y][bx] = "≈";
    }
    // Re-open the crossing as a bridge, and keep the corridor through it.
    for (let y = by - 3; y <= by + 3; y++) {
      if (y > 0 && y < MAP_H - 1) tiles[y][bx] = "=";
    }
    bridge = { x: bx, y0: by - 3, y1: by + 3 };
    // Guaranteed road across the chasm at the bridge's row, and vertical
    // connectors from entry / exit down to it (no river crossing involved).
    for (let x = 1; x < MAP_W - 1; x++) {
      if (tiles[by][x] === "#") tiles[by][x] = ".";
      else if (tiles[by][x] === "≈") tiles[by][x] = "=";
    }
    carveCorridor(tiles, entry.x, entry.y, entry.x, by);
    carveCorridor(tiles, exit.x, exit.y, exit.x, by);
  }

  // Region 5: a chasm river across the map with ONE bridge.
  if (regionIndex === 5) {
    const ry = Math.floor(MAP_H / 2);
    for (let x = 1; x < MAP_W - 1; x++) {
      if (tiles[ry][x] === "." || tiles[ry][x] === "~") tiles[ry][x] = "≈";
      if (tiles[ry - 1][x] === "." && rng.chance(0.4)) tiles[ry - 1][x] = "≈";
    }
    const bx = rng.int(8, MAP_W - 9);
    for (let y = ry - 1; y <= ry + 1; y++) tiles[y][bx] = "=";
    bridge = { x: bx, y0: ry - 1, y1: ry + 1 };
    // Guaranteed roads on BOTH banks, and a vertical connector from each
    // of entry / exit to the road on its own side of the river. The only
    // crossing is the bridge, so the route can never be cut by the river.
    for (const roadY of [ry - 2, ry + 2]) {
      for (let x = 1; x < MAP_W - 1; x++) {
        if (tiles[roadY][x] === "#") tiles[roadY][x] = ".";
      }
    }
    const entryRoad = entry.y > ry ? ry + 2 : ry - 2;
    const exitRoad = exit.y > ry ? ry + 2 : ry - 2;
    carveCorridor(tiles, entry.x, entry.y, entry.x, entryRoad);
    carveCorridor(tiles, exit.x, exit.y, exit.x, exitRoad);
  }

  // Region 3 holds the cairn (the true clue). Region 6 the shrine.
  let cairn = null;
  if (regionIndex === 3) {
    const p = rooms[2] || rooms[1];
    cairn = { x: p.x, y: p.y };
    tiles[p.y][p.x] = "◆";
  }
  let shrine = null;
  if (regionIndex === 6) {
    const p = rooms[rooms.length - 2] || rooms[1];
    shrine = { x: p.x, y: p.y };
    tiles[p.y][p.x] = "∩";
  }
  // Summit stone in region 9.
  let summit = null;
  if (regionIndex === 9) {
    summit = { x: exit.x, y: exit.y };
    tiles[exit.y][exit.x] = "★";
  }

  // Quest objective marker in the quest's region. It must never sit on
  // the exit tile: stepping on it would complete the quest AND erase
  // the way out of the region, trapping the climber there forever.
  const questRegion = { relic: 6, curse: 7, beast: 8 }[questId] || 6;
  let objective = null;
  if (regionIndex === questRegion) {
    const room = rooms[rooms.length - 1];
    let spot = null;
    for (let yy = room.ry; yy < room.ry + room.h && !spot; yy++) {
      for (let xx = room.rx; xx < room.rx + room.w && !spot; xx++) {
        if (tiles[yy][xx] === "." && !(xx === exit.x && yy === exit.y)) spot = { x: xx, y: yy };
      }
    }
    if (!spot) spot = { x: room.x, y: room.y };
    objective = { x: spot.x, y: spot.y, kind: questId };
    tiles[spot.y][spot.x] = "*";
  }

  // Gear caches: one per region that lists items, on floor tiles.
  // Each placement consumes its tile: without the used-set, every item
  // (and every foe spawn below) landed on the same first shuffled tile,
  // stacking a whole region's gear — and its whole pack — on one spot.
  const items = [];
  const used = new Set();
  for (const gearId of def.items) {
    const free = shuffled.find((p) => tiles[p.y][p.x] === "." && Math.abs(p.x - entry.x) + Math.abs(p.y - entry.y) > 4 && !used.has(`${p.x},${p.y}`));
    if (free) { used.add(`${free.x},${free.y}`); items.push({ id: gearId, x: free.x, y: free.y, taken: false }); }
  }

  // Foe spawns: positions only; foes.js turns them into creatures.
  // Later regions hold fewer wandering foes — the bridge, the Hollow
  // and the den already add their own; the spike is the pack, not the map.
  // The Beast is the den's one master: never spawn a second one.
  const foeSpawns = [];
  const foeCount = regionIndex <= 3 ? 3 + rng.int(0, 2) : regionIndex === 4 ? 2 + rng.int(0, 1) : 2 + rng.int(0, 2);
  for (let i = 0; i < foeCount; i++) {
    let kind = def.foes[i % def.foes.length];
    if (kind === "beast" && foeSpawns.some((f) => f.kind === "beast")) kind = "troll";
    const free = shuffled.find((p) => tiles[p.y][p.x] === "." && Math.abs(p.x - entry.x) + Math.abs(p.y - entry.y) > 6 && !used.has(`${p.x},${p.y}`));
    if (free) { used.add(`${free.x},${free.y}`); foeSpawns.push({ kind, x: free.x, y: free.y }); }
  }
  // The cover encounter: region 4 always holds a hound pair near the bridge.
  if (regionIndex === 4 && bridge) {
    foeSpawns.push({ kind: "hound", x: bridge.x - 1, y: bridge.y0 + 1 });
    foeSpawns.push({ kind: "hound", x: bridge.x + 1, y: bridge.y0 + 2 });
    foeSpawns.push({ kind: "crow", x: bridge.x, y: bridge.y0 + 4 });
  }

  const region = {
    n: regionIndex, name: def.name, theme: def.theme, dark: def.dark,
    tiles, entry, exit, rooms, bridge, cairn, shrine, summit, objective,
    items, foeSpawns, changed: false, changeNotes: [],
  };
  // Insurance: entry must always reach exit. If any theme dressing cut
  // the route, carve a rescue corridor (chasm becomes bridge on it).
  if (!findPath(region, entry.x, entry.y, exit.x, exit.y)) {
    carveRescue(tiles, entry.x, entry.y, exit.x, exit.y);
  }
  region.hash = worldHash(region);
  return region;
}

// Rescue carve: like a corridor, but it also turns chasm into bridge,
// so it can never fail to connect entry to exit.
function carveRescue(tiles, x0, y0, x1, y1) {
  let x = x0;
  let y = y0;
  const step = () => {
    if (tiles[y][x] === "#" || tiles[y][x] === "T" || tiles[y][x] === "%") tiles[y][x] = ".";
    else if (tiles[y][x] === "≈") tiles[y][x] = "=";
  };
  while (x !== x1) { step(); x += Math.sign(x1 - x); }
  while (y !== y1) { step(); y += Math.sign(y1 - y); }
  step();
}

export function worldHash(region) {
  let s = "";
  for (const row of region.tiles) s += row.join("");
  s += `|${region.items.map((i) => `${i.id}@${i.x},${i.y}`).join(";")}`;
  s += `|${region.foeSpawns.map((f) => `${f.kind}@${f.x},${f.y}`).join(";")}`;
  return fnvHash(s);
}

// The pass remembers: when a region is re-entered, it has changed.
// Returns a list of change notes (also stored on the region).
export function applyReturnChanges(region, rng) {
  if (region.changed) return region.changeNotes;
  const notes = [];
  const t = region.tiles;
  if (region.n === 5 && region.bridge) {
    // The bridge collapses behind you. Rope at the bridge posts is the
    // fast way across — but the same storm that took the bridge felled
    // a pine west of it: a log crossing, far from whoever holds the
    // south bank, at the price of the long walk past the north road.
    // The return is a route choice now, not a consumable calculation.
    for (let y = region.bridge.y0; y <= region.bridge.y1; y++) t[y][region.bridge.x] = "≈";
    notes.push("THE BRIDGE HAS COLLAPSED — rope at the posts, or the long way west.");
    const b = region.bridge;
    let logX = null;
    for (let d = 8; d <= 16 && logX === null; d++) {
      for (const x of [b.x - d, b.x + d]) {
        if (x < 3 || x >= MAP_W - 3) continue;
        const col = [];
        for (let y = b.y0 - 1; y <= b.y1 + 1; y++) col.push(t[y][x]);
        if (col.some((ch) => ch === "#" || ch === "%")) continue;
        logX = x;
        break;
      }
    }
    if (logX !== null) {
      for (let y = b.y0; y <= b.y1; y++) t[y][logX] = "≡";
      region.logCrossing = { x: logX, y0: b.y0, y1: b.y1 };
      notes.push(`A PINE FELL ${logX < b.x ? "WEST" : "EAST"} — a log crossing over the chasm.`);
    }
  }
  if (region.n === 3) {
    // Avalanche: a corridor becomes rubble.
    const mid = region.rooms[Math.floor(region.rooms.length / 2)];
    if (mid) {
      for (let i = 0; i < 5; i++) {
        const x = mid.x + i - 2;
        if (t[mid.y] && t[mid.y][x] === ".") t[mid.y][x] = "%";
      }
      notes.push("AN AVALANCHE BLOCKED THE MID CORRIDOR — rubble, pick will clear it.");
    }
  }
  if (region.n === 6) {
    // New foes moved into the shrine while you were away.
    notes.push("NEW FOES: two brigands have moved into the Shrine.");
  }
  if (region.n === 7) {
    // A shortcut opens: a wall thins into a passable gap.
    const r = region.rooms[0];
    let opened = false;
    for (let y = 1; y < MAP_H - 1 && !opened; y++) {
      for (let x = 1; x < MAP_W - 1 && !opened; x++) {
        if (t[y][x] === "#" && t[y][x + 1] === "." && t[y][x - 1] === ".") {
          t[y][x] = ".";
          opened = true;
        }
      }
    }
    if (opened) notes.push("A SHORTCUT OPENED: the Hollow wall thinned into a gap.");
  }
  if (region.n === 4) notes.push("THE ICE HAS REFROZEN — the bridge is slicker than before.");
  if (notes.length === 0) notes.push("The pass is quieter than you left it. Too quiet.");
  region.changed = true;
  region.changeNotes = notes;
  region.hash = worldHash(region);
  return notes;
}

export function tileAt(region, x, y) {
  if (x < 0 || y < 0 || x >= MAP_W || y >= MAP_H) return "#";
  return region.tiles[y][x];
}

export function isWalkableTile(ch) {
  return isFloor(ch) || ch === "<" || ch === ">" || ch === "◆" || ch === "∩" || ch === "★" || ch === "*";
}

// Breadth-first path on walkable tiles (autopilot + tests). Returns
// an array of {x,y} steps from start (exclusive) to goal (inclusive).
export function findPath(region, sx, sy, gx, gy) {
  const key = (x, y) => y * MAP_W + x;
  const prev = new Map();
  const seen = new Set([key(sx, sy)]);
  const queue = [{ x: sx, y: sy }];
  const passable = (x, y) => {
    const ch = tileAt(region, x, y);
    if (ch === "≈") return false; // chasm needs a rope, not a path
    if (ch === "%") return false; // rubble needs a pick
    return isWalkableTile(ch) || ch === "=" || ch === "~" || ch === "," || ch === "T";
  };
  while (queue.length) {
    const cur = queue.shift();
    if (cur.x === gx && cur.y === gy) {
      const path = [];
      let k = key(gx, gy);
      let node = { x: gx, y: gy };
      while (!(node.x === sx && node.y === sy)) {
        path.unshift(node);
        node = prev.get(k);
        k = key(node.x, node.y);
      }
      return path;
    }
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = cur.x + dx;
      const ny = cur.y + dy;
      if (nx < 0 || ny < 0 || nx >= MAP_W || ny >= MAP_H) continue;
      if (!passable(nx, ny)) continue;
      const k = key(nx, ny);
      if (seen.has(k)) continue;
      seen.add(k);
      prev.set(k, cur);
      queue.push({ x: nx, y: ny });
    }
  }
  return null;
}
