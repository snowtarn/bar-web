// The published recordings that the replay index of an out root (or of the bucket) lists.
import { posix } from "node:path";
import type { Store } from "./store.ts";

const INDEX = "replays/index.json";

export async function indexedRecordings(store: Store): Promise<string[]> {
  const bytes = await store.read(INDEX);
  if (!bytes) throw new Error(`${store.name}: no ${INDEX}`);
  const index = JSON.parse(new TextDecoder().decode(bytes)) as { replays: { rec: string }[] };
  return index.replays.map((e) => posix.normalize(posix.join("replays", e.rec)).replace(/\/$/, ""));
}

// The recordings of these replays among `all` (indexedRecordings'); an error names a replay
// that has none.
export function recordingsOf(all: string[], replays: string[]): string[] {
  return replays.flatMap((id) => {
    const found = all.filter((r) => r.startsWith(`recordings/${id}/`));
    if (found.length === 0) throw new Error(`no published recording of replay ${id}`);
    return found;
  });
}
