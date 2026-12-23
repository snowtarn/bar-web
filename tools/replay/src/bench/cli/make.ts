// replay benchmark-make [--engine FILE] [--game NAME] --out DIR <scenario>
// Makes the benchmark replay of a scenario (bench/scenario.ts: standard, large) with the native
// engine: DIR/benchmark-<scenario>.sdfz and every frame's checksum beside it (bench/make.ts).
// The game and the map (Starwatcher 1.0) come from $BAR_WEB_ROOT/data/content.
//   --engine  the native spring-headless (default: scripts/build-native.sh's, under RECOIL_DIR)
//   --game    the game version (default: the one bench/scenario.ts names)
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { ExitError } from "../../common/exit-error.ts";
import { barWebRoot, contentDir } from "../../common/workspace.ts";
import { makeReplay } from "../make.ts";
import { BENCHMARK_GAME, SCENARIOS } from "../scenario.ts";

const USAGE = `usage: replay benchmark-make [--engine FILE] [--game NAME] --out DIR <${Object.keys(SCENARIOS).join(" | ")}>`;
const SPEED = 100;

function nativeEngine(root: string): string {
  const recoil = process.env.RECOIL_DIR ?? join(root, "repos", "recoil");
  const arch = process.arch === "arm64" ? "arm64" : "amd64";
  return join(recoil, `build-${arch}-linux`, "install", "spring-headless");
}

export async function run(args: string[]): Promise<void> {
  const { positionals, values } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      engine: { type: "string" },
      game: { type: "string", default: BENCHMARK_GAME },
      out: { type: "string" },
    },
  });
  const name = positionals[0] ?? "";
  const scenario = SCENARIOS[name];
  if (!scenario || !values.out) throw new ExitError(USAGE);
  const root = barWebRoot();
  const replay = await makeReplay({
    name,
    scenario,
    game: values.game,
    engine: values.engine ?? nativeEngine(root),
    content: contentDir(root),
    out: resolve(values.out),
    speed: SPEED,
  });
  console.log(replay);
}
