// A staged recording's manifest.json: what publishing reads and changes in it (the asset list,
// where the height files are).
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { Manifest } from "../../../../renderer/ts/stream/src/format/manifest.ts";
import { type Index, readManifest } from "../../../../renderer/ts/stream/src/format7/index-file.ts";

const pathIn = (dir: string) => join(dir, "manifest.json");

/** As it is stored. */
export async function storedManifest(dir: string): Promise<Index> {
  return JSON.parse(await readFile(pathIn(dir), "utf8")) as Index;
}

/** As the player works with it. */
export async function manifestIn(dir: string): Promise<Manifest> {
  return readManifest(await readFile(pathIn(dir), "utf8"));
}

/** Writes it again with `changed` in place of what it had. */
export async function changeManifest(
  dir: string,
  changed: Partial<Pick<Index, "assets" | "heights">>,
): Promise<void> {
  const index = { ...(await storedManifest(dir)), ...changed };
  await writeFile(pathIn(dir), `${JSON.stringify(index)}\n`);
}
