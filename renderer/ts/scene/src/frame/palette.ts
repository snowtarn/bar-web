// Colours used until the game's own arrive: 16 saturated team colours, and the sky.

export const TEAM_COLOURS: readonly (readonly [number, number, number])[] = [
  [0.1, 0.4, 1.0],
  [1.0, 0.15, 0.1],
  [0.1, 0.9, 0.2],
  [1.0, 0.85, 0.05],
  [0.9, 0.1, 0.9],
  [0.05, 0.9, 0.95],
  [1.0, 0.5, 0.0],
  [0.5, 0.15, 1.0],
  [0.3, 0.6, 1.0],
  [1.0, 0.3, 0.55],
  [0.5, 1.0, 0.1],
  [1.0, 1.0, 0.3],
  [1.0, 0.3, 1.0],
  [0.2, 1.0, 0.7],
  [0.8, 0.3, 0.0],
  [0.3, 0.05, 0.6],
];

export const SKY: readonly [number, number, number] = [0.05, 0.06, 0.08];

export function teamColour(team: number): readonly [number, number, number] {
  return TEAM_COLOURS[team % TEAM_COLOURS.length];
}
