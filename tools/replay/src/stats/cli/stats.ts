// replay stats --raw <raw recording> --replay <replay file> --out <dir> [--follow]
// replay stats <recording dir> --out <dir> [--replay <replay file>]
// Gathers the replay's statistics from the recording's own data (gather.ts): from the raw
// recording, also while it is recorded (--follow), or from a recording's directory with the
// stream decoder, with the same result. Writes <out>/stats.json; with the replay file also its
// chat into stats.json and the players' cameras into <out>/cameras.json (messages.ts).
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { gunzipSync } from "node:zlib";
import { replayMessages } from "../../../../../pages/player/data/replay-messages.mjs";
import { ExitError } from "../../common/exit-error.ts";
import { FileSource } from "../../encode/file-source.ts";
import { replayIdentity } from "../../encode/replay-identity.ts";
import { type BlockFrame, type Gathered, gather } from "../gather.ts";
import { type CameraFile, cameraSamples, chatLines } from "../messages.ts";
import { rawFrames, streamFrames } from "../sources.ts";

const USAGE =
  "usage: replay stats --raw FILE --replay FILE --out DIR [--follow] | <recording dir> --out DIR [--replay FILE]";

interface Source {
  frames: AsyncIterable<BlockFrame>;
  replay: unknown; // the replay's identity as the recording's manifest names it
}

async function source(dir: string | undefined, raw?: string, replay?: string, follow?: boolean) {
  if (raw && replay) return { frames: rawFrames(raw, follow), replay: replayIdentity(replay) };
  if (!dir) throw new ExitError(USAGE);
  const manifest = await new FileSource(dir).manifest();
  return { frames: streamFrames(dir), replay: manifest.replay } satisfies Source;
}

// The chat into `result`, and the players' cameras as a cameras.json.
async function addMessages(gathered: Gathered, result: Record<string, unknown>, replay: string) {
  const messages = replayMessages(gunzipSync(await readFile(replay)));
  const players = gathered.players;
  result.chat = chatLines(messages.chat, new Map(players.map((p) => [p.id, p.name])));
  const playing = players.filter((p) => !p.spectator);
  const cameras: CameraFile = {
    format: "bar-replay-cameras",
    version: 1,
    players: playing.map((p) => ({ player: p.id, name: p.name, team: p.team })),
    samples: cameraSamples(messages.cameras, new Set(playing.map((p) => p.id))),
  };
  return cameras;
}

export async function run(args: string[]): Promise<void> {
  const { positionals, values } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      out: { type: "string" },
      raw: { type: "string" },
      replay: { type: "string" },
      follow: { type: "boolean" },
    },
  });
  const out = values.out;
  if (!out) throw new ExitError(USAGE);
  const started = performance.now();
  const { frames, replay } = await source(positionals[0], values.raw, values.replay, values.follow);
  const gathered = await gather(frames);
  const result: Record<string, unknown> = { ...gathered.result, replay };
  if (values.replay) {
    const cameras = await addMessages(gathered, result, values.replay);
    await writeFile(join(out, "cameras.json"), JSON.stringify(cameras));
  }
  await writeFile(join(out, "stats.json"), JSON.stringify(result));
  console.log(
    JSON.stringify({
      frames: gathered.frames.last - gathered.frames.first + 1,
      seconds: Math.round((performance.now() - started) / 1000),
      events: (result.events as unknown[]).length,
    }),
  );
}
