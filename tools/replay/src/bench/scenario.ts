// The benchmark battles: BAR's own benchmark (its scenario 023, `luarules benchmark`), started by
// the game's `debugcommands` modoption. Two armies are spawned a few units at a time around the
// map's middle until each has its number, and every unit lost is replaced, so the fight stays as
// heavy as it is until the game quits. The random seed is fixed, but the order that starts the battle
// goes through the game server and arrives a frame earlier or later, so each making is its own
// battle of the same weight: what repeats exactly is the replay, so keep the file.

export interface Scenario {
  units: number; // each side's army, kept at this number
  step: number; // units a side spawns every third frame while below it
  frames: number; // the game quits at this frame
}

export const SCENARIOS: Record<string, Scenario> = {
  standard: { units: 650, step: 10, frames: 2400 },
  large: { units: 2000, step: 30, frames: 1500 },
};

/** The game version the scenarios are made with unless another is asked for. */
export const BENCHMARK_GAME = "Beyond All Reason test-32235-f9206a9";
export const BENCHMARK_MAP = "Starwatcher 1.0";

const ARMIES = ["corak", "armpw"];
const RADIUS = 2040;
const SEED = 20230;

function commands({ units, step, frames }: Scenario): string {
  const benchmark = `luarules benchmark ${ARMIES.join(" ")} ${units} ${step} ${RADIUS}`;
  return `100:cheat 1|150:${benchmark}|${frames}:quitforce`;
}

const block = (name: string, body: string): string => `[${name}]\n{\n${body}}\n`;

const team = (n: number, side: string, x: number): string =>
  block(
    `TEAM${n}`,
    `TeamLeader=0;\nAllyTeam=${n};\nSide=${side};\nStartPosX=${x};\nStartPosZ=800;\n`,
  );

/** The game's start script: one player against an AI that does nothing, no end but its last frame. */
export function scenarioScript(scenario: Scenario, game: string, port: number): string {
  return block(
    "GAME",
    [
      `GameType=${game};\nMapName=${BENCHMARK_MAP};\n`,
      `IsHost=1;\nHostIP=127.0.0.1;\nHostPort=${port};\nOnlyLocal=1;\nMyPlayerName=Benchmark;\n`,
      `StartPosType=3;\nFixedRNGSeed=${SEED};\nNumPlayers=1;\nNumTeams=2;\nNumAllyTeams=2;\n`,
      block("MODOPTIONS", `debugcommands=${commands(scenario)};\ndeathmode=neverend;\n`),
      block("PLAYER0", "Name=Benchmark;\nTeam=0;\nSpectator=0;\n"),
      block("AI0", "Name=Null;\nShortName=NullAI;\nTeam=1;\nHost=0;\n"),
      team(0, "Armada", 100),
      team(1, "Cortex", 4000),
      block("ALLYTEAM0", "NumAllies=0;\n"),
      block("ALLYTEAM1", "NumAllies=0;\n"),
    ].join(""),
  );
}
