// replay fetch [--details-only] [--url <replay file link>] <BAR replay id or link>
// Fetches one replay from BAR's public replay service with the game version and the map it
// needs (fetch.ts) and prints one JSON line: {id, engine, game, map, duration_ms, start_time,
// people (players and spectators: name and BAR's account id userId), file (not with
// --details-only)}. Exits 3 when BAR's service does not know the replay.
//   --url LINK      the replay file is at this link (any .sdfz file, whoever hosts it): it is
//                   downloaded (it must be the demo of the given id) and, where BAR's service
//                   does not know the replay, the line is made from the demo itself
//   --details-only  the replay's details only (no file, no content)
//   BAR_API, BAR_DEMOS  BAR's replay API and replay storage (defaults: BAR's own)
//   PR_DOWNLOADER       the pr-downloader binary (content.ts)
import { parseArgs } from "node:util";
import { ExitError } from "../../common/exit-error.ts";
import { barWebRoot, contentDir, replayIdOf } from "../../common/workspace.ts";
import {
  BAR_API,
  BAR_DEMOS,
  cappedBody,
  HttpReplayService,
  MAX_REPLAY_BYTES,
} from "../bar-replays.ts";
import { fetchContent } from "../content.ts";
import {
  details,
  type Fetching,
  type FetchSummary,
  fetchFromUrl,
  fetchReplay,
  NOT_FOUND_EXIT,
  NotFound,
  summary,
} from "../fetch.ts";

const USAGE = "usage: replay fetch [--details-only] [--url LINK] <BAR replay id or link>";
const DOWNLOAD_TIMEOUT_MS = 10 * 60_000;

/** The body of a link (redirects followed), at most MAX_REPLAY_BYTES. */
async function download(url: string): Promise<Uint8Array> {
  const answer = await fetch(url, { signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS) });
  if (!answer.ok) throw new Error(`${url}: HTTP ${answer.status}`);
  return cappedBody(answer, MAX_REPLAY_BYTES, url);
}

export function fetching(): Fetching {
  const root = barWebRoot();
  const service = new HttpReplayService(
    process.env.BAR_API ?? BAR_API,
    process.env.BAR_DEMOS ?? BAR_DEMOS,
  );
  return {
    service,
    root,
    fetchContent: (kind, name) => fetchContent(contentDir(root), kind, name),
  };
}

function fetched(
  id: string,
  f: Fetching,
  values: { "details-only"?: boolean; url?: string },
): Promise<FetchSummary> {
  const detailsOnly = values["details-only"] ?? false;
  if (values.url) return fetchFromUrl(id, values.url, f, download, detailsOnly);
  return detailsOnly ? details(id, f).then((d) => summary(d)) : fetchReplay(id, f);
}

export async function run(args: string[]): Promise<void> {
  const { positionals, values } = parseArgs({
    args,
    allowPositionals: true,
    options: { "details-only": { type: "boolean" }, url: { type: "string" } },
  });
  if (positionals.length !== 1) throw new ExitError(USAGE);
  const id = replayIdOf(positionals[0] as string);
  if (!id) throw new ExitError(`no replay id in '${positionals[0]}'`);
  const f = fetching();
  try {
    const line = await fetched(id, f, values);
    console.log(JSON.stringify(line));
  } catch (error) {
    if (error instanceof NotFound) throw new ExitError(error.message, NOT_FOUND_EXIT);
    throw error;
  }
}
