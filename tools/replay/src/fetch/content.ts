// Game and map content from BAR's servers into the shared content folder, with
// pr-downloader, each game version or map once (the folder's .fetched lists them).
import { spawnSync } from "node:child_process";
import { appendFileSync, closeSync, mkdirSync, openSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { barWebRoot } from "../common/workspace.ts";

export type ContentKind = "game" | "map";

/** The pr-downloader binary: PR_DOWNLOADER, else the engine checkout's arm64 build. */
export function prDownloader(env = process.env): string {
  const recoil = env.RECOIL_DIR ?? join(barWebRoot(env), "repos", "recoil");
  return env.PR_DOWNLOADER ?? join(recoil, "build-arm64-linux", "install", "pr-downloader");
}

// BAR's CDN, as in BAR's own launcher config.
const CDN = {
  PRD_RAPID_USE_STREAMER: "false",
  PRD_RAPID_REPO_MASTER: "https://repos-cdn.beyondallreason.dev/repos.gz",
  PRD_HTTP_SEARCH_URL: "https://files-cdn.beyondallreason.dev/find",
};

const markerLine = (kind: ContentKind, name: string) => `--download-${kind} ${name}`;

function fetchedBefore(content: string, line: string): boolean {
  try {
    return readFileSync(join(content, ".fetched"), "utf8").split("\n").includes(line);
  } catch {
    return false;
  }
}

/** Fetches one game version or map into `content` once; throws if pr-downloader fails. */
export function fetchContent(content: string, kind: ContentKind, name: string): void {
  const line = markerLine(kind, name);
  if (fetchedBefore(content, line)) return;
  mkdirSync(content, { recursive: true });
  process.stderr.write(`==> fetching ${name}\n`);
  const log = openSync(join(content, "download.log"), "a");
  const run = spawnSync(
    prDownloader(),
    ["--filesystem-writepath", content, `--download-${kind}`, name],
    { stdio: ["ignore", log, log], env: { ...process.env, ...CDN } },
  );
  closeSync(log);
  if (run.status !== 0)
    throw new Error(`pr-downloader failed for '${name}', see ${join(content, "download.log")}`);
  appendFileSync(join(content, ".fetched"), `${line}\n`);
}
