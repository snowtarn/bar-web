// replay key <replay file> [--compressor NAME]
// Prints the published version's key and its folder under the out root, as JSON
// (--compressor: the chunks' compressor, if not the default).
import { parseArgs } from "node:util";
import { ExitError } from "../../common/exit-error.ts";
import { replayIdentity } from "../../encode/identity.ts";
import { currentKey, defaultOptions, keyName, keyPath } from "../key.ts";

export async function run(args: string[]): Promise<void> {
  const { positionals, values } = parseArgs({
    args,
    allowPositionals: true,
    options: { compressor: { type: "string" } },
  });
  const [file] = positionals;
  if (!file) throw new ExitError("usage: replay key <replay file> [--compressor NAME]");
  const replay = replayIdentity(file);
  const key = currentKey(replay, defaultOptions(values.compressor));
  console.log(
    JSON.stringify({ id: replay.id, map: replay.map, name: keyName(key), path: keyPath(key), key }),
  );
}
