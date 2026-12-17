// replay encode <raw recording> <out-dir> --replay <replay.sdfz>
//          [--chunk-seconds S] [--tier full|thin|lossless] [--compressor NAME]
//          [--threads N] [--tracks view,details,sound | --no-tracks] [--stable-players]
//          [--also TIER=DIR]... [--follow]
// Writes a recording's output directory (write.ts) and prints its manifest's summary;
// each --also writes another tier's directory from the same reading of the raw file.
// --follow: the raw file is still being recorded; read on until <raw>.complete exists.
import { parseArgs } from "node:util";
import type { Track } from "../../../../../renderer/ts/stream/src/format/manifest.ts";
import { ExitError } from "../../common/exit-error.ts";
import { DEFAULTS } from "../defaults.ts";
import { replayIdentity } from "../identity.ts";
import { type TierOutput, writeRecordings } from "../write.ts";

export async function run(args: string[]): Promise<void> {
  const { positionals, values } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      replay: { type: "string" },
      "chunk-seconds": { type: "string" },
      tier: { type: "string" },
      compressor: { type: "string" },
      threads: { type: "string" },
      tracks: { type: "string" },
      "no-tracks": { type: "boolean" },
      "stable-players": { type: "boolean" },
      also: { type: "string", multiple: true },
      follow: { type: "boolean" },
    },
  });
  const [input, outDir] = positionals;
  if (!input || !outDir || !values.replay)
    throw new ExitError("usage: replay encode <raw> <out-dir> --replay <replay.sdfz> [options]");

  function tierOutput(given: string): TierOutput {
    const [name, dir] = given.split("=");
    if (!name || !dir) throw new Error(`--also wants TIER=DIR, not ${given}`);
    return { tier: name, outDir: dir };
  }
  const tier = values.tier ?? DEFAULTS.tier;
  const outputs: TierOutput[] = [{ tier, outDir }, ...(values.also ?? []).map(tierOutput)];
  const [manifest] = await writeRecordings(
    input,
    outputs,
    {
      chunkFrames: Number(values["chunk-seconds"] ?? DEFAULTS.chunkSeconds) * 30,
      tier,
      compressor: values.compressor ?? DEFAULTS.compressor,
      threads: values.threads ? Number(values.threads) : undefined,
      stablePlayers: values["stable-players"],
      follow: values.follow,
      tracks: values["no-tracks"]
        ? []
        : ((values.tracks?.split(",") ?? DEFAULTS.tracks) as Track[]),
    },
    replayIdentity(values.replay),
  );
  if (!manifest) throw new Error("no manifest");
  const trackBytes = (t: Track) =>
    manifest.chunks.reduce((n, c) => n + (c.tracks?.[t]?.bytes ?? 0), 0);
  const bytes = manifest.chunks.reduce((n, c) => n + c.bytes, manifest.header.bytes);
  console.log(
    JSON.stringify({
      frames: manifest.frames.count,
      chunks: manifest.chunks.length,
      headerBytes: manifest.header.bytes,
      totalBytes: bytes,
      bytesPerSecond: Math.round(bytes / (manifest.frames.count / 30)),
      tracks: Object.fromEntries(manifest.tracks.map((t) => [t, trackBytes(t)])),
    }),
  );
}
