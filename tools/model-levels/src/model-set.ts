// Puts an overlay's levels of detail and their textures into a content store:
//   node tools/model-levels/src/model-set.ts OVERLAY ROOT
// Reads OVERLAY/levels (model-levels.ts) and OVERLAY/unittextures. Writes the files by their hash and
// the textures' previews and middle steps to ROOT/content, as a recording's files are, and what the page asks for
// first to ROOT/content/MODEL_SET: the models' levels and the list of the files. A site serves
// ROOT/content as /finer-models/ (pages/player/viewer/finer-models.mjs).
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { ddsBytesUpTo, readDds } from "../../../renderer/ts/assets/src/dds.ts";
import {
  HALF_SIZE,
  halfPath,
  MODEL_SET,
  type ModelSet,
} from "../../../renderer/ts/assets/src/model-set.ts";
import type { PreviewSource } from "../../../renderer/ts/assets/src/previews.ts";
import type { LevelIndex } from "../../../renderer/ts/scene/src/models/level-index.ts";
import { storePreviews } from "../../replay/src/publish/previews.ts";
import { FolderStore } from "../../replay/src/publish/store.ts";
import { put } from "../../replay/src/textures/store.ts";

const filesIn = (overlay: string, folder: string) =>
  readdirSync(join(overlay, folder)).map((name) => `${folder}/${name}`);

async function stored(path: string, bytes: Uint8Array, content: string): Promise<PreviewSource> {
  return { path: path.toLowerCase(), ...(await put(content, bytes)), group: "models" };
}

/** A texture's middle step; null for one that is no larger. */
export function halfOf(dds: Uint8Array): Uint8Array | null {
  const { width, height } = readDds(dds);
  return Math.max(width, height) > HALF_SIZE ? ddsBytesUpTo(dds, HALF_SIZE) : null;
}

export async function writeModelSet(overlay: string, root: string): Promise<ModelSet> {
  const content = join(root, "content");
  const read = (path: string) => readFileSync(join(overlay, path));
  const files: PreviewSource[] = [];
  for (const path of filesIn(overlay, "levels").filter((p) => !p.endsWith(".json")))
    files.push(await stored(path, read(path), content));
  for (const path of filesIn(overlay, "unittextures")) {
    const half = halfOf(read(path));
    files.push(await stored(path, read(path), content));
    if (half) files.push(await stored(halfPath(path), half, content));
  }
  await storePreviews(new FolderStore(root), { files } as Parameters<typeof storePreviews>[1]);
  const index = readFileSync(join(overlay, "levels/index.json"), "utf8");
  const set = { ...(JSON.parse(index) as LevelIndex), files };
  mkdirSync(dirname(join(content, MODEL_SET)), { recursive: true });
  writeFileSync(join(content, MODEL_SET), JSON.stringify(set));
  return set;
}

if (import.meta.main) {
  const [overlay, root] = process.argv.slice(2);
  if (!overlay || !root) throw new Error("usage: model-set.ts OVERLAY ROOT");
  const { files, models } = await writeModelSet(overlay, root);
  const bytes = files.reduce((sum, file) => sum + file.bytes, 0);
  console.log(`${Object.keys(models).length} models, ${files.length} files, ${bytes} bytes`);
}
