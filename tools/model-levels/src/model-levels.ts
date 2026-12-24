// Makes the levels of detail of the models in a folder of replacement files (renderer-page.sh
// dump-view --overlay), which hold the game's own paths,
// the models' textures too:
//   node tools/model-levels/src/model-levels.ts FOLDER OUT [PART]
// Writes OUT/<model>.<level>.level (level-file.ts) and OUT/index.json (LevelIndex), and prints a line
// per level: its error, triangles and bytes, plain and compressed with Brotli as a server sends it.
// A level whose paint is not where the full model's is (paint.ts) is not written. PART (1) is the
// part of the paint's limits that is allowed: less for a model whose markings go within them.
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
import { withoutDoubles } from "./doubles.ts";
import { LEVEL_ERRORS, type MadeLevel, makeLevels, pieceOf, ready } from "./make-levels.ts";
import { type PaintDifference, paintCheck, paintedRight, readPaint } from "./paint.ts";
import { placesOf, verticesAtPoints } from "./points.ts";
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

const paintLine = (error: number, { team, colour, spots }: PaintDifference) =>
  `paint at ${error}: team ${team.toFixed(3)}, colour ${colour.toFixed(1)}, spots ${spots.toFixed(3)}`;

function levelsOf(folder: string, path: string, out: string, part: number): LevelledModel {
  const model = readS3o(readFileSync(join(folder, path)));
  const started = performance.now();
  const baked = bakeMesh(model);
  const mesh = { ...baked, indices: withoutDoubles(baked) };
  const doubled = (baked.indices.length - mesh.indices.length) / 3;
  const elmos = elmosPerUv(pieceOf(mesh.vertices, mesh.indices));
  const texture = readFileSync(join(folder, "unittextures", model.textures[0] as string));
  const check = paintCheck(mesh, placesOf(mesh), readPaint(texture, elmos));
  const levels = makeLevels(mesh, LEVEL_ERRORS, verticesAtPoints(mesh), paintedRight(check, part));
  console.log(
    `${path}: ${Math.round(performance.now() - started)} ms, ${doubled} doubled triangles`,
  );
  for (const level of levels) console.log(`  ${paintLine(level.error, check(level))}`);
  return {
    textures: model.textures,
    previewUntil: PREVIEW_SIZE / elmos,
    levels: writeLevels(levels, basename(path, ".s3o"), out),
  };
}

const modelsIn = (folder: string) =>
  readdirSync(folder, { recursive: true, encoding: "utf8" }).filter((path) =>
    path.toLowerCase().endsWith(".s3o"),
  );

async function main([folder, out, part = "1"]: string[]): Promise<void> {
  if (!folder || !out || !(Number(part) > 0))
    throw new Error("usage: model-levels.ts FOLDER OUT [PART]");
  await ready;
  mkdirSync(out, { recursive: true });
  const models: LevelIndex["models"] = {};
  for (const path of modelsIn(folder))
    models[path.toLowerCase()] = levelsOf(folder, path, out, Number(part));
  writeFileSync(join(out, "index.json"), `${JSON.stringify({ models }, null, 1)}\n`);
}

await main(process.argv.slice(2));
