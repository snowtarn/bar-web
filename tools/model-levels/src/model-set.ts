// Puts an overlay's levels of detail and their textures into a content store:
//   node tools/model-levels/src/model-set.ts OVERLAY ROOT
// Reads OVERLAY/levels (model-levels.ts) and OVERLAY/unittextures. Writes the files by their hash and
// the textures' previews to ROOT/content, as a recording's files are, and what the page asks for
// first to ROOT/content/MODEL_SET: the models' levels and the list of the files. A site serves
// ROOT/content as /finer-models/ (pages/player/viewer/finer-models.mjs).
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { MODEL_SET, type ModelSet } from "../../../renderer/ts/assets/src/model-set.ts";
import type { PreviewSource } from "../../../renderer/ts/assets/src/previews.ts";
import type { LevelIndex } from "../../../renderer/ts/scene/src/models/level-index.ts";
import { storePreviews } from "../../replay/src/publish/previews.ts";
import { FolderStore } from "../../replay/src/publish/store.ts";
import { put } from "../../replay/src/textures/store.ts";

const filesIn = (overlay: string, folder: string) =>
  readdirSync(join(overlay, folder)).map((name) => `${folder}/${name}`);

async function stored(overlay: string, path: string, content: string): Promise<PreviewSource> {
  const at = await put(content, readFileSync(join(overlay, path)));
  return { path: path.toLowerCase(), ...at, group: "models" };
}

export async function writeModelSet(overlay: string, root: string): Promise<ModelSet> {
  const content = join(root, "content");
  const paths = [...filesIn(overlay, "levels"), ...filesIn(overlay, "unittextures")];
  const files: PreviewSource[] = [];
  for (const path of paths.filter((p) => !p.endsWith(".json")))
    files.push(await stored(overlay, path, content));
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
