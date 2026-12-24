// Makes the levels of detail of the models in a folder of replacement files (renderer-page.sh
// dump-view --overlay), which hold the game's own paths:
//   node tools/model-levels/src/model-levels.ts FOLDER OUT
// Writes OUT/<model>.<level>.level (level-file.ts) and OUT/index.json (LevelIndex), and prints a line
// per level: its error, triangles and bytes, plain and compressed with Brotli as a server sends it.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { brotliCompressSync, constants } from "node:zlib";
import { writeLevel } from "../../../renderer/ts/assets/src/level-file.ts";
import { PREVIEW_SIZE } from "../../../renderer/ts/assets/src/previews.ts";
import { readS3o } from "../../../renderer/ts/assets/src/s3o.ts";
import type {
  LevelIndex,
  LevelledModel,
} from "../../../renderer/ts/scene/src/models/level-index.ts";
import { bakeMesh } from "../../../renderer/ts/scene/src/models/model-mesh.ts";
import { LEVEL_ERRORS, type MadeLevel, makeLevels, pieceOf, ready } from "./make-levels.ts";
import { verticesAtPoints } from "./points.ts";
import { elmosPerUv } from "./surface.ts";

const brotli = (bytes: Uint8Array) =>
  brotliCompressSync(bytes, { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } }).length;

function writeLevels(
  levels: readonly MadeLevel[],
  name: string,
  out: string,
): LevelledModel["levels"] {
  return levels.map((level, i) => {
    const bytes = writeLevel(level);
    const file = `${name}.${i}.level`;
    writeFileSync(join(out, file), bytes);
    const compressed = brotli(bytes);
    const triangles = level.indices.length / 3;
    console.log(
      `  ${file}: off by ${level.error}, ${triangles} triangles, ${bytes.length} bytes, ${compressed} compressed`,
    );
    return { file, error: level.error, triangles, bytes: compressed };
  });
}

function levelsOf(path: string, out: string): LevelledModel {
  const model = readS3o(readFileSync(path));
  const started = performance.now();
  const mesh = bakeMesh(model);
  const levels = makeLevels(mesh, LEVEL_ERRORS, verticesAtPoints(mesh));
  console.log(`${path}: ${Math.round(performance.now() - started)} ms`);
  return {
    textures: model.textures,
    previewUntil: PREVIEW_SIZE / elmosPerUv(pieceOf(mesh.vertices, mesh.indices)),
    levels: writeLevels(levels, basename(path, ".s3o"), out),
  };
}

const modelsIn = (folder: string) =>
  readdirSync(folder, { recursive: true, encoding: "utf8" }).filter((path) =>
    path.toLowerCase().endsWith(".s3o"),
  );

async function main([folder, out]: string[]): Promise<void> {
  if (!folder || !out) throw new Error("usage: model-levels.ts FOLDER OUT");
  await ready;
  mkdirSync(out, { recursive: true });
  const models: LevelIndex["models"] = {};
  for (const path of modelsIn(folder))
    models[path.toLowerCase()] = levelsOf(join(folder, path), out);
  writeFileSync(join(out, "index.json"), `${JSON.stringify({ models }, null, 1)}\n`);
}

await main(process.argv.slice(2));
