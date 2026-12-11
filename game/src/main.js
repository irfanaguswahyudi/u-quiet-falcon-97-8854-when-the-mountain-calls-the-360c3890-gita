// main.js — boot + frame + test hook.
// One job: own the frame. All rules live in game.js, all paint in
// render.js, all keys in input.js.
import { createGame, startRun, currentOptions, threat } from "./game.js";
import { render } from "./render.js";
import { attachInput, handleKey } from "./input.js";
import { AudioSynth } from "./audio.js";
import { applyShot } from "./shots.js";

const canvas = document.getElementById("game");
const ctx = canvas.getContext("2d");

const params = new URLSearchParams(location.search);
const seed = Number(params.get("seed") || 7);
const shot = params.get("shot");

let game = createGame(seed);
const audio = new AudioSynth();
if (shot) {
  applyShot(game, shot, seed);
  if (game.mode === "title") game.mode = "play";
}

function restart() {
  game = createGame(seed);
  if (shot) {
    applyShot(game, shot, seed);
    if (game.mode === "title") game.mode = "play";
  }
  window.__game.game = game;
}

attachInput(canvas, () => game, audio, restart);

function frame() {
  // Live numbers for the HUD: recomputed every frame from the real state.
  game.options = currentOptions(game);
  game.threatTurns = threat(game);
  render(ctx, game);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// ------------------------------------------------------------------ test hook
// Exact shape the headless play-test expects. Every method below calls the
// SAME code path as a real key event — no state shortcuts.
window.__game = {
  get game() { return game; },
  set game(g) { game = g; },
  get state() { return game; },
  seed() { return game.seed; },
  region() { return game.regionN; },
  mode() { return game.mode; },
  hp() { return game.player.hp; },
  turn() { return game.turn; },
  pos() { return { x: game.player.x, y: game.player.y }; },
  gear() { return [...game.player.gear]; },
  quest() { return { id: game.quest.id, name: game.quest.name, region: game.quest.region, done: game.questDone }; },
  clue() { return game.clue; },
  clueFound() { return game.clueFound; },
  log() { return game.log.slice(); },
  foes() { return game.foes.filter((f) => f.alive).map((f) => ({ kind: f.kind, x: f.x, y: f.y, hp: f.hp })); },
  threat() { return game.threatTurns; },
  options() { return game.options; },
  pressKey(key) {
    const res = handleKey(game, key, audio);
    if (res === "restart") restart();
    return true;
  },
  start() { startRun(game); return true; },
  version: "mountain-1",
};
