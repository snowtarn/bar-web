// One replay from BAR's public replay service, with the game version and the map it needs.
// Its details are cached (cache/bar-api/<id>.json), the file is kept in data/replays and the
// content goes to the shared content folder; what is there is not fetched again.
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { gunzipSync } from "node:zlib";
import { detailsFile, replayFile } from "../common/workspace.ts";
import { demoIdentity } from "../encode/identity.ts";
import { replayIdentity } from "../encode/replay-identity.ts";
import { peopleOf, type ReplayDetails, type ReplayService } from "./bar-replays.ts";
import type { ContentKind } from "./content.ts";
import { demoGame } from "./demo-details.ts";

/** The replay is unknown to BAR's service (the command exits with NOT_FOUND_EXIT). */
export class NotFound extends Error {}
export const NOT_FOUND_EXIT = 3;

export interface Fetching {
  service: Pick<ReplayService, "details" | "file">;
  root: string; // the workspace (BAR_WEB_ROOT)
  fetchContent: (kind: ContentKind, name: string) => void;
}

/** The line a fetch prints: what the job reads of a replay. */
export interface FetchSummary {
  id: string;
  engine: string;
  game: string;
  map: string;
  duration_ms: number | null;
  start_time: string | null;
  people: { name: string; userId: number | null }[];
  file?: string;
}

function writeWhole(path: string, data: string | Uint8Array): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(`${path}.part`, data);
  renameSync(`${path}.part`, path);
}

/** The replay's details, from the cache or BAR's service. */
export async function details(id: string, f: Fetching): Promise<ReplayDetails> {
  const cached = detailsFile(id, f.root);
  if (existsSync(cached)) return JSON.parse(readFileSync(cached, "utf8")) as ReplayDetails;
  const answer = await f.service.details(id);
  if (!answer) throw new NotFound(`BAR's replay service does not know replay ${id}`);
  if (answer.id !== id) throw new Error(`replay ${id}: the answer is not this replay's details`);
  writeWhole(cached, JSON.stringify(answer));
  return answer;
}

function isWholeGzip(path: string): boolean {
  try {
    gunzipSync(readFileSync(path));
    return true;
  } catch {
    return false;
  }
}

/** The replay file, downloaded once; a broken one is fetched again. */
export async function replayFileOf(d: ReplayDetails, f: Fetching): Promise<string> {
  const file = replayFile(d.fileName, f.root);
  if (existsSync(file) && isWholeGzip(file)) return file;
  process.stderr.write(`==> downloading ${d.fileName}\n`);
  const bytes = await f.service.file(d.fileName);
  try {
    gunzipSync(bytes);
  } catch {
    throw new Error(`${d.fileName}: the download is not a replay file`);
  }
  rmSync(file, { force: true });
  writeWhole(file, bytes);
  return file;
}

export function summary(d: ReplayDetails, file?: string): FetchSummary {
  return {
    id: d.id,
    engine: d.engineVersion,
    game: d.gameVersion,
    map: d.Map?.scriptName ?? "",
    duration_ms: d.durationMs ?? null,
    start_time: d.startTime ?? null,
    people: peopleOf(d).map((p) => ({ name: p.name, userId: p.userId ?? null })),
    ...(file ? { file } : {}),
  };
}

/** The replay, its game version and its map; the summary line. */
export async function fetchReplay(id: string, f: Fetching): Promise<FetchSummary> {
  const d = await details(id, f);
  const file = await replayFileOf(d, f);
  f.fetchContent("game", d.gameVersion);
  f.fetchContent("map", d.Map?.scriptName ?? "");
  return summary(d, file);
}

/** The replay file at a link (any .sdfz link: the whole body, a demo or an error). */
export type Download = (url: string) => Promise<Uint8Array>;

/** The id in a demo file's header; throws if the bytes are not a gzipped demo. */
function idOfDemo(bytes: Uint8Array, what: string): string {
  try {
    return demoIdentity(gunzipSync(bytes), what, "").id;
  } catch {
    throw new Error(`${what}: not a replay file`);
  }
}

/** The file of replay `id` from `url`, downloaded once; it must be the demo of that id. */
export async function replayFileFromUrl(
  id: string,
  url: string,
  f: Fetching,
  download: Download,
): Promise<string> {
  const file = replayFile(`${id}.sdfz`, f.root);
  if (existsSync(file) && isWholeGzip(file)) return file;
  process.stderr.write(`==> downloading ${url}\n`);
  const bytes = await download(url);
  const found = idOfDemo(bytes, url);
  if (found !== id) throw new Error(`${url}: this is replay ${found}, not ${id}`);
  writeWhole(file, bytes);
  return file;
}

/** The replay's details: BAR's service's where it knows the replay, else the demo's own. */
async function detailsOfFile(id: string, file: string, f: Fetching): Promise<FetchSummary> {
  try {
    return summary(await details(id, f), file);
  } catch (error) {
    if (!(error instanceof NotFound)) throw error;
  }
  const identity = replayIdentity(file);
  const game = demoGame(gunzipSync(readFileSync(file)));
  return {
    id,
    engine: identity.engineVersion,
    game: identity.gameVersion,
    map: identity.map,
    duration_ms: game.durationMs,
    start_time: game.startTime,
    people: game.people.map((p) => ({ name: p.name, userId: p.userId ?? null })),
    file,
  };
}

/** Replay `id` from a link: the file, the line, and (unless `detailsOnly`) the game and map. */
export async function fetchFromUrl(
  id: string,
  url: string,
  f: Fetching,
  download: Download,
  detailsOnly = false,
): Promise<FetchSummary> {
  const file = await replayFileFromUrl(id, url, f, download);
  const line = await detailsOfFile(id, file, f);
  if (!detailsOnly) {
    f.fetchContent("game", line.game);
    f.fetchContent("map", line.map);
  }
  return line;
}
