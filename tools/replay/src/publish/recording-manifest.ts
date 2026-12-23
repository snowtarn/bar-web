// A staged recording's manifest.json, whatever its format: what publishing changes in it (the
// asset list, where the height files are) has the same names in both.
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Manifest } from "../../../../renderer/ts/stream/src/format/manifest.ts";
import { readManifest } from "../../../../renderer/ts/stream/src/format/read-manifest.ts";
import {
  INDEX_VERSION,
  type Index,
} from "../../../../renderer/ts/stream/src/format7/index-file.ts";

export type StoredManifest = Manifest | Index;

const pathIn = (dir: string) => join(dir, "manifest.json");

/** As it is stored. */
export async function storedManifest(dir: string): Promise<StoredManifest> {
  return JSON.parse(await readFile(pathIn(dir), "utf8")) as StoredManifest;
}

/** As the player works with it. */
export async function manifestIn(dir: string): Promise<Manifest> {
  return readManifest(await readFile(pathIn(dir), "utf8"));
}

/** Format 7's index is mostly numbers, one a line if it were indented. */
const textOf = (m: StoredManifest) =>
  m.formatVersion === INDEX_VERSION ? JSON.stringify(m) : JSON.stringify(m, null, 1);

/** Writes it again with `changed` in place of what it had. */
export async function changeManifest(
  dir: string,
  changed: Partial<Pick<Manifest, "assets" | "heights">>,
): Promise<void> {
  const manifest = { ...(await storedManifest(dir)), ...changed } as StoredManifest;
  await writeFile(pathIn(dir), `${textOf(manifest)}\n`);
}
