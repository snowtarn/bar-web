// Made-up index entries in any number (tests and the paged list's measurements; not real
// replays): the fields and sizes of real ones (ids and keys as hashes, a map from a pool
// where a few maps are played most, 2 to 16 players from a pool where a few play most,
// measures, an activity strip), the same for the same seed.
import type { IndexEntry } from "./entry.ts";

const DAY_MS = 86_400_000;
const START = Date.parse("2026-01-01T00:00:00Z");

// A small seeded generator (mulberry32).
export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const hex = (random: () => number, length: number) =>
  Array.from({ length }, () => Math.floor(random() * 16).toString(16)).join("");

// An index from 0 to n - 1, small ones far more often (roughly Zipf's law).
const popular = (random: () => number, n: number) => Math.floor(n ** random()) - 1;

const isoSeconds = (ms: number) => `${new Date(ms).toISOString().slice(0, 19)}Z`;

function made(random: () => number, i: number): IndexEntry {
  const id = hex(random, 32);
  const map = `Made-up Map ${popular(random, 300)}`;
  const side = 1 + Math.floor(random() * 8);
  const teams = [0, 1].map(() =>
    Array.from({ length: side }, () => `[MU]player${popular(random, 20_000)}`),
  );
  const date = START + random() * 330 * DAY_MS;
  const slug = map.toLowerCase().replaceAll(" ", "-");
  return {
    id,
    date: isoSeconds(date),
    uploaded: isoSeconds(date + (1 + random() * 48) * 3_600_000),
    map,
    durationS: 300 + Math.floor(random() * 5_000),
    teams,
    game: `test-${32_000 + (i % 200)}-${hex(random, 7)}`,
    engine: "2026.09.03",
    enhanced: true,
    rec: `../recordings/${id}/2026.09.03/i12-f4-full-${hex(random, 8)}/`,
    thumb: `thumbs/${slug}.jpg`,
    minimap: `maps/${slug}.minimap.br`,
    bytes: {
      recording: Math.floor(random() * 80_000_000),
      first: Math.floor(random() * 5_000_000),
    },
    measures: {
      dpm: Math.floor(random() * 60_000),
      tier3: Math.floor(random() * 2),
    },
    activity: Array.from({ length: 24 }, () => Math.floor(random() * 10)),
    interest: Math.round(random() * 1000) / 1000,
    details: `${id}.json`,
  };
}

/** `count` made-up entries; the same seed gives the same entries. */
export function madeUpEntries(count: number, seed = 1): IndexEntry[] {
  const random = seeded(seed);
  return Array.from({ length: count }, (_, i) => made(random, i));
}
