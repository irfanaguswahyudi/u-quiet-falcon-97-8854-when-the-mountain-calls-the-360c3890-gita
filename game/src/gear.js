// gear.js — the twelve tools of the pass.
// One job: define every gear item and the one danger it opens. Gear is
// the game's decision layer: each ordinary encounter has at least two
// viable approaches, and which ones are open depends on what you carry.
export const GEAR = [
  { id: "torch",   name: "Torch",          glyph: "i", danger: "Darkness",      gates: "Light in the dark — without it your sight shrinks to 3 tiles.", effect: "FOV 9 in dark; burns 1 fuel / turn." },
  { id: "rope",    name: "Rope",           glyph: "§", danger: "Chasm",         gates: "Cross chasm tiles on a rope line; without it a chasm is death.", effect: "Step onto chasm tiles (2 stamina / tile)." },
  { id: "crampons",name: "Crampons",       glyph: "‡", danger: "Ice",           gates: "Walk ice without sliding; without them you slide on and can slide into a chasm.", effect: "No slide on ice." },
  { id: "oil",     name: "Oil Flask",      glyph: "o", danger: "Burning",       gates: "Oil + torch sets a tile alight; foes in fire burn 6 / turn.", effect: "3 throws. T aims, F throws at the facing tile." },
  { id: "spear",   name: "Spear",          glyph: "/", danger: "Reach",         gates: "Attack from 2 tiles away — strike across a chasm edge or over ice.", effect: "Reach 2, damage 7." },
  { id: "shield",  name: "Shield",         glyph: ")", danger: "Heavy blows",   gates: "Block: GUARD quarters damage taken.", effect: "GUARD + shield: quarter damage taken, weaker strike." },
  { id: "rations", name: "Rations",        glyph: "%", danger: "Exhaustion",    gates: "Eat to restore stamina; a tired climber cannot fight or climb.", effect: "Press R: +10 stamina, +6 HP. 3 uses." },
  { id: "herbs",   name: "Herbs",          glyph: "*", danger: "Wounds",        gates: "Bind a wound mid-fight instead of retreating.", effect: "Press U: heal 12 HP. 3 uses." },
  { id: "pick",    name: "Pick",           glyph: "P", danger: "Rubble",        gates: "Clear rubble that blocks a corridor — or open a shortcut.", effect: "Walk into rubble to clear it (1 turn)." },
  { id: "bell",    name: "Bell",           glyph: "♪", danger: "Ambush",        gates: "Ring to lure foes toward you — pull them onto ice, fire or a chasm edge.", effect: "Press B: foes within 6 tiles move toward you." },
  { id: "boots",   name: "Climbing Boots", glyph: "b", danger: "Scree",         gates: "Stand firm on loose scree; without them you slip and lose the turn.", effect: "No slip on scree." },
  { id: "charm",   name: "Warding Charm",  glyph: "?", danger: "Curse",         gates: "Ward the Hollow's curse-drain; without it you bleed 1 HP / 5 turns.", effect: "No curse drain in the Hollow." },
];

export const GEAR_BY_ID = Object.fromEntries(GEAR.map((g) => [g.id, g]));

export function gearById(id) {
  return GEAR_BY_ID[id] || null;
}

// Short table lines for the quest screen: "GEAR -> DANGER it opens".
export function gearTableLines() {
  return GEAR.map((g) => `${g.name.toUpperCase().padEnd(15)} -> ${g.danger.toUpperCase()}`);
}
