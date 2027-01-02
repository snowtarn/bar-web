// replay encode <raw recording> <out-dir> --replay <replay.sdfz>
//          [--compressor NAME] [--threads N] [--stable-players] [--follow]
// Writes a recording (docs/recorded-stream-7.md) and prints its sizes.
// --follow: the raw file is still being recorded; read on until <raw>.complete exists.
import { parseArgs } from "node:util";
import type { Index } from "../../../../../renderer/ts/stream/src/format7/index-file.ts";
import { ExitError } from "../../common/exit-error.ts";
import { COMPRESSOR } from "../defaults.ts";
import { folderOutput } from "../folder-output.ts";
import { writeRecording } from "../format7/recording-writer.ts";
import { rawFileStream } from "../raw-file.ts";
import { replayIdentity } from "../replay-identity.ts";

function summary(index: Index) {
  const sum = (files: { bytes: number }[]) => files.reduce((n, f) => n + f.bytes, 0);
  const startBytes = sum([index.start, index.heights.full, index.heights.coarse]);
  const [worldBytes, chunkBytes] = [sum(index.worlds), sum(index.chunks)];
  return {
    frames: index.frames.count,
    files: index.worlds.length + index.chunks.length,
    startBytes,
    worldBytes,
    chunkBytes,
    totalBytes: startBytes + worldBytes + chunkBytes,
  };
}

export async function run(args: string[]): Promise<void> {
  const { positionals, values } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      replay: { type: "string" },
      compressor: { type: "string" },
      threads: { type: "string" },
      "stable-players": { type: "boolean" },
      follow: { type: "boolean" },
    },
  });
  const [raw, outDir] = positionals;
  if (!raw || !outDir || !values.replay)
    throw new ExitError("usage: replay encode <raw> <out-dir> --replay <replay.sdfz> [options]");
  const index = await writeRecording(
    rawFileStream(raw, values.follow),
    folderOutput(outDir),
    {
      compressor: values.compressor ?? COMPRESSOR,
      threads: values.threads ? Number(values.threads) : undefined,
      stablePlayers: values["stable-players"],
    },
    replayIdentity(values.replay),
  );
  console.log(JSON.stringify(summary(index)));
}
