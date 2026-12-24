// replay verify <run dir> <replay file> [--reference FILE]
// A run's checksums (<run dir>/checksums.txt.gz, as an engine run writes them) against those
// the replay carries (frames after the game's end, which the run's engine.log names, may be
// missing), and with --reference against a reference run's (checksums.txt[.gz]) up
// to the frame before the replay's last (lastSharedFrame). Prints the counts; exits 1 if anything differs.
import { join } from "node:path";
import { parseArgs } from "node:util";
import { ExitError } from "../../common/exit-error.ts";
import {
  againstDemo,
  againstReference,
  expectedOf,
  gameEnd,
  lastSharedFrame,
  readChecksums,
} from "../checksums.ts";

export async function run(args: string[]): Promise<void> {
  const { positionals, values } = parseArgs({
    args,
    allowPositionals: true,
    options: { reference: { type: "string" } },
  });
  const [runDir, replay] = positionals;
  if (!runDir || !replay)
    throw new ExitError("usage: replay verify <run dir> <replay file> [--reference FILE]");
  const ours = readChecksums(join(runDir, "checksums.txt.gz"));
  const expected = expectedOf(replay);
  const verdicts = [againstDemo(ours, expected, gameEnd(runDir))];
  if (values.reference)
    verdicts.push(
      againstReference(ours, readChecksums(values.reference), lastSharedFrame(expected)),
    );
  for (const v of verdicts) for (const line of v.lines) console.log(line);
  if (!verdicts.every((v) => v.ok)) throw new ExitError("the run does not reproduce the replay");
}
