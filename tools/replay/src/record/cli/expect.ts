// replay expect <replay file> [--reference FILE]
// Prints what a run of the replay must reproduce, as JSON for the replay page
// (pages/player/replay/sync-check.mjs): {replay, map, engineVersion, lastFrame, demo: [[frame,
// player, checksum]]}, and with a reference run's checksums (checksums.txt[.gz]) its frames up
// to the replay's last keyframe as reference: {source, frames: [[frame, checksum]]}.
import { basename, resolve } from "node:path";
import { parseArgs } from "node:util";
import { ExitError } from "../../common/exit-error.ts";
import { expectedOf, readChecksums } from "../checksums.ts";

export async function run(args: string[]): Promise<void> {
  const { positionals, values } = parseArgs({
    args,
    allowPositionals: true,
    options: { reference: { type: "string" } },
  });
  const [replay] = positionals;
  if (!replay) throw new ExitError("usage: replay expect <replay file> [--reference FILE]");
  const expected = expectedOf(replay, basename(replay));
  if (!values.reference) {
    console.log(JSON.stringify(expected));
    return;
  }
  const source = resolve(values.reference);
  const frames = [...readChecksums(source)]
    .filter(([frame]) => frame <= expected.lastFrame)
    .sort(([a], [b]) => a - b);
  console.log(JSON.stringify({ ...expected, reference: { source, frames } }));
}
