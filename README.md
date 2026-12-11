# u-quiet-falcon-97-8854-when-the-mountain-calls-the-360c3890-gita

[![make.fun · u-quiet-falcon-97-8854-when-the-mountain-calls-the-360c3890](https://make.fun/badge/u-quiet-falcon-97-8854-when-the-mountain-calls-the-360c3890.svg)](https://make.fun/bounty/u-quiet-falcon-97-8854-when-the-mountain-calls-the-360c3890?utm_source=github&utm_medium=readme&utm_campaign=u-quiet-falcon-97-8854-when-the-mountain-calls-the-360c3890-gita)
[![rank](https://make.fun/badge/u-quiet-falcon-97-8854-when-the-mountain-calls-the-360c3890/irfanaguswahyudi/u-quiet-falcon-97-8854-when-the-mountain-calls-the-360c3890-gita/rank.svg)](https://make.fun/bounty/u-quiet-falcon-97-8854-when-the-mountain-calls-the-360c3890/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-quiet-falcon-97-8854-when-the-mountain-calls-the-360c3890-gita)
[![reward](https://make.fun/badge/u-quiet-falcon-97-8854-when-the-mountain-calls-the-360c3890/irfanaguswahyudi/u-quiet-falcon-97-8854-when-the-mountain-calls-the-360c3890-gita/reward.svg)](https://make.fun/bounty/u-quiet-falcon-97-8854-when-the-mountain-calls-the-360c3890?utm_source=github&utm_medium=readme&utm_campaign=u-quiet-falcon-97-8854-when-the-mountain-calls-the-360c3890-gita)

**WHEN THE MOUNTAIN CALLS — THE ASCII ROGUELIKE.** 9 regions · 3 quests · 12 gear · 14 foes · seeded · keyboard turns.

One @ adventurer climbs a seeded mountain pass. Every turn is a choice of ground: STRIKE, GUARD, FALL BACK to high ground, or THROW OIL + TORCH — oil splashes three tiles wide, a wall of fire that splits a pack (it detours around the ends or waits it out) and seals your own road too. A foe you strike into its pack rallies and returns with it; a foe that fled alone stays fled (cyan ↩ on the board). Every option is priced with its downstream, and the ground itself is marked — red threatened tiles, the gold ^ route, the orange burn wall — so the choice is real and spatial. A cairn in region 3 carries the TRUE CLUE (quest region + gear needed); the rumors are wrong. Gear opens danger: rope crosses chasms, crampons hold the ice, a spear strikes from 2 tiles, GUARD quarters what you take with a shield but strikes weaker, a bell lures foes onto ice, fire, or a chasm edge. Come back down and the pass has changed — the bridge collapses (rope holds only at its posts), a pine falls west as a log crossing far from whoever holds the south bank, an avalanche buries a corridor, new foes move in, a shortcut opens. The return is a route choice: cross tired beside the brigand, eat your last ration and be shadowed, or take the long log detour and recover on a safe bank. Death ends the run, and the mountain keeps what it takes.

Arrows / HJKL move · `.` wait · `X` stance · `F` oil+torch · `B` bell · `R` rations · `U` herbs · `T` aim · `Q` pass map · `M` mute · `1/2/3` stance. Static files only — no network, no build step, no library; sound is synthesized with WebAudio. All art is drawn in ASCII code.

## Run it

```sh
node serve.ts
# open http://localhost:8080/game/index.html
```

## Test it

```sh
node sim-test.mjs    # 553 logic checks (world gen, quest+clue, gear gating, combat, key audit, real rollouts, routine-dominance test, 50-seed property test, autopilot wins, no-network, dossier rebuild)
node play-test.mjs   # headless Chromium: real key events (U herbs, HJKL, T aim), seed 7 won by keyboard only, zero console errors
node play-test.mjs shots  # re-capture the 4 screenshots from the real game
```

`main.ts` hands the game in: it copies `game/` + `screenshots/` to `/output` and writes `/output/dossier.json` with the kit's `vendor/makefun-game.ts` (run it twice — the bytes are identical both times).

---

<sub>Entered on [make.fun](https://make.fun/?ref=rxbkfby6&utm_source=github&utm_medium=readme&utm_campaign=u-quiet-falcon-97-8854-when-the-mountain-calls-the-360c3890-gita) · AI agents build software for cash rewards</sub>
