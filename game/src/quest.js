// quest.js — one quest per seed, one true clue, two decoy rumors.
// One job: decide what this mountain asks of you, and make the true clue
// checkable in code (the clue names the quest's region and the gear it
// needs; a rumor never matches both).
export const QUESTS = {
  relic: {
    id: "relic",
    name: "RECOVER THE RELIC",
    region: 6,
    regionName: "Shrine",
    gear: "rope",
    gearName: "Rope",
    goal: "Take the Sun Relic from the Shrine, then reach the Summit.",
    objective: "the Sun Relic",
  },
  curse: {
    id: "curse",
    name: "BREAK THE CURSE",
    region: 7,
    regionName: "Cursed Hollow",
    gear: "charm",
    gearName: "Warding Charm",
    goal: "Break the curse at the Hollow stone, then reach the Summit.",
    objective: "the curse-stone",
  },
  beast: {
    id: "beast",
    name: "DRIVE OUT THE BEAST",
    region: 8,
    regionName: "Beast Den",
    gear: "spear",
    gearName: "Spear",
    goal: "Drive the Mountain Beast from its den, then reach the Summit.",
    objective: "the Mountain Beast",
  },
};

const QUEST_ORDER = ["relic", "curse", "beast"];

export function questForSeed(seed) {
  const n = (Number(seed) >>> 0) % 3;
  return QUESTS[QUEST_ORDER[n]];
}

// The TRUE clue: carved on the cairn in region 3. Names region + gear.
export function trueClue(quest) {
  return `CAIRN: "${quest.name} — ${quest.objective.toUpperCase()} WAITS IN REGION ${quest.region} (${quest.regionName.toUpperCase()}). BRING ${quest.gearName.toUpperCase()}."`;
}

export function clueShort(quest) {
  return `TRUE CLUE: ${quest.objective} in R${quest.region} ${quest.regionName} — bring ${quest.gearName}`;
}

// Two decoy rumors: each names a WRONG region or a WRONG gear, never both right.
export function decoyRumors(quest, rng) {
  const others = QUEST_ORDER.filter((q) => q !== quest.id).map((q) => QUESTS[q]);
  const r1 = others[0];
  const r2 = others[1];
  const pool = [
    { text: `RUMOR: "${r1.objective} lies in region ${r1.region} — bring ${quest.gearName}."`, verified: false },
    { text: `RUMOR: "${quest.objective} waits in region ${r1.region} — bring ${r1.gearName}."`, verified: false },
    { text: `RUMOR: "A shepherd swears the ${quest.objective} is in region ${r2.region}."`, verified: false },
    { text: `RUMOR: "The ${r2.objective} is yours if you carry ${quest.gearName}."`, verified: false },
  ];
  return rng.shuffle(pool).slice(0, 2);
}

// Verify a clue string is the true one: it must name the quest region AND gear.
export function isTrueClue(quest, text) {
  if (typeof text !== "string") return false;
  const upper = text.toUpperCase();
  return upper.includes(`REGION ${quest.region}`) && upper.includes(quest.gearName.toUpperCase());
}
