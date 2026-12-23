// How exactly a format 7 recording keeps each kind of number: the only place that says so. Every
// value is rounded on its own from the exact one, so errors do not add up, and what stands still
// stays where it is. A reader needs none of this: each column says its own step.

export interface Approximation {
  place: number; // units, shots, features, elmos
  turn: number; // units' headings and tilts, turns
  fraction: number; // health and how far built, of 1
  pieceOffset: Kept; // elmos
  pieceTurn: Kept; // turns
  speed: number; // shots, elmos a frame
  vector: number; // events' second place or speed, elmos
  target: number; // where builders work, elmos
  resource: number; // teams' metal and energy
  statistic: number; // sums since the game's start
  radarError: number; // elmos
  soundPlace: number; // elmos
  wind: Kept; // as the game counts it: 0 to about 25
  orderPlace: number; // elmos
  detail: { health: number; experience: number; progress: number; resource: number };
}

/** A value given in some frames: a straight line leads from one to the next, the wind holds. */
export interface Kept {
  step: number;
  within: number; // how far it may be off between them
}

const TURN_UNIT = 1 / 65536;
const FRACTION_UNIT = 1 / 65535;

/** What nobody can see at the closest zoom, neither in a still picture nor as a tremble. */
export const APPROXIMATION = {
  place: 1 / 64,
  turn: 8 * TURN_UNIT,
  fraction: 64 * FRACTION_UNIT,
  pieceOffset: { step: 1 / 16, within: 1 / 16 },
  pieceTurn: { step: 16 * TURN_UNIT, within: 16 * TURN_UNIT },
  speed: 1 / 1024,
  vector: 1 / 256,
  target: 1 / 8,
  resource: 1 / 16,
  statistic: 1,
  radarError: 1 / 16,
  soundPlace: 1,
  wind: { step: 1 / 8, within: 1 },
  orderPlace: 1,
  detail: { health: 1, experience: 1 / 1024, progress: 1 / 1024, resource: 1 / 16 },
} satisfies Approximation;
