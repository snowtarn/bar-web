// replay unpack <package> <dir> --replay FILE
// A recording made elsewhere, checked and unpacked into <dir> as `replay encode` writes it
// (../unpack.ts). Exits 4 when its checksums are not the replay's, 6
// when it is no recording of the replay that could be published.
import { parseArgs } from "node:util";
import { ExitError } from "../../common/exit-error.ts";
import { replayIdentity } from "../../encode/replay-identity.ts";
import { unpack, verify } from "../unpack.ts";

export async function run(args: string[]): Promise<void> {
  const { positionals, values } = parseArgs({
    args,
    allowPositionals: true,
    options: { replay: { type: "string" } },
  });
  const [file, dir] = positionals;
  if (!file || !dir || !values.replay)
    throw new ExitError("usage: replay unpack <package> <dir> --replay FILE");
  verify(await unpack(file, replayIdentity(values.replay), dir), values.replay);
}
