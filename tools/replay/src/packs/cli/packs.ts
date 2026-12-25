// replay packs [--content DIR] [--previous LIST] [--frames N] [--opened DIR] --work DIR --out DIR <game>
// Makes the packs of a game version (packs/make.ts): the files a skirmish opens first, each pack
// compressed as a whole. Plays a few short skirmishes with the wasm engine under Node to learn
// which files those are (packs/opened.ts; WASM_BUILD_DIR, else the kept recorder build).
//   --content   BAR's content folder (default $BAR_WEB_ROOT/data/content): the version's package
//               and pool files (textures and sounds may lack) and the maps of packs/setups.ts
//   --previous  the pack list of the version before, whose packs are used again
//   --frames    how far each skirmish is played (default 300: all but unit
//               scripts are opened before the first)
//   --opened    the --work folder of an earlier run, to take what it traced
//   --work      a new folder for the engine's runs
//   --out       the content folder written to: packs/<package>.json, packs/<sha256>.pack.br
//               (Brotli: to be served with Content-Encoding: br), and pool/ with the smaller
//               copies of the decal atlases (packs/copies.ts)
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { gunzipSync } from "node:zlib";
import {
  PACK_GROUPS,
  packListPath,
  parsePackList,
} from "../../../../../pages/player/data/bundles.mjs";
import { packagePath, parseSdp, poolPath } from "../../../../../pages/player/data/rapid.mjs";
import { ExitError } from "../../common/exit-error.ts";
import { barWebRoot, contentDir } from "../../common/workspace.ts";
import { recordingEngine, requireSoundNode } from "../../record/engine.ts";
import { rapidPackage } from "../../record/precheck.ts";
import { makeCopies } from "../copies.ts";
import { packGroups } from "../groups.ts";
import { makePacks, type PackStore, packListText } from "../make.ts";
import { openedFiles, readOpened } from "../opened.ts";

const USAGE =
  "usage: replay packs [--content DIR] [--previous LIST] [--frames N] [--opened DIR] --work DIR --out DIR <game>";

function parsed(args: string[]) {
  const { positionals, values } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      content: { type: "string" },
      previous: { type: "string" },
      frames: { type: "string", default: "300" },
      opened: { type: "string" },
      work: { type: "string" },
      out: { type: "string" },
    },
  });
  const [game] = positionals;
  if (!game || !values.work || !values.out) throw new ExitError(USAGE);
  return { ...values, game, work: resolve(values.work), out: resolve(values.out) };
}

function previousList(file: string | undefined) {
  if (!file) return null;
  const list = parsePackList(readFileSync(file, "utf8"));
  if (!list) throw new ExitError(`${file} is not a pack list`);
  return list;
}

function keep(out: string, path: string, bytes: Uint8Array | string): void {
  const file = join(out, path);
  mkdirSync(dirname(file), { recursive: true });
  if (!existsSync(file)) writeFileSync(file, bytes);
}

const megabytes = (n: number) => `${(n / 1e6).toFixed(1)} MB`;

export async function run(args: string[]): Promise<void> {
  const { game, content: folder, previous, frames, opened, work, out } = parsed(args);
  const content = resolve(folder ?? contentDir(barWebRoot()));
  const md5 = rapidPackage(content, game);
  if (!md5) throw new ExitError(`no game version '${game}' in ${content}`);
  const files = parseSdp(gunzipSync(readFileSync(join(content, packagePath(md5)))));
  const before = previousList(previous);
  const trace = async () => {
    await requireSoundNode();
    const run = { engine: recordingEngine(), content, package: md5, game, files };
    return openedFiles({ ...run, frames: Number(frames), out: work });
  };
  const groups = packGroups(files, opened ? readOpened(resolve(opened)) : await trace());
  const store: PackStore = {
    read: async (file) => new Uint8Array(readFileSync(join(content, poolPath(file)))),
    put: async (path, bytes) => keep(out, path, bytes),
  };
  const sizes = new Map(files.map((f) => [f.md5, f.size]));
  const packs = await makePacks(groups, sizes, before, store);
  const list = { ...packs, smaller: await makeCopies(files, store) };
  keep(out, packListPath(md5), packListText(list));
  for (const group of PACK_GROUPS) {
    const sent = list[group].reduce((n, pack) => n + pack.packed, 0);
    console.log(`${group}: ${list[group].length} packs, ${megabytes(sent)}`);
  }
}
