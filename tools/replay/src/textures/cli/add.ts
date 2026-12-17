// replay add-textures <out root> <replay id> [replay textures options]
// Adds the phone texture set to a replay that is already published, without touching anything
// else of it: the variants go into <out root>/content/, phone-textures.json beside each tier's
// assets.json, and publish.json is written again with the new files (publish/add-phone.ts).
// A replay with several keys: the last in name order. The work folder is
// <out root>/.work/<id>/phone/, removed once done.
import { existsSync, mkdirSync, readFileSync, rmSync, symlinkSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import type { AssetList } from "../../../../../renderer/ts/assets/src/index.ts";
import { ExitError } from "../../common/exit-error.ts";
import { addPhone } from "../../publish/add-phone.ts";
import { versionsOf } from "../../publish/versions.ts";
import { run as buildTextures } from "./build.ts";

/** The replay's published key folder (the last in name order); null if none. */
function lastKeyFolder(root: string, id: string): string | null {
  const published = versionsOf(root, id).filter((f) => existsSync(join(root, f, "publish.json")));
  const last = published.sort().at(-1);
  return last ? join(root, last) : null;
}

// Links to the published map files, so that the variants land in the store, outside the
// published content, until the set is added.
function linkedStore(root: string, keyDir: string, store: string): void {
  const list = JSON.parse(readFileSync(join(keyDir, "assets.json"), "utf8")) as AssetList;
  for (const { url } of list.files.filter((f) => f.url.startsWith("sha256/"))) {
    mkdirSync(dirname(join(store, url)), { recursive: true });
    symlinkSync(join(root, "content", url), join(store, url));
  }
}

export async function run(args: string[]): Promise<void> {
  const [given, id, ...options] = args;
  if (!given || !id)
    throw new ExitError("usage: replay add-textures <out root> <replay id> [options]");
  const root = resolve(given);
  const keyDir = lastKeyFolder(root, id);
  if (!keyDir) throw new ExitError(`replay ${id} is not published in ${root}`);
  const work = join(root, ".work", id, "phone");
  const store = join(work, "store");
  rmSync(work, { recursive: true, force: true });
  mkdirSync(store, { recursive: true });
  linkedStore(root, keyDir, store);
  const started = performance.now();
  const manifest = join(work, "phone-textures.json");
  await buildTextures(["--recording", keyDir, "--store", store, "--out", manifest, ...options]);
  const { added } = await addPhone({ keyDir, root, manifest, sources: { pool: "", store } });
  const seconds = Math.round((performance.now() - started) / 1000);
  console.log(JSON.stringify({ keyDir, addedFiles: added.length, seconds }));
  rmSync(work, { recursive: true, force: true });
}
