// replay dump [--shots FILE] [--neutral-players] <raw recording> <out-dir> <name> <frame>...
// Writes the engine's block at each frame as the viewer's capture does
// (compactBlockCopy, gzipped, paused at that frame: paused-status.ts):
// <out-dir>/<name>-<frame>.block.gz, for drawing the same frame from the
// engine's block and from a recording, and for the conformance suite's dump.
// --shots FILE: projectiles added to each block first (added-shots.ts;
// a JSON array of {weapon, team, position, velocity}), for a test fixture.
// --neutral-players: the players' names, countries and ranks replaced by
// invented ones (neutral-players.ts), for a fixture that is published.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { compactBlockCopy } from "../../../../../renderer/ts/scene/src/reader/block-copy.ts";
import { ExitError } from "../../common/exit-error.ts";
import { addShots } from "../added-shots.ts";
import { neutralisePlayers } from "../neutral-players.ts";
import { writePausedStatus } from "../paused-status.ts";
import { rawFileStream } from "../raw-file.ts";
import { Recording } from "../recording.ts";

export async function run(args: string[]): Promise<void> {
  args = [...args];
  const shotsAt = args.indexOf("--shots");
  const shots =
    shotsAt >= 0 ? JSON.parse(readFileSync(args.splice(shotsAt, 2)[1] as string, "utf8")) : [];
  const neutral = args.includes("--neutral-players");
  if (neutral) args.splice(args.indexOf("--neutral-players"), 1);
  const [raw, outDir, name, ...frameArgs] = args;
  if (!raw || !outDir || !name || frameArgs.length === 0)
    throw new ExitError(
      "usage: replay dump [--shots FILE] [--neutral-players] <raw> <out-dir> <name> <frame>...",
    );
  const wanted = new Set(frameArgs.map(Number));
  const last = Math.max(...wanted);
  mkdirSync(outDir, { recursive: true });
  const recording = new Recording();
  for await (const f of recording.frames(rawFileStream(raw))) {
    if (wanted.has(f.frame)) {
      const block = recording.start?.replay.block.slice();
      if (block) addShots(block, f.frame, shots);
      const copy = block && compactBlockCopy(block.buffer, 0);
      if (!copy) throw new Error(`no block at frame ${f.frame}`);
      writePausedStatus(copy, f.frame);
      if (neutral) neutralisePlayers(copy);
      writeFileSync(join(outDir, `${name}-${f.frame}.block.gz`), gzipSync(copy));
      console.log(`frame ${f.frame}: ${copy.length} bytes`);
    }
    if (f.frame >= last) break;
  }
}
