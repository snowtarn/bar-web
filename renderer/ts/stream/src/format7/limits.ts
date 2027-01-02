// How much a recording may ask for. Its counts are checked against these before memory is taken or a
// loop is started: a damaged file, or one made to do harm, ends in an error and not in a page that
// hangs. No game that we have, an hour long or of 8,000 units, comes to more than a quarter of one.

/** Values in the columns of one file, all of them together. */
export const MAX_VALUES = 1 << 26;
/** Rows of a table of records in one file. */
export const MAX_ROWS = 1 << 20;
/** Entries gone through in every frame: lives of units, teams, builders, radar contacts. */
export const MAX_ENTRIES = 1 << 17;
/** Ids of types and teams: the interface's records have 16 bits for them. */
export const MAX_IDS = 1 << 16;
/** The render interface's block: 25 MB on a small map, most of the rest is the largest maps' heights. */
export const MAX_BLOCK_BYTES = 1 << 29;
export const MAX_CHUNKS = 10_000;
export const MAX_ALLY_TEAMS = 256;

/** `value`, or an error for one that is no count of `what` up to `limit`. */
export function atMost(limit: number, value: number, what: string): number {
  if (value >= 0 && value <= limit) return value;
  throw new Error(`${value} ${what}: a recording has ${limit} at most`);
}
