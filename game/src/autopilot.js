// autopilot.js — a tactical climber, not a brawler.
// One job: play the game the way the tactics say to play it — GUARD with
// a shield when crowded, burn oil when outnumbered, ring the bell to
// pull foes onto bad ground, take high ground before striking, and step
// back to eat and bind wounds when hurt. Used by the tests to prove the
// mountain is winnable, and by nothing the player ever sees.
// It drives the real game actions (game.js), so every move it makes is
// a move a human could make with the same keys.
import { tileAt, isWalkableTile, findPath, MAP_W, MAP_H } from "./world.js";
import {
  hasGear, useHerbs, eatRations, attackFoe, movePlayer,
  throwOil, ringBell, waitTurn, collectHere,
} from "./game.js";

function dist(a, b) {
  return Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
}

function nearestFoe(game) {
  const p = game.player;
  return game.foes.filter((f) => f.alive)
    .sort((a, b) => dist(a, p) - dist(b, p))[0] || null;
}

function adjacentFoes(game) {
  const p = game.player;
  return game.foes.filter((f) => f.alive && dist(f, p) === 1);
}

function crowding(game, r = 2) {
  const p = game.player;
  return game.foes.filter((f) => f.alive && dist(f, p) <= r).length;
}

// A free high-ground tile next to the player, if one exists.
function highGroundStep(game) {
  const p = game.player;
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const nx = p.x + dx;
    const ny = p.y + dy;
    if (tileAt(game.region, nx, ny) !== "^") continue;
    if (game.foes.some((f) => f.alive && f.x === nx && f.y === ny)) continue;
    if (game.fires.has(`${nx},${ny}`)) continue;
    return { dx, dy };
  }
  return null;
}

// One step away from the nearest foe (retreat, not panic): pick the
// walkable neighbour that most increases the distance.
function retreatStep(game) {
  const p = game.player;
  const near = nearestFoe(game);
  if (!near) return null;
  let best = null;
  let bestD = dist(near, p);
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const nx = p.x + dx;
    const ny = p.y + dy;
    const ch = tileAt(game.region, nx, ny);
    if (!isWalkableTile(ch) && ch !== "=" && ch !== "~" && ch !== "," && ch !== "T") continue;
    if (ch === "≈" && !hasGear(game, "rope")) continue;
    if (game.fires.has(`${nx},${ny}`)) continue;
    if (game.foes.some((f) => f.alive && f.x === nx && f.y === ny)) continue;
    const d = Math.abs(near.x - nx) + Math.abs(near.y - ny);
    if (d > bestD) { bestD = d; best = { dx, dy }; }
  }
  return best;
}

// One autopilot step toward a goal tile. Returns true when a turn was taken.
export function autopilotStep(game, goal) {
  if (game.mode !== "play") return false;
  const p = game.player;
  // Tend wounds first: a climber who never eats or binds dies on the trail.
  if (p.hp <= 10 && p.herbs > 0) return useHerbs(game);
  if (p.stamina <= 3 && p.rations > 0) return eatRations(game);
  // Hurt or crowded? GUARD: halve what comes in (quarter with a shield),
  // and strike back when it lands. Healthy and alone? HOLD for +1 damage.
  const adj = adjacentFoes(game);
  p.stance = (p.hp <= 15 || adj.length >= 2) ? "GUARD" : "HOLD";
  // Badly hurt with nothing left to bind and TWO foes on you: step back
  // and breathe instead of trading blows you will lose. One foe, or a
  // foe one swing from death, is still a fight — running from a
  // speed-1 foe gains nothing, it only follows you and hits you tired.
  if (p.hp <= 12 && p.herbs === 0 && adj.length >= 2) {
    const step = retreatStep(game);
    if (step) {
      const ok = movePlayer(game, step.dx, step.dy);
      if (ok) return ok;
    }
    return waitTurn(game); // nowhere to run: guard and catch your breath
  }
  // Two or more foes crowding in — and one of them standing exactly
  // where the oil would land (two tiles out, on an axis)? Burn it.
  // The throw lands two tiles ahead, past an adjacent foe, so a throw
  // at a foe right next to you fizzles into empty ground: check the
  // landing tile first, or the oil is wasted (three throws, no fire).
  if (p.oil > 0 && hasGear(game, "torch") && p.torchFuel > 0 && crowding(game, 2) >= 2) {
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const tx = p.x + dx * 2;
      const ty = p.y + dy * 2;
      if (game.foes.some((f) => f.alive && f.x === tx && f.y === ty)) {
        p.facing = [dx, dy];
        const ok = throwOil(game);
        if (ok) return ok; // a fizzled throw costs no turn: keep acting
        break;
      }
    }
  }
  // No foe in reach, a foe 3-6 tiles out, bell in hand, and healthy
  // enough to want the fight: ring and pull it onto your ground.
  if (adj.length === 0 && hasGear(game, "bell") && p.hp > 15) {
    // Only ring if a foe can actually step toward the sound — ringing
    // at a foe walled off by rubble forever is not a tactic.
    const mid = game.foes.find((f) => {
      if (!f.alive || dist(f, p) < 3 || dist(f, p) > 6) return false;
      const nx = f.x + Math.sign(p.x - f.x);
      const ny = f.y + Math.sign(p.y - f.y);
      const ch = tileAt(game.region, nx, ny);
      return ch !== "#" && ch !== "%" && ch !== "≈" && !game.fires.has(`${nx},${ny}`) &&
        !game.foes.some((o) => o.alive && o !== f && o.x === nx && o.y === ny);
    });
    if (mid) return ringBell(game);
  }
  // A foe two or three tiles out and high ground one step away: take the
  // ground first, then strike from it (+2 damage) instead of meeting it
  // on flat floor.
  if (adj.length === 0) {
    const near = nearestFoe(game);
    if (near && dist(near, p) <= 3) {
      const hg = highGroundStep(game);
      if (hg && p.hp > 10) {
        const ok = movePlayer(game, hg.dx, hg.dy);
        if (ok) return ok;
      }
    }
  }
  // A ranged foe is shooting you from its perch: close in and kill it
  // instead of walking the whole region under fire. (Ranged foes hold
  // their ground, so they never come to you — you must go to them.)
  // Chase only when the shooter is the nearest foe: charging a wraith
  // past a leopard is how climbs end in R4. And chase even when hurt:
  // a shooter you cannot reach kills you one chip at a time, while a
  // shooter you catch dies in two swings.
  if (adj.length === 0) {
    const shooter = game.foes.find((f) => f.alive && f.ranged && dist(f, p) <= 4);
    const meleeCloser = shooter && game.foes.some((f) => f.alive && !f.ranged && dist(f, p) < dist(shooter, p));
    if (shooter && !meleeCloser) {
      const dx = shooter.x - p.x;
      const dy = shooter.y - p.y;
      const tries = Math.abs(dx) >= Math.abs(dy)
        ? [[Math.sign(dx), 0], [0, Math.sign(dy)]]
        : [[0, Math.sign(dy)], [Math.sign(dx), 0]];
      for (const [sx, sy] of tries) {
        if (sx === 0 && sy === 0) continue;
        const ok = movePlayer(game, sx, sy);
        if (ok) return ok;
      }
    }
  }
  // A foe has closed to within 3 and is committed to the chase (leash):
  // running from a foe as fast as you only lets it hit you for free.
  // Turn, close in, and kill it — then walk on. (Foes beyond 3 are
  // still routed around by the pathing below; only the ones already on
  // you get fought.)
  if (adj.length === 0) {
    const near = nearestFoe(game);
    if (near && dist(near, p) <= 3) {
      const dx = near.x - p.x;
      const dy = near.y - p.y;
      const tries = Math.abs(dx) >= Math.abs(dy)
        ? [[Math.sign(dx), 0], [0, Math.sign(dy)]]
        : [[0, Math.sign(dy)], [Math.sign(dx), 0]];
      for (const [sx, sy] of tries) {
        if (sx === 0 && sy === 0) continue;
        const ok = movePlayer(game, sx, sy);
        if (ok) return ok;
      }
    }
  }
  // Fight: a climber who never strikes back dies on the trail. One foe
  // next to you is always a trade worth taking under GUARD — you kill
  // it in one or two swings while it hits you for half. Finish the
  // weakest first; a foe at 1 HP that lives another turn still hits.
  if (adj.length > 0) {
    const foe = adj.slice().sort((a, b) => a.hp - b.hp)[0];
    const ok = attackFoe(game, foe);
    if (!ok) return waitTurn(game);
    return ok;
  }
  const hasRope = hasGear(game, "rope");
  const passable = (x, y) => {
    const ch = tileAt(game.region, x, y);
    if (ch === "#") return false;
    if (ch === "≈") return hasRope && game.region.bridge && x === game.region.bridge.x; // rope needs the bridge posts
    if (ch === "%") return hasGear(game, "pick");
    if (game.fires.has(`${x},${y}`)) return false; // never walk into your own fire
    return true;
  };
  // A goal that IS a foe (the Beast) can never be stepped on: arriving
  // next to it is arriving. Without this the pathfinder returns nothing
  // and the climber waits on the spot forever, staring at the den.
  const goalFoe = game.foes.find((f) => f.alive && f.x === goal.x && f.y === goal.y);
  // Cheapest path to the goal (Dijkstra), not the shortest: a tile next
  // to a live foe costs 5 extra, a tile inside a ranged foe's shooting
  // range costs 4 extra. The climber walks AROUND a pack instead of
  // through it — fighting everything on the way is how climbs end in
  // regions 3-4. Foe tiles themselves are never stepped on.
  const key = (x, y) => `${x},${y}`;
  const stepCost = (x, y) => {
    let c = 1;
    for (const f of game.foes) {
      if (!f.alive) continue;
      const d = Math.abs(f.x - x) + Math.abs(f.y - y);
      if (d === 1) c += 3;
      else if (f.ranged && d <= f.range) c += 2;
    }
    return c;
  };
  const cost = new Map([[key(p.x, p.y), 0]]);
  const prev = new Map();
  const open = [{ x: p.x, y: p.y, c: 0 }];
  let found = null;
  while (open.length) {
    let bi = 0;
    for (let i = 1; i < open.length; i++) if (open[i].c < open[bi].c) bi = i;
    const cur = open.splice(bi, 1)[0];
    if (cur.c !== cost.get(key(cur.x, cur.y))) continue;
    if (cur.x === goal.x && cur.y === goal.y) { found = cur; break; }
    if (goalFoe && Math.abs(cur.x - goal.x) + Math.abs(cur.y - goal.y) === 1) { found = cur; break; }
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = cur.x + dx;
      const ny = cur.y + dy;
      if (nx < 0 || ny < 0 || nx >= MAP_W || ny >= MAP_H) continue;
      if (!passable(nx, ny)) continue;
      if (game.foes.some((f) => f.alive && f.x === nx && f.y === ny)) continue;
      const nc = cur.c + stepCost(nx, ny);
      const k = key(nx, ny);
      if (cost.has(k) && cost.get(k) <= nc) continue;
      cost.set(k, nc);
      prev.set(k, cur);
      open.push({ x: nx, y: ny, c: nc });
    }
  }
  if (!found) {
    // Blocked: attack an adjacent foe, else close in on the nearest foe
    // (a foe standing in a one-wide corridor must be engaged, not waited
    // out — waiting forever is how climbs stall), else wait.
    if (adj.length > 0) {
      const ok = attackFoe(game, adj[0]);
      if (!ok) return waitTurn(game);
      return ok;
    }
    const near = nearestFoe(game);
    if (near && dist(near, p) <= 6) {
      const dx = near.x - p.x;
      const dy = near.y - p.y;
      const tries = Math.abs(dx) >= Math.abs(dy)
        ? [[Math.sign(dx), 0], [0, Math.sign(dy)]]
        : [[0, Math.sign(dy)], [Math.sign(dx), 0]];
      for (const [sx, sy] of tries) {
        if (sx === 0 && sy === 0) continue;
        const ok = movePlayer(game, sx, sy);
        if (ok) return ok;
      }
    }
    return waitTurn(game);
  }
  let node = found;
  let first = null;
  while (!(node.x === p.x && node.y === p.y)) {
    first = node;
    node = prev.get(key(node.x, node.y));
  }
  if (!first) {
    collectHere(game); // standing on un-taken gear: pick it up, then move on
    return waitTurn(game);
  }
  const ok = movePlayer(game, Math.sign(first.x - p.x), Math.sign(first.y - p.y));
  if (!ok) return waitTurn(game); // exhausted: catch breath, then continue
  return ok;
}

// One full autopilot turn: pick the goal, then take one step toward it.
// Goal order: the quest itself when it is in this region (the objective
// tile, or the Beast in its den), else the nearest un-taken gear an open
// path reaches, else the region exit.
export function autopilotTurn(game) {
  if (game.mode !== "play") return false;
  const p = game.player;
  let goal = game.region.exit;
  // The quest, when it lives in this region.
  if (!game.questDone && game.region.objective) {
    const obj = game.region.objective;
    if (game.quest.id === "beast") {
      const beast = game.foes.find((f) => f.alive && f.kind === "beast");
      if (beast) goal = { x: beast.x, y: beast.y };
      else if (findPath(game.region, p.x, p.y, obj.x, obj.y)) goal = obj;
    } else if (findPath(game.region, p.x, p.y, obj.x, obj.y)) {
      goal = obj;
    }
  }
  if (goal === game.region.exit) {
    let best = Infinity;
    for (const it of game.region.items) {
      if (it.taken) continue;
      // Skip gear no open path reaches (rubble without a pick, chasm
      // without a rope): the exit is always reachable, the cache may not be.
      const itemPath = findPath(game.region, p.x, p.y, it.x, it.y);
      if (itemPath === null) continue;
      // Distance is the WALK, not the crow's flight: a charm 10 tiles
      // away across a chasm is 42 steps of road, and pricing it at 10
      // made the climber oscillate between the exit and the cache.
      const d = itemPath.length;
      // Hurt climbers push on: a far cache is not worth bleeding for.
      if (p.hp <= 15 && d > 10) continue;
      if (d < best) { best = d; goal = { x: it.x, y: it.y }; }
    }
  }
  return autopilotStep(game, goal);
}
