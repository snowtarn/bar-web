// How worn and scorched a unit looks, as BAR's unit shader has it (cus_gl4, its health texturing):
// more as its health falls, and a scavenger's from the start. The shaders are include/unit-wear.

/** How a definition's units wear: from `least` on, or not at all. */
export interface WearRule {
  worn: boolean;
  least: number;
}

const UNITS: WearRule = { worn: true, least: 0 };
/** BAR's baseVertexDisplacement of its scavenger units. */
const SCAVENGERS: WearRule = { worn: true, least: 0.4 };
/** Raptors bleed instead, which is not drawn. */
const RAPTORS: WearRule = { worn: false, least: 0 };

export function wearRule(unitName: string): WearRule {
  if (/raptor/i.test(unitName)) return RAPTORS;
  return /_scav$/i.test(unitName) ? SCAVENGERS : UNITS;
}

/**
 * The wear, 0 (as new) to 2, of a unit at `health` (a share of its maximum) whose build progress is
 * `built`: a building half built has at most half its health and is not worn by that.
 */
export function wearOf(rule: WearRule, health: number, built: number): number {
  if (!rule.worn) return 0;
  const damage = 1 - Math.min(1, health / Math.max(built, 1e-6));
  return ((damage + rule.least) * 2) / (2 - rule.least);
}

/** Units of different ids are worn in this many different patterns. */
const PATTERNS = 64;
const LEVELS = 127; // per 1 of wear
const TEAMS = 256;

/** Units of different ids look different in this many ways, a multiple of PATTERNS: all a float holds. */
const UNITS_APART = 256;

/**
 * The same with the unit's own number above, worn or not (the looks being tried out). Its lowest part
 * is the pattern it is worn in.
 */
export function teamWearAndUnit(team: number, wear: number, id: number): number {
  return packed(team, levelOf(wear), id % UNITS_APART);
}

/** A model instance's team with its unit's wear packed above it; the shaders take it apart. */
export function teamAndWear(team: number, wear: number, id: number): number {
  const level = levelOf(wear);
  return level === 0 ? team : packed(team, level, id % PATTERNS);
}

const levelOf = (wear: number) => Math.round(Math.min(wear, 2) * LEVELS);
const packed = (team: number, level: number, pattern: number) =>
  team + TEAMS * (level + TEAMS * pattern);
