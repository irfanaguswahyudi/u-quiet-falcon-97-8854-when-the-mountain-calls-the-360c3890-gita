// input.js — keyboard turns.
// One job: translate keys into game actions. Arrows and HJKL move,
// '.' waits, X cycles stance, F throws oil+torch, B rings the bell,
// R eats rations, U uses herbs (H is move-left in HJKL, so herbs
// can never live on H), T aims (rotates facing for the oil throw,
// no turn spent), Q toggles the pass map, M mutes,
// Enter starts, R restarts after death. One keypress = one turn.
import { moveDir, waitTurn, cycleStance, throwOil, ringBell, eatRations, useHerbs, startRun } from "./game.js";

const MOVE_KEYS = {
  ArrowUp: "up", ArrowDown: "down", ArrowLeft: "left", ArrowRight: "right",
  k: "up", j: "down", h: "left", l: "right",
  K: "up", J: "down", H: "left", L: "right",
  w: "up", s: "down", a: "left", d: "right",
  W: "up", S: "down", A: "left", D: "right",
};

export function handleKey(game, key, audio) {
  if (audio) audio.ensure();
  if (key === "Enter") {
    if (game.mode === "title") { startRun(game); if (audio) audio.play("bell"); return true; }
    return false;
  }
  if (key === "m" || key === "M") {
    game.muted = !game.muted;
    if (audio) audio.setMuted(game.muted);
    return true;
  }
  if (key === "q" || key === "Q") {
    if (game.mode === "play") game.mode = "questmap";
    else if (game.mode === "questmap") game.mode = "play";
    return true;
  }
  if (game.mode === "dead" || game.mode === "win") {
    if (key === "r" || key === "R") return "restart";
    return false;
  }
  if (game.mode !== "play") return false;
  if (MOVE_KEYS[key]) {
    const ok = moveDir(game, MOVE_KEYS[key]);
    if (ok && audio) audio.play("step");
    return ok;
  }
  if (key === ".") return waitTurn(game);
  if (key === "x" || key === "X") return cycleStance(game);
  if (key === "t" || key === "T") {
    // Aim: rotate facing clockwise so the orange burn tile can be
    // pointed where the player wants it. Without this, facing only
    // changed by moving — a foe beside you made some throws
    // impossible to aim at all. Aiming is free; throwing costs the turn.
    const [fx, fy] = game.player.facing;
    game.player.facing = [-fy, fx];
    return true;
  }
  if (key === "f" || key === "F") { const ok = throwOil(game); if (ok && audio) audio.play("fire"); return ok; }
  if (key === "b" || key === "B") { const ok = ringBell(game); if (ok && audio) audio.play("bell"); return ok; }
  if (key === "r" || key === "R") return eatRations(game);
  if (key === "u" || key === "U") return useHerbs(game);
  if (key === "1") { game.player.stance = "HOLD"; return true; }
  if (key === "2") { game.player.stance = "GUARD"; return true; }
  if (key === "3") { game.player.stance = "FALL BACK"; return true; }
  return false;
}

export function attachInput(canvas, getGame, audio, onRestart) {
  window.addEventListener("keydown", (ev) => {
    if (ev.key === "Tab") ev.preventDefault();
    const res = handleKey(getGame(), ev.key, audio);
    if (res === "restart" && onRestart) onRestart();
  });
  canvas.addEventListener("click", () => {
    if (audio) audio.ensure();
    const game = getGame();
    if (game.mode === "title") startRun(game);
  });
}
