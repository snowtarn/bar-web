// replay cursors <key folder> --replay <replay file (.sdfz)>
// Adds the players' cursors and clicks to a published replay (cursors.ts):
// cursors/ in every tier, publish.json written again. Run it again to replace them.
import { parseArgs } from "node:util";
import { ExitError } from "../../common/exit-error.ts";
import { addCursors } from "../cursors.ts";

export async function run(args: string[]): Promise<void> {
  const { positionals, values } = parseArgs({
    args,
    allowPositionals: true,
    options: { replay: { type: "string" } },
  });
  const [keyDir] = positionals;
  if (!keyDir || !values.replay)
    throw new ExitError("usage: replay cursors <key folder> --replay <replay file>");
  const [index] = await addCursors(keyDir, values.replay);
  if (index) {
    const bytes = index.parts.reduce((n, p) => n + (p.bytes ?? 0), 0);
    const { samples, clicks, players } = index;
    console.log(
      JSON.stringify({
        players: players.length,
        samples,
        clicks,
        parts: index.parts.length,
        bytes,
      }),
    );
  }
}
