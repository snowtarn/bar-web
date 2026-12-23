// One replay's line in the index and its details file (docs/pipeline.md),
// from its recording's manifest, statistics and asset list. Pure: no files.

import type { Manifest, ManifestFile } from "../../../../renderer/ts/stream/src/format/manifest.ts";
import { mapSmf } from "../common/map-smf.ts";
import { activityOf, interestOf, type Measures, measuresOf } from "./rank.ts";

export const INDEX_FORMAT = "bar-replay-index";
export const INDEX_VERSION = 1;

export interface StatsTeam {
  team: number;
  allyTeam: number;
  name: string;
}

export interface StatsEvent {
  frame: number;
  kind: string;
  allyTeam?: number;
  team?: number;
}

// The parts of stats.json (tools/replay/src/stats) the index reads.
export interface Stats {
  frames: { first: number; last: number; perSecond: number };
  binFrames: number;
  teams: StatsTeam[];
  unitsAlive: number[][];
  damageTaken: number[][];
  events: StatsEvent[];
  chat?: unknown[];
}

export interface AssetFile {
  path: string;
  url: string;
  bytes: number;
  group: string;
}

export interface AssetList {
  map?: string;
  files: AssetFile[];
}

// A published recording as the generator found it.
export interface Recording {
  dir: string; // its directory, relative to the site, ending in "/"
  manifest: Manifest; // of any format, as the player has it (read-manifest.ts)
  stats: Stats | null;
  assets: AssetList | null;
  /** When its game started (UTC, ISO 8601), from the replay's own header (publish.json's
   * summary), for a replay whose file name has no start time (one added by a direct link). */
  started?: string | null;
}

export type { Measures };

/** What an entry keeps of its replay's measures: what the landing page reads ("Most action"
 * orders by `dpm`; `tier3` is the card's tech mark and the tech filter). The other measures
 * go into the interest score only. */
export type ListedMeasures = Pick<Measures, "dpm" | "tier3">;

export const listedMeasures = ({ dpm, tier3 }: Measures): ListedMeasures => ({ dpm, tier3 });

export interface IndexEntry {
  id: string;
  date: string | null;
  /** When the replay came into the bucket (the uploader sets it), UTC, ISO 8601. */
  uploaded?: string;
  map: string;
  durationS: number;
  teams: string[][];
  game: string;
  engine: string;
  enhanced: boolean;
  rec: string;
  thumb?: string;
  minimap?: string;
  /** The replay's preview card (card.ts), from replays/. */
  card?: string;
  bytes: { recording: number; first: number };
  /** The measures the page reads; an entry may carry more. */
  measures?: ListedMeasures;
  activity?: number[];
  interest: number;
  details: string;
  /** Its tags (tags.ts), which the list's writer adds. */
  tags?: string[];
}

export interface AheadFile {
  url: string;
  bytes: number;
  kind: "recording" | "assets";
}

export interface Details {
  id: string;
  fileName?: string;
  tier: string;
  formatVersion: number;
  interfaceVersion: number;
  teams: StatsTeam[];
  events: StatsEvent[];
  chatLines: number;
  ahead: AheadFile[];
  /** The replay's entry in the list, for its card where only its id is known. */
  entry: IndexEntry;
}

export interface Index {
  format: string;
  version: number;
  generated: string;
  replays: IndexEntry[];
}

// The site's root and its content store, as seen from replays/ (the index and the details).
const SITE_ROOT = "../";
const CONTENT = "content/";

// The map's own files the generator made (thumbs.ts), from replays/.
export interface MapFiles {
  thumb: string;
  minimap: string;
  minimapBytes: number;
}

const FILE_DATE = /^(\d{4})-(\d{2})-(\d{2})_(\d{2})-(\d{2})-(\d{2})/;

// BAR names a replay file by its start time in UTC: "2026-11-26_22-55-07-134_<map>_<engine>.sdfz".
export function replayDate(fileName = ""): string | null {
  const m = FILE_DATE.exec(fileName);
  return m ? `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}Z` : null;
}

// Player names by ally team, in ally team order.
export function teamsOf(stats: Stats | null): string[][] {
  if (!stats) return [];
  const allies = [...new Set(stats.teams.map((t) => t.allyTeam))].sort((a, b) => a - b);
  return allies.map((a) => stats.teams.filter((t) => t.allyTeam === a).map((t) => t.name));
}

// The game version without BAR's prefix: "test-32071-e1cbffe".
export function shortGame(gameVersion: string): string {
  return gameVersion.replace(/^Beyond All Reason\s+/, "");
}

function recordingBytes(m: Manifest): number {
  const tracks = m.chunks.flatMap((c) => Object.values(c.tracks ?? {}));
  const heights = m.heights ? [m.heights.coarse, m.heights.full] : [];
  const files = [m.header, ...heights, ...(m.assets ? [m.assets] : []), ...m.chunks, ...tracks];
  return [...files, ...worldsOf(m)].reduce((total, f) => total + f.bytes, 0);
}

/** The world files of a format 7 recording, each once (its chunks share them). */
function worldsOf(m: Manifest): ManifestFile[] {
  const worlds = m.chunks.flatMap((c) => (c.world ? [c.world] : []));
  return [...new Map(worlds.map((w) => [w.file, w])).values()];
}

const withHash = ({ file, sha256 }: ManifestFile) => `${file}?sha256=${sha256}`;

// The files the first picture needs, in the order the watch page asks for them,
// at the URLs it uses (FetchSource adds the hash as the query), relative to replays/.
// With the map's minimap file, that instead of the whole map file.
export function aheadFiles(rec: Recording, mapFiles: MapFiles | null = null): AheadFile[] {
  const { manifest: m } = rec;
  const base = `${SITE_ROOT}${rec.dir}`;
  const files: AheadFile[] = [
    { url: `${base}manifest.json`, bytes: 0, kind: "recording" },
    { url: `${base}${withHash(m.header)}`, bytes: m.header.bytes, kind: "recording" },
  ];
  const coarse = m.heights?.coarse;
  if (coarse)
    files.push({ url: `${base}${withHash(coarse)}`, bytes: coarse.bytes, kind: "recording" });
  const first = m.chunks[0];
  for (const f of first ? [...(first.world ? [first.world] : []), first] : [])
    files.push({ url: `${base}${withHash(f)}`, bytes: f.bytes, kind: "recording" });
  if (m.assets)
    files.push({ url: `${base}${m.assets.file}`, bytes: m.assets.bytes, kind: "assets" });
  const map = mapSmf(rec.assets?.files ?? []);
  if (mapFiles) files.push({ url: mapFiles.minimap, bytes: mapFiles.minimapBytes, kind: "assets" });
  else if (map)
    files.push({
      url: `${SITE_ROOT}${CONTENT}${map.url}`,
      bytes: map.bytes,
      kind: "assets",
    });
  return files;
}

export function durationOf(m: Manifest): number {
  return Math.round(m.frames.count / m.frames.perSecond);
}

export function indexEntry(rec: Recording, mapFiles: MapFiles | null): IndexEntry {
  const { manifest: m, stats } = rec;
  const teams = teamsOf(stats);
  const durationS = durationOf(m);
  const players = teams.flat().length;
  return {
    ...baseEntry(rec, mapFiles),
    teams,
    durationS,
    ...(stats ? ranked(stats, durationS, players) : { interest: 0 }),
  };
}

function ranked(stats: Stats, durationS: number, players: number) {
  const measures = measuresOf(stats);
  return {
    measures: listedMeasures(measures),
    activity: activityOf(stats),
    interest: interestOf(measures, { durationS, players }),
  };
}

function baseEntry(rec: Recording, mapFiles: MapFiles | null) {
  const { manifest: m } = rec;
  return {
    id: m.replay.id,
    date: replayDate(m.replay.fileName) ?? rec.started ?? null,
    map: m.replay.map,
    game: shortGame(m.replay.gameVersion),
    engine: m.replay.engineVersion,
    enhanced: true,
    rec: `${SITE_ROOT}${rec.dir}`,
    ...(mapFiles ? { thumb: mapFiles.thumb, minimap: mapFiles.minimap } : {}),
    bytes: {
      recording: recordingBytes(m),
      first: aheadFiles(rec, mapFiles).reduce((total, f) => total + f.bytes, 0),
    },
    details: `${m.replay.id}.json`,
  };
}

export function detailsOf(
  rec: Recording,
  entry: IndexEntry,
  mapFiles: MapFiles | null = null,
): Details {
  const { manifest: m, stats } = rec;
  return {
    id: m.replay.id,
    fileName: m.replay.fileName,
    tier: m.tier,
    formatVersion: m.formatVersion,
    interfaceVersion: m.interfaceVersion,
    teams: stats?.teams ?? [],
    events: stats?.events ?? [],
    chatLines: stats?.chat?.length ?? 0,
    ahead: aheadFiles(rec, mapFiles),
    entry,
  };
}

// Most interesting first, then newest, then by id (the same input gives the same file).
export function sortEntries(entries: IndexEntry[]): IndexEntry[] {
  return [...entries].sort(
    (a, b) =>
      b.interest - a.interest ||
      (b.date ?? "").localeCompare(a.date ?? "") ||
      a.id.localeCompare(b.id),
  );
}

export function buildIndex(entries: IndexEntry[], generated: string): Index {
  return { format: INDEX_FORMAT, version: INDEX_VERSION, generated, replays: sortEntries(entries) };
}
