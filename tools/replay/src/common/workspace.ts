// The workspace the replay tool reads and writes (BAR_WEB_ROOT, default ~/bar-web): BAR's
// content in data/content, fetched replays in data/replays with their details cached in
// cache/bar-api, kept recorder builds in builds/i<layout version>/ and web builds in builds/live<live version>/. And this repository.
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";

/** The repository's root (this file is tools/replay/src/common/workspace.ts). */
export const REPO = resolve(import.meta.dirname, "../../../..");

export function barWebRoot(env = process.env): string {
  return env.BAR_WEB_ROOT ?? join(homedir(), "bar-web");
}

/** BAR's content folder the engine, the encoder and the bucket's mirror read. */
export function contentDir(root = barWebRoot()): string {
  return join(root, "data", "content");
}

/** The cached details of replay `id` (the replay service's answer). */
export function detailsFile(id: string, root = barWebRoot()): string {
  return join(root, "cache", "bar-api", `${id}.json`);
}

/** Where a fetched replay file is kept. */
export function replayFile(name: string, root = barWebRoot()): string {
  return join(root, "data", "replays", name);
}

/** The 32-digit replay id in a link or a bare id, lower case; null if there is none. */
export function replayIdOf(input: string): string | null {
  const found = /(?:^|[^0-9a-f])([0-9a-f]{32})(?:[^0-9a-f]|$)/i.exec(input);
  return found ? (found[1] as string).toLowerCase() : null;
}

/** The local file of a fetched replay, from its cached details; null when none are cached. */
export function fetchedReplayFile(id: string, root = barWebRoot()): string | null {
  const details = detailsFile(id, root);
  if (!existsSync(details)) return null;
  const name = (JSON.parse(readFileSync(details, "utf8")) as { fileName?: string }).fileName;
  return name ? replayFile(name, root) : null;
}

/** The replay file an input names: a file as it is, an id or a link as `replay fetch` kept it. */
export function resolveReplay(input: string, root = barWebRoot()): string {
  if (existsSync(input)) return resolve(input);
  const id = replayIdOf(input);
  if (!id) throw new Error(`no such replay file, and no replay id in '${input}'`);
  const file = fetchedReplayFile(id, root);
  if (!file) throw new Error(`replay ${id} has not been fetched (replay fetch ${id})`);
  if (!existsSync(file)) throw new Error(`replay ${id}: ${file} is missing (replay fetch ${id})`);
  return file;
}
