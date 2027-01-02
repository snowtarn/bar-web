// replay key <replay file> [--compressor NAME]
// Prints the published version's key and its folder under the out root, as JSON
// (--compressor: the chunks' compressor, if not the default).
// replay key --own
// Prints the name of the folder that this tool publishes every replay into.
import { parseArgs } from "node:util";
import { ExitError } from "../../common/exit-error.ts";
import { replayIdentity } from "../../encode/replay-identity.ts";
import { keyFor, keyName, keyPath, ownKeyName } from "../key.ts";

export async function run(args: string[]): Promise<void> {
  const { positionals, values } = parseArgs({
    args,
    allowPositionals: true,
    options: { compressor: { type: "string" }, own: { type: "boolean" } },
  });
  if (values.own) return console.log(ownKeyName());
  const [file] = positionals;
  if (!file) throw new ExitError("usage: replay key <replay file> [--compressor NAME] | --own");
  const replay = replayIdentity(file);
  const key = keyFor(replay, values.compressor);
  console.log(
    JSON.stringify({ id: replay.id, map: replay.map, name: keyName(key), path: keyPath(key), key }),
  );
}
