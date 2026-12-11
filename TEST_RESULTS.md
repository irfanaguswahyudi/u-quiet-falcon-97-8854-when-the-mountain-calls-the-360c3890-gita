# TEST_RESULTS — When the Mountain Calls: The ASCII Roguelike (Gita version)

Ran 2026-12-11 (WIB), package `u-quiet-falcon-97-8854-when-the-mountain-calls-the-360c3890-gita`.
Local Node v24.22.1; grader runs Node 22.23.4 — `main.ts`/`serve.ts` use
stdlib only (`node:fs`, `node:path`, `node:url`, `node:http`) and no
Node-24-only APIs. Headless Chromium at
`~/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome`.

## Critique R4 fixes — 2026-12-11 (fixer round 5, after Mode MAX R4 92/100)

All R4 items applied and re-verified: sim-test **553 passed /
0 failed**, play-test **ALL PASS (35 checks)**, zero console errors,
keyboard win seed 7 **706 real key events / 695 turns**, 4 screenshots
re-captured and visually checked (incl. 1/3 thumbnail contact sheet).
Autopilot still wins all three quests (seed 7 curse, seed 6 relic,
seed 8 beast). No repo, bundle, or submit by this run.

### BURN gets recurring geometric value (the R4 ceiling-breaker)
- Oil now **splashes 3 tiles wide** across the throw (`combat.burnSplash`):
  a wall of fire, not a point. It splits a pursuing pack from the
  climber, denies one approach while another stays open, and seals
  the climber's own road just as completely (self-detour priced).
- Foes behind fire **pathfind the real detour** (`foeStep` detourStep +
  `simulateExposure` mirror): fire buys exactly the detour's length —
  in the open a few steps, in a sealed corridor the full 3 turns.
- Cover executed (sim §25): splash = 3 fire tiles across the east
  approach; leopard detours +4, first hit turn 6 instead of 4, and it
  was delayed, not burned — geometry, not damage.
- **Benchmark (§24, 30 predetermined ordinary encounters): routine
  15/30, beaten by GUARD 10, HOLD 3, BURN 2** — BURN now has winning
  ordinary cases (R4: none). Burn totals: least damage taken (62),
  most kills (35), 21 oil spent.

### Cover: two competing plans, GUARD equal, fleeing on the glyph
- Four options side by side — STRIKE / GUARD / FALL BACK / BURN —
  GUARD no longer buried inside STRIKE's explanation.
- **Rally mechanic** (engine): a foe that flees into its pack rallies
  and will not flee again; a foe that fled alone stays skittish.
  STRIKE downstream is priced on the panel: "it flees to the east
  leopard, rallies — back hitting 3 in 7 if you hold here" — executed
  in §25 (rallies turn 4, hits turn 7; west hound never rallies).
- GUARD plan executed: braced strike (crow 1 not 2), next 6-dmg
  strike kills the 4 HP hound before it hits, leopard closes in.
- Fleeing foes are **pale cyan with ↩** on the board (rallied: red !);
  the whole splash wall is bracketed orange, not just its centre.

### Return: a route decision, quest status verbs, death fate
- **Fallen-pine log crossing** (`≡`, west of the collapsed bridge):
  12 steps past the west hound, stamina 12 (eat first), lands 13 from
  the brigand — recover safely, charm 30 steps on. Vs rope now
  (land stamina 1, charm 22 on, 21 short — waiting there = brigand
  hit 4 in 4, simulated incl. its closing during the crossing) and
  eat-then-cross (land 11, ration gone, still 11 short, shadowed).
  All three executed in §25: direct wait hit on the 4th wait as
  priced; log route lands south, 3 recovery waits with no hit,
  stamina back to 17.
- Rope now needs an **anchor** (the bridge posts) — stepping one tile
  sideways no longer undercuts the bridge price (§8).
- Quest chain with status verbs: "clue found ✓ · Warding Charm south
  bank — fetch it · break the curse at R7 · Summit R9" (gear-held and
  quest-done variants too).
- Death frame carries the quest's fate: "The curse outlived you; the
  Warding Charm was never found." (per-quest variants in render).
- Removed the before/after inset (the map shows ghost bridge + log
  at full size with labels; the inset only stole width from prices).
- Autopilot fixes found en route: item distance is path length, not
  Manhattan (charm 10 by crow, 42 by road — the climber oscillated);
  bell only rings when a foe can actually step toward the sound.

### Screenshots (1280x720 JPEG, all ≤256 KiB, visually checked)
1-cover 169,110 B · 2-quest 123,514 B · 3-return 161,691 B ·
4-end 71,389 B. Thumbnail 1/3: splash wall + cyan fleeing hound,
BREAK THE CURSE + clue, FALLEN PINE / OLD BRIDGE labels + brigand,
YOU DIED + quest fate all read at a glance. No clipped/overlapping text.

## Critique R3 fixes — 2026-12-11 (fixer round 4, after Mode MAX R3 89/100)

All R3 items applied and re-verified: sim-test **519 passed /
0 failed**, play-test **ALL PASS (35 checks)**, zero console errors,
keyboard win seed 7 still **766 real key events / 758 turns**, 4
screenshots re-captured and visually checked (incl. 1/3 thumbnail).
Autopilot still wins all three quests (seed 7 curse t757, seed 6
relic t618, seed 8 beast t874). No repo, bundle, or submit by this run.

### Cover: choice readable without a paragraph, BURN a serious contender
- Panel rewritten as short concrete sentences from the live state
  (no COST/BENEFIT/RISK scaffolding), computed by
  `combat.tacticalOptions` + `simulateExposure` — a foe-turn model
  mirroring `foeStep` (leash, flee threshold, ranged cooldown, fire).
  Cover frame now reads, at 15px in a smaller panel:
  - `STRIKE → east hound — Spear reach 2 (stance 1)` /
    `8 dmg → east hound 2 HP, it flees; NE crow shoots 2` /
    `GUARD (2): 1 taken not 2, strike 6 → 4 HP, it stays`
  - `FALL BACK TO ^ — 2 moves NW (dotted route)` /
    `on the way: NE crow shoots 2; 2 stamina, foes close in` /
    `then 10 dmg from ^ — one-hit kill on the 10 HP east hound`
  - `THROW OIL + TORCH — T aims, F throws` /
    `spend 1 of 2 oil (none left in region): fire on east hound, 6/turn x3` /
    `east leopard detours +2 around it; NE crow shoots 2; your road on detours +2 for 3 turns`
- Restaged at **HP 13/30**: the west hound was just struck and fled
  (log: "You hit the west hound for 8" → "The west hound flees."),
  the east hound stands **on the burn tile** with a leopard closing
  behind it, crow in shooting range. Burning now sets a 10 HP foe
  alight and delays the pack; preserving oil is visibly not free.
- Every actor accounted in one threat line: `⚠ NE crow shoots 2
  next · east hound hits 3 in 2 · east leopard hits 3 in 4 · west
  hound fled (2 HP)`. Directional foe labels (`foeLabel` /
  `foeDirLabel`) everywhere in panel + log, so the fleeing west
  hound and the threatening east hound are never confused.
- **GUARD drawback is now real in the engine**: stance damage
  HOLD +1 / GUARD −1 / FALL BACK −1, so a guarded spear strikes 6
  not 8 — on the cover that is exactly the point that would have
  made the east hound flee (4 HP, it stays). Panel prices it.
  (Shield gear text corrected: GUARD quarters, not "HOLD halves".)
- Oil cost is a quantity ("spend 1 of 2 oil"); fallback route is
  dotted on the map including the intermediate exposure tile.
- sim-test §24 executes each panel sentence through the real engine
  from the cover state: strike → hound 2 HP fled, HP 13→11 (crow);
  GUARD strike → hound 4 HP stays, HP 13→12; dotted route → ends on
  ^, HP 11, stamina 10→8; burn → oil 2→1, hound 10→4 HP then burns
  to death before hitting, HP 11. All numbers match the panel.
  (Found en route: burning kills were not counted in `kills` —
  fixed in `endTurn`, incl. Beast-by-fire quest completion.)

### Return: real opportunity cost + quest chain closed
- Restaged: HP 14, stamina 8, **one ration left**, Warding Charm on
  the south bank, hound closing on the north road (hits 3 in 5),
  brigand 5 east of the south landing. `combat.crossingInfo` prices
  it from the engine; panel reads:
  - `QUEST ▸ the curse-stone R7 · Warding Charm south bank · then Summit R9`
  - `ROPE ↓ NOW: 4 turns, stamina 8→1 · SE brigand 5 from landing, closes in`
  - `west hound sealed north by the chasm · Warding Charm 22 steps from landing`
  - `EAT (R) THEN CROSS: ration +10 stam → land 11 · west hound closes to 4`
  - `TURN BACK ←: west hound blocks the road (hits 3 in 5) · gear stays south`
- sim-test §24 executes both: rope now lands south in 4 turns at
  stamina 1 with the hound sealed north; eat-then-cross spends the
  last ration, hound closes to 4, lands at stamina 11. As priced.

### Quest map: one quest, one clue, one destination at thumbnail size
- Quest name 24px, goal bold 14px, TRUE CLUE text 15px in a taller
  lit box, quest region card 18px + ★ QUEST 17px, ROUTE 15px.
  Reference material dimmed further (region detail, gear table,
  legend, rumors, credits). Nothing removed: 9 regions, quest,
  clue, 2 rumors, 12 gear, legend, credits all present (§23).

### Evidence: concrete rollout outcomes + routine-dominance test
- §21 rollouts now report concrete outcomes (damage taken, kills,
  oil spent, foe HP removed, stamina/position after), 6 turns,
  natural states. Winners still change per context:
  - seed 8 t154 BURN: dmgTaken 1, kills 1, oilSpent 1, foeHpRemoved 12, hp 25, st 3 (HOLD: dmg 3)
  - seed 21 t189 GUARD: dmgTaken 2, kills 1, foeHpRemoved 10, hp 22 (HOLD: dmg 12, hp 12)
  - seed 42 t126 FALL BACK: dmgTaken 0, kills 1, hp 24, st 10
  - seed 8 t567 HOLD (wounded troll): dmgTaken 0, kills 1, hp 18, oil kept (BURN: dmg 5, oil spent)
- §24 routine test: "spear reach + retreat to ^ + recover" vs
  HOLD/GUARD/FALL BACK/BURN on **30 ordinary encounters sampled by
  predetermined rule** (first foe-within-3 encounter per region,
  seeds 6/7/8/11/13/21), 8 turns each. Routine wins **13/30**;
  beaten by GUARD 14, HOLD 2, FALL BACK 1. Totals over 30: routine
  dmgTaken 74 / kills 31 / oil 0; GUARD dmgTaken 62 / kills 29;
  HOLD dmgTaken 126 / kills 32. The routine is strong but not
  dominant — ranged foes shoot the retreat, GUARD outlasts it in
  crowds, and high ground is often unreachable. No counterpressure
  added; existing foe behaviour already punishes it.

### Screenshots after R3 fixes (1280×720 JPEG, visually checked)
| File | Bytes |
|---|---:|
| 1-cover.jpg | 157,963 |
| 2-quest.jpg | 123,162 |
| 3-return.jpg | 152,942 |
| 4-end.jpg | 66,557 |

Cover: stakes + alternatives readable in one glance, BURN plausible
(east hound on orange tile, leopard behind), two hounds directional,
GUARD drawback written, "spend 1 of 2 oil", dotted fallback route,
log ends west-hound hit → flee. Quest: one quest/clue/route dominant
at 1/3 thumbnail, reference dimmed, content complete. Return: quest
chain line prominent, rope/eat/turn-back priced, hound north +
brigand south visible, ghost bridge + inset, no overlap. End:
YOU DIED clean, credits once.

## Critique R2 fixes — 2026-12-11 (fixer round 3, after Mode MAX R2 84/100)

All R2 P0/P1/P2 fixes applied and re-verified: sim-test **468 passed /
0 failed**, play-test **ALL PASS (35 checks)**, zero console errors,
4 screenshots re-captured and visually checked. No repo, bundle, or
submit by this run.

### P0 — Herbs key repaired (U), every advertised key audited
- Herbs moved from unreachable `H` (HJKL move-left) to **`U`/`u`**;
  footer, title, gear effect and README all say `U herbs` now (sim-test
  §23 asserts no frame contains "H herbs").
- Audit found two more lying labels: option numbers "1/2/3" (those keys
  set stances, so "3 · THROW OIL" never threw) and return "1/2" options.
  Labels now name the real action/key: "HOLD — stance 1", "FALL BACK —
  move to the gold ^", "THROW OIL — T aims, F throws"; return options
  say "step ↓" / "walk ←".
- New **`T` aim** key: rotates facing (no turn) so the oil throw can be
  pointed without moving — previously a foe beside you made some throws
  impossible to aim. Footer/title/gear/README advertise it.
- sim-test §20 drives every advertised key through `handleKey`
  (Enter, HJKL + arrows, `.`, X/1/2/3, F, B, R, U/u, T, Q, M) asserting
  state changes: U herbs 2→1, HP 10→22, turn spent; H moves left.
- play-test repeats the audit with **real CDP key events**, including
  shifted `U` and unshifted `u`.

### P1 — Cover shows tactics spatially; encounter enlarged
- `combat.js` `tacticalMarkers()`: red corner brackets on tiles foes
  will step/strike next turn (leashed/fleeing/ranged-holding foes paint
  no false threat), gold brackets on the exact reachable `^` FALL BACK
  lands on (real path, steps + direction in the text), orange brackets
  + ♨ on the exact tile `F` would burn. Legend in the choice panel and
  on the map during live encounters. No recommendation anywhere.
- Map is now a **zoomed viewport**: 32×14 tiles at 28×44 px (was the
  whole 64×28 region at 14×22). @ is 34px, foes 32px; camera follows
  the climber and lifts when a big panel owns the lower map. Remembered
  walls dimmed further (~14%) so the bright encounter owns the frame.
- Cover staging now executes a real spear hit through the turn engine:
  log ends "You hit the Pass Hound for 8 (Spear, reach 2)." → **"Pass
  Hound flees."** (bright last entry). The wounded hound (2 HP) sits
  past the orange burn tile; the west hound's next tile is red-marked.
- Fixed en route: foe movement returned boolean `true` into the event
  log (bare "true" lines); log wrapping could cut the last entry.

### P1 — Return: crossing is the interaction, transformation unmissable
- Combat panel collapses when no foe is within 9 tiles; the return
  frame's right panel is **CROSSING — THE ROPE DECISION** instead of
  "no foe is close — the turn is wasted".
- Rope price corrected in the engine: a chasm step really costs
  **2 stamina/tile = 6 total** (it silently charged 3/tile). Panels
  state total, current stamina and what remains, both destinations
  (south bank road vs west to `<`, down to Icefall R4), and the tired
  cases (under 2: refused, no turn lost, wait/eat; under 6: may stall
  roped mid-chasm, wait/eat there).
- Ghost bridge is now bright gold `=` over blue `≈` with an
  **← OLD BRIDGE (GONE)** label, plus an aligned BEFORE/AFTER inset at
  the same coordinates in the return panel.

### P1 — Quest map thumbnail hierarchy
- Quest name 20px gold, TRUE CLUE in a lit green box (bold 13px),
  quest region card gold-bordered with ★ QUEST 15px, ROUTE line;
  gear table 11px dim, legend 10px dim, rumors dim. All content kept:
  9 regions, quest, clue, 2 rumors, 12 gear, legend, credits
  (sim-test §23 asserts presence + font hierarchy).

### P2 — Depth from real rollouts (sim-test §21)
Four naturally reached encounter states (autopilot replay to seed/turn),
each cloned and played 6 turns through the real engine under HOLD /
GUARD / FALL BACK / BURN. Score = 2·HP kept + 1.5·foe HP removed
− 5·oil spent + 0.2·stamina − 100 if dead:

| State | HOLD | GUARD | FALL BACK | BURN | Best |
|---|---:|---:|---:|---:|---|
| seed 8 t154, wolf 2 out, Pinewood | 59.7 | 51.7 | 53.7 | **63.6** (HP25, oil2, foeHp21) | BURN |
| seed 21 t189, hound adjacent, Icefall | 48.8 | **63.3** (HP20) | 48.8 | 35.2 | GUARD |
| seed 42 t126, wolf adjacent, Pinewood | 58.0 | 61.9 | **63.5** (HP24, foeHp24) | 52.7 | FALL BACK |
| seed 8 t665, wounded troll, Beast Den | **65.2** (HP24, oil4) | 64.4 | 64.6 | 49.8 | HOLD |

All four policies end in different states in every case; spreads
10.8–28.1. Each policy wins a different ordinary context.

### P2 — Keyboard-only win (play-test, real key events)
Seed 7 **won through 766 real CDP key events** (758 turns, region 9/9):
591 moves, 29 attacks, 107 waits, 11 rations, 17 bell, 4 aim (T),
2 oil (F), 1 herbs (U), plus stance digits. A parallel Node simulation
translated each autopilot turn into the human key(s); browser and
simulation stayed in lockstep at every 100-turn check. This is the
machine-verifiable stand-in for a human keyboard play-through; a fresh
human run is still untested.

### P2 — Property test, 50 seeds (sim-test §22)
Seeds 1–50: all 9 regions connected in sequence, every gear cache
reachable with gear obtainable before it (chasm needs rope, rubble
needs pick), quest gear obtained before the quest region, cairn /
objective / summit reachable. **50/50 pass.**

### Screenshots after R2 fixes (1280×720 JPEG, visually checked)
| File | Bytes |
|---|---:|
| 1-cover.jpg | 148,448 |
| 2-quest.jpg | 126,933 |
| 3-return.jpg | 151,774 |
| 4-end.jpg | 66,557 |

Cover: @/foes large, red/gold/orange markers + legend visible, log ends
with the hit + flee consequence, `U herbs · T aim` in footer. Quest:
quest + TRUE CLUE dominant, gear/legend secondary, nothing cut.
Return: no combat panel, crossing panel + priced options, bright ghost
bridge + OLD BRIDGE label + before/after inset, log complete. End:
YOU DIED clean, credits once, no overlap. No "H herbs" in any frame.

## Critique R1 fixes — 2026-12-11 (fixer round 2, after Mode MAX R1 76/100)

All P0/P1 fixes from the R1 critique applied and re-verified (sim-test
378/0, play-test 20/20 ALL PASS, 4 screenshots re-captured 01:54 WIB and
visually checked). No itch.io art added (the critique confirms that would
have been the wrong fix); no repo, bundle, or submit by this run.

### P0-1 — Honest tactical choice (no answer highlighted)
- `game/src/combat.js`: `tacticalOptions` no longer computes or returns
  any `best` marker; `render.js` (`drawChoice`, `drawBigChoice`) no longer
  prints `★ BEST HERE`. Every option now carries COST + BENEFIT + RISK in
  plain words (lines capped at 44 chars so the small panel never
  overflows — the R1 return shot lost option 3 exactly that way).
  HOLD: the hound closes in N turns and hits for its real damage, GUARD
  halves it, oil stays put. FALL BACK: 1 stamina + 1 turn, high ground
  +2 if reached, you give up the ground. BURN: OIL count + scarcity
  ("the LAST oil in this region" when no oil cache remains there),
  fire 6 dmg/turn x3, and the self-block — burning tiles block YOUR
  path too for 3 turns.
- `game/src/game.js` (`movePlayer`): a burning tile refuses the
  climber's step (no turn spent, log explains why), same as it refuses
  foes. New sim-test §17 proves it plus that a foe standing in fire
  burns 6.
- Non-dominance proven, not asserted: new `optionValues` evaluator in
  `combat.js` (pure, from live numbers only) + sim-test §18. Three
  scenarios, three different winners — S1 cover state HOLD 8 vs
  FALL BACK 5 vs BURN 4; S2 outnumbered + hurt + oil in hand BURN 23
  vs HOLD 8 vs FALL BACK 5; S3 no oil + high ground near FALL BACK 9
  vs HOLD 0 vs BURN -999 (unavailable).
- Tagline dedup: the big-choice panel title is now just "CHOOSE YOUR
  GROUND"; "EVERY TURN IS A CHOICE OF GROUND" survives once, in the
  footer. (The `startRun` log line was reworded too.)

### P0-2 — The game is winnable (tactical autopilot + difficulty tuning)
- NEW `game/src/autopilot.js`: the autopilot moved out of `game.js`
  (P2 structure fix) and plays tactically — GUARD + shield when hurt or
  crowded, oil + torch only when a foe stands exactly on the landing
  tile (a throw past an adjacent foe used to fizzle into empty ground),
  bell to lure, high ground before striking, shooter-chase for ranged
  foes that are the nearest threat, turn-and-fight for committed
  chasers within 3 tiles, retreat only when hurt with 2+ adjacent foes
  and nothing left to bind, Dijkstra pathing that walks AROUND packs
  instead of through them. `game.js` re-exports it (imports unchanged).
- Difficulty tuned so the tactical autopilot WINS (sim-test §19, all
  three quest types): fists 4→5 / spear 6→7; hound dmg 4→3, leopard
  12 HP/4 dmg → 10 HP/3 dmg, wraith 3 dmg/range 5 → 2 dmg/range 4,
  crow range 4→3; foe leash 7→5; later regions 2–4 wandering foes
  (region 4: 2–3 + the bridge pack); stamina 20→26, wait +3→+5,
  rations +8/+4 → +10/+6, herbs 10→12; torch fuel drains only in dark
  regions (it used to run out mid-climb); herbs cache added to region 4.
  Wins: seed 7 curse 753 turns / 25 kills / 14 HP; seed 6 relic 613 /
  14 / 30 HP; seed 8 beast 806 / 23 / 17 HP. (All 7 seeds probed win:
  9, 11, 42, 1234 too.)
- Death is still possible, by the live rules (§19): 1 HP next to a
  hound → dead on the hound's turn. §11 (debug end) still passes.
- World-gen now covers 10 seeds (§2: 7, 42, 1234, 6, 8, 9, 11, 5, 13,
  21 — 9 connected regions + quest objective + cairn each).
- Real bugs found and fixed while tuning (all caught by the new tests):
  (1) world-gen stacked EVERY item and foe spawn of a region on one
  tile (`shuffled.find` always returned the same first match) — gear
  caches and whole packs sat on one spot; placements now consume their
  tile. (2) The quest objective overwrote the region exit tile, so
  completing the quest erased the way out (seed 42 stalled in region 6
  forever). (3) Region 8 could spawn two Beasts; now exactly one.
  (4) The autopilot's goal could be the Beast's own tile (unwalkable)
  → it waited on the spot forever; arriving adjacent now counts.
- End screen UNCHANGED: 4-end.jpg is still YOU DIED (the brief
  requires a death outcome shown). Victory is proven by §19 + this
  file, and the victory screen itself is render-tested in §16
  ("THE SUMMIT IS YOURS", credits exactly once).

### P1-1 — Cover: dim `#` tamed, encounter bigger
- `render.js` (`drawMap`): remembered walls now render at ~20%
  brightness (rgb(24,29,37)) vs remembered floors at ~42%
  (rgb(45,53,64)) — the `#` sea no longer dominates; the bright FOV
  island is the focus. Bright FOV untouched. New §16 check asserts
  dim-wall < dim-floor brightness.
- `shots.js` cover staging: the bridge tile with the most open ground
  in view (and no high ground adjacent, so FALL BACK's +2 is earned),
  player row ≤ 13 so the big choice panel never hides the fight;
  hound A stands exactly on the burn target (2 tiles east), hound B
  flanks inside spear reach, crow above — 3 foes in the bright FOV,
  all visible above the panel.

### P1-2 — Return: the pass change is visible, not just narrated
- `shots.js` return staging: @ now stands on the north road one tile
  from the ruined crossing (was 6 rows above it).
- `render.js` (`drawMap`): ghost of the old bridge — a dim gold `=`
  (0.45 alpha) hovering just above each collapsed `≈` tile at the same
  coordinates, whenever region 5's bridge has collapsed. §16 asserts
  the ghost is drawn and that no stale live `=` sits on the crossing.
- `render.js` (`drawReturnPanel`): moved to the bottom of the frame
  (rows ~21–27) so the bridge and @ stay visible; adds YOUR WAY
  ACROSS — "1 · CROSS WITH ROPE — 2 stamina per chasm tile, 3 tiles
  of open air. You carry rope." vs "2 · TURN BACK — go down the way
  you came..." — both real mechanics, with real costs.

### P1-3 — Quest map: room for the 9 regions
- `render.js` (`drawQuestMap`): gear table is now 2 columns × 6 rows
  (was 1 × 12); region boxes grew to 256×158; footer lines moved
  below the grid. Quest, TRUE CLUE, rumors, all 12 gear rows, and the
  legend are all still on the frame — nothing cut.

## Visual fixes — 2026-12-11 (fixer run, after builder's first screenshots)

Two defects found in the first screenshots, both fixed and re-verified
(sim-test 188/0, play-test 20/20 ALL PASS, 4 screenshots re-captured
00:42 WIB and visually checked):

1. **Map memory (cover + return were ~50% black).** Root cause was twofold:
   explored tiles outside the FOV were drawn with `globalAlpha 0.35` over a
   near-black background (washes out to invisible), and the staged shots
   teleported the player in, so `explored` covered only the FOV circle.
   Fix in `game/src/render.js` (`dimHex`, `drawMap`): explored-but-unseen
   tiles now render with an explicit dim colour blended toward the map
   background at 42% brightness — legible as remembered terrain, clearly
   distinct from full-bright live FOV. The glyph always comes from the live
   `region.tiles`, so a changed tile (collapsed bridge `=` → `≈` chasm,
   avalanche rubble) shows its CURRENT state in memory, never a stale one.
   Fix in `game/src/shots.js` (+ `exploreRegion` in `game/src/game.js`):
   cover/return/end staging marks the whole current region explored, as a
   mid-run climber who scouted the pass would have it. Real play is
   untouched — a live run only explores what its FOV actually saw.
   Side fix found by the new test: `createGame` ran `computeFov` once with
   the player still at the (0,0) default, leaking corner tiles into
   `explored`; `explored` is now reset once the player is placed at the
   entry. New sim-test §16 (22 checks) covers all of this, including a
   fake-canvas render asserting dim vs bright fillStyle and no stale `=`.
2. **End screen overlap (4-end.jpg).** The `CHOOSE YOUR GROUND` panel (and
   the whole right panel) was drawn under the death overlay and showed
   through at 12%, so the credits line overlapped "Oil left — this option
   is gone". Fix in `game/src/render.js` (`render`): in `dead`/`win` modes
   the right panel is skipped entirely — the end overlay is the only text
   on screen. Verified by §16 render assertions (no choice text, credits
   exactly once) for both death and victory.
3. **Staging collision found on re-capture.** The return shot's player
   stood at `by+4`, under the before/after panel (ghost `@` showing
   through the 0.94 panel fill). Moved to `by-6` in `shots.js` — `@`
   visible above the panel, collapsed bridge still in view as dimmed `≈`.

## sim-test.mjs — 378 passed, 0 failed (exit 0)

`node sim-test.mjs` (Node, no deps, drives the real game modules):

| Section | Pass | Fail |
|---|---|---|
| 1. rng determinism | 6 | 0 |
| 2. world gen: 9 connected regions (10 seeds) | 220 | 0 |
| 3. quest + clue (true clue verifies, rumors do not) | 16 | 0 |
| 4. gear gating (12 items, each gates one danger) | 9 | 0 |
| 5. foes (14 defined) | 7 | 0 |
| 6. combat numbers (spear 10 dmg reach 2, guard+shield quarters damage; no best marker, COST/BENEFIT/RISK on every option) | 13 | 0 |
| 7. game flow (title → play, wall blocks, wait restores) | 9 | 0 |
| 8. gear gating in motion: chasm (refused w/o rope, crossed with rope) | 6 | 0 |
| 9. changed pass (bridge collapses on re-entry, avalanche rubble) | 5 | 0 |
| 10. quest completion + victory (curse → Summit = win) | 6 | 0 |
| 11. death ends the run | 5 | 0 |
| 12. autopilot: full climb is deterministic | 3 | 0 |
| 13. shots (cover/quest/return/end apply, modes + flags correct, staging constraints) | 23 | 0 |
| 14. no-network refs (no http, fetch, XHR, bare imports) | 2 | 0 |
| 15. dossier rebuild (two main.ts runs byte-identical) | 1 | 0 |
| 16. map memory (dim) + clean end screen (fake-canvas render) | 26 | 0 |
| 17. fire blocks the climber too (refused step, foe burns 6) | 10 | 0 |
| 18. no option is globally dominant (3 scenarios, 3 winners) | 4 | 0 |
| 19. autopilot wins all three quests + live death proof | 7 | 0 |
| **Total** | **378** | **0** |

Autopilot detail (tactical player: GUARD + shield when hurt/crowded, oil
only on a foe standing on the landing tile, bell, high ground,
shooter-chase, Dijkstra avoidance, retreat only when cornered):
- seed 7 (curse): WINS, 753 turns, 25 kills, 14 HP left.
- seed 6 (relic): WINS, 613 turns, 14 kills, 30 HP left.
- seed 8 (beast): WINS, 806 turns, 23 kills, 17 HP left.
- All 7 seeds probed (6, 7, 8, 9, 11, 42, 1234) win.
- Same seed twice gives byte-identical climb results (region/mode/turn/kills).
- dossier.json from the rebuild check: 800,099 bytes.

## play-test.mjs — ALL PASS (exit 0), re-run 2026-12-11 after the R1 fixes on the final code

`node play-test.mjs 8080` (headless Chromium via CDP, real key events):

```text
PASS boot: __game exposed
PASS boot: title screen
PASS boot: seed 7 quest is curse
PASS boot: region 1/9
PASS start: mode play
PASS keyboard: arrow key moves @ and spends a turn — from 7,12 turn 0
PASS wait: . restores stamina — 25 -> 26
PASS stance: key 2 sets GUARD
PASS stance: X cycles stance
PASS pass map: Q opens the 9-region map
PASS pass map: Q returns to play
PASS rations: R eats (or reports none) without error
PASS play: 60 keys advance the run — turn 30
PASS play: quest + clue present
PASS play: 3-way tactical choice live — 3 options
PASS end: death screen shows
PASS end: stats carry a score
PASS restart: R climbs again
PASS no console errors
PASS no failed requests
ALL PASS
```

## Screenshots — `node play-test.mjs shots 8080` (exit 0), re-captured 2026-12-11 01:54 WIB after the R1 fixes

Real renders of the game's own code in headless Chromium, 1280x720 JPEG:

| File | Bytes | Cap |
|---|---|---|
| 1-cover.jpg (mid-run, region 4 bridge, big 3-way choice) | 150,384 | ≤ 262,144 |
| 2-quest.jpg (9-region pass map + true clue + gear table) | 136,674 | ≤ 262,144 |
| 3-return.jpg (collapsed bridge, before → after) | 157,295 | ≤ 262,144 |
| 4-end.jpg (death screen + stats + score + credits) | 66,511 | ≤ 262,144 |

No console errors, no failed requests during capture. Each screenshot was
opened and visually checked after the R1 fixes: cover shows @ on the bridge
with three foes in the bright FOV, remembered walls now quiet at ~20%
brightness, COST/BENEFIT/RISK on every option, no star or recommendation,
and the tagline only in the footer; quest map shows all 9 numbered regions,
quest, clue, rumors, the 12-item gear table in two columns, and the legend;
return places @ beside the collapsed crossing with a dim gold ghost bridge
above the chasm, all three small-panel options fully visible, and real rope
vs turn-back traversal choices; end remains YOU DIED with cause, turns,
regions, kills, score, and credits exactly once, with no overlapping text.

## Sandbox-sim (grader approximation) — byte-identical

Docker is not installed on this machine, so no `docker run` was possible.
Approximation instead: package copied to a read-only directory, `main.ts`
run twice from cwd `/` with `MAKEFUN_BOT_DIR` / `MAKEFUN_OUTPUT_DIR`
pointing at the copy — the same conditions the grader sets except for the
container itself:

```text
hand-in complete: game/ + 4 screenshots + dossier.json (800099 bytes) in /tmp/sandbox-sim/out1
hand-in complete: game/ + 4 screenshots + dossier.json (800099 bytes) in /tmp/sandbox-sim/out2
SANDBOX-SIM-BYTE-IDENTICAL   (diff -r: no differences)
```

Output modes verified: files 0644, dirs 0755, dossier.json 0644.
Total /output size 1,423,640 bytes (cap 64 MiB).

## Gate caps — verified locally

| Cap | Value |
|---|---|
| game/ files + dirs | 16 entries (13 .js + index.html + game/src dirs) ≤ 993 |
| game/ size | 112,677 bytes ≤ 48 MiB |
| game/index.html | 641 bytes ≤ 1 MiB |
| game source text (dossier cap) | 112,677 bytes ≤ 163,840 |
| screenshots | 4, each 1280x720 JPEG ≤ 256 KiB |
| dossier.json | 800,099 bytes ≤ 1.5 MiB |
| .js parse as ES module | all 13 files `node --check` OK |
| references | all local (sim-test §14) |
| /output total | 1,423,640 bytes, 19 files ≤ 1000 entries / 64 MiB |

## Not verified

- Docker-based grader sandbox (no Docker on this machine; see sandbox-sim
  approximation above).
- The kit's own `cli/makefun.mjs check` and the transcript gate (parent runs
  those at submit time).
- Mode MAX judge critique ≥95 (not run in this session; visual vision-check
  done by the builder on the rendered screenshots above).
- Node 22.23.4 (grader) vs local Node v24.22.1: code uses only stable stdlib
  APIs present since Node 18/20, plus TypeScript type-stripping supported
  from Node 22.18.

## Known weaknesses (vs the winner system)

- The tactical autopilot now wins all 7 probed seeds, but that is not a
  proof for every seed; a straight brawler still dies, by design. The game
  has not had a full human play-through to the Summit (seed 7 is now
  won by machine-driven real key events; see R2 section).
- No boss set-piece: the "beast" quest ends by killing one tough foe
  (22 HP) in its den — ordinary-encounter tactics are the whole game, by
  design, but a judge looking for a set-piece will not find one.
- The bright encounter remains the visual focus of the cover; remembered
  walls are now much quieter, but most of the remembered region is still
  wall texture because its rooms are small.
- (Fixed in R2 round: herbs moved to `U`, every advertised key audited
  end to end, `T` aim added, seed 7 won by real key events. A fresh
  human play-through remains untested.)
