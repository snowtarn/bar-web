// replay assets <raw recording | recording dir> <dir> --content DIR --map DIR --store DIR [--replay FILE]
//          [--follow] [--early FILE]
// The recording is read from its raw file or, with the same result, as a player decodes it.
// Writes the recording's assets.json into <dir> (asset-set.ts: the game's and
// the map's files a viewer reads, by content hash) and puts the map's files into
// the store. If <dir> is a recording's directory (it has manifest.json), the
// manifest names assets.json and gives the game's version; with --replay the
// version is the replay's and <dir> can be any directory, so that it runs beside
// the encoding (replay publish; the manifest is completed when the
// recording is published). --follow: the raw file is still being recorded; read
// on until <raw>.complete exists (follow.ts). --early FILE: the set of what the first frame
// uses is written there as soon as it is read (written whole: it appears complete or not at all).
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import type { Manifest } from "../../../../../renderer/ts/stream/src/format/manifest.ts";
import { ExitError } from "../../common/exit-error.ts";
import { attachAssets } from "../../publish/assets.ts";
import { type AssetSet, assetSet } from "../asset-set.ts";
import { replayIdentity } from "../replay-identity.ts";

export async function run(args: string[]): Promise<void> {
  const { positionals, values } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      replay: { type: "string" },
      content: { type: "string" },
      map: { type: "string" },
      store: { type: "string" },
      follow: { type: "boolean" },
      early: { type: "string" },
    },
  });
  const [raw, dir] = positionals;
  if (!raw || !dir || !values.content || !values.map || !values.store)
    throw new ExitError(
      "usage: replay assets <raw | recording dir> <dir> --content DIR --map DIR --store DIR [--replay FILE]",
    );
  const manifestPath = join(dir, "manifest.json");
  const manifest = existsSync(manifestPath)
    ? (JSON.parse(readFileSync(manifestPath, "utf8")) as Manifest)
    : null;
  const game = values.replay
    ? replayIdentity(values.replay).gameVersion
    : manifest?.replay.gameVersion;
  if (!game) throw new Error(`${dir} is not a recording's directory: give --replay`);
  const json = (set: AssetSet) => new TextEncoder().encode(`${JSON.stringify(set, null, 1)}\n`);

  // `set` into `file` in one rename.
  function writeWhole(file: string, set: AssetSet): void {
    writeFileSync(`${file}.partial`, json(set));
    renameSync(`${file}.partial`, file);
  }

  const early = values.early;
  const set = await assetSet(raw, {
    content: values.content,
    game,
    mapDir: values.map,
    store: values.store,
    follow: values.follow,
    onStart: early ? (start) => writeWhole(early, start) : undefined,
  });
  mkdirSync(dir, { recursive: true });
  if (manifest) await attachAssets(dir, set);
  else writeFileSync(join(dir, "assets.json"), json(set));
  const byGroup: Record<string, { files: number; bytes: number }> = {};
  for (const f of set.files) {
    const g = byGroup[f.group] ?? { files: 0, bytes: 0 };
    byGroup[f.group] = g;
    g.files++;
    g.bytes += f.bytes;
  }
  console.log(JSON.stringify({ files: set.files.length, byGroup }));
}
