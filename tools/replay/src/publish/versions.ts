// One published version of a replay per out root: once a new key's folder is in place, the
// replay's folders under other keys go (the uploader withdraws them from the bucket too).
import { existsSync, readdirSync } from "node:fs";
import { rm } from "node:fs/promises";
import { join } from "node:path";

/** The replay's folders under the out root, recordings/<id>/<engine>/<key>. */
export function versionsOf(root: string, id: string): string[] {
  const base = join("recordings", id);
  if (!existsSync(join(root, base))) return [];
  return readdirSync(join(root, base)).flatMap((engine) =>
    readdirSync(join(root, base, engine)).map((key) => join(base, engine, key)),
  );
}

/** Removes the replay's folders other than `keep`; returns them. */
export async function removeOtherVersions(root: string, id: string, keep: string) {
  const others = versionsOf(root, id).filter((folder) => folder !== keep);
  for (const folder of others) await rm(join(root, folder), { recursive: true });
  return others;
}
