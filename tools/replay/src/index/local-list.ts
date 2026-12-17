// The paged list (list.ts) written into a local folder: an out root's replays/ (the
// publish command's own site) or a test site. The files the folder's previous head
// named and the new one does not are removed: nothing caches a local folder.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { buildList, encodeHead, filesOf, type ListEntry, type ListHead } from "./list.ts";

/** The recordings' list head, from replays/. */
export const LIST_HEAD = "list.json";

function readHead(path: string): ListHead | null {
  return existsSync(path) ? (JSON.parse(readFileSync(path, "utf8")) as ListHead) : null;
}

/** Writes the list of `entries` under the folder `replays` (from its head); returns the head. */
export function writeLocalList(replays: string, entries: ListEntry[], generated: string): ListHead {
  const previous = readHead(join(replays, LIST_HEAD));
  const built = buildList(entries, generated, { previous });
  for (const [path, body] of built.files) {
    mkdirSync(dirname(join(replays, path)), { recursive: true });
    writeFileSync(join(replays, path), body);
  }
  writeFileSync(join(replays, LIST_HEAD), encodeHead(built.head));
  const kept = new Set(filesOf(built.head));
  for (const file of previous ? filesOf(previous) : [])
    if (!kept.has(file)) rmSync(join(replays, file), { force: true });
  return built.head;
}
