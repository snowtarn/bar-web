// A game's size by its teams: "1v1" (two players), "small" (2v2 to 4v4, also uneven teams of up
// to 4 a side) or "large" (a team of 5 or more, and every game of three or more teams,
// free-for-alls among them). The automatic size tag (tags.ts) and the scraper's rotation
// through the sizes class games the same way.

export const SIZES = ["1v1", "small", "large"] as const;
export type Size = (typeof SIZES)[number];

const SMALL_TEAM = 4; // the most players in a team of a small game

export function sizeOf(teamSizes: number[]): Size {
  const teams = teamSizes.filter((n) => n > 0);
  if (teams.length >= 3 || Math.max(0, ...teams) > SMALL_TEAM) return "large";
  return teams.reduce((a, b) => a + b, 0) === 2 ? "1v1" : "small";
}
