// A run's per-frame checksums ("<frame> <hex>" lines, plain or gzipped: the recorder's
// checksum file or the logger widget's) against those the replay's original players
// reported, with the replay page's own rules (pages/player/replay/sync-check.mjs).
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import { type ExpectedRun, expectedFromDemo } from "../../../../pages/player/data/demo.mjs";
import {
  compareWithDemo,
  type DemoComparison,
  firstDifference,
  parseChecksums,
  reproduces,
} from "../../../../pages/player/replay/sync-check.mjs";

export function readChecksums(path: string): Map<number, number> {
  const bytes = readFileSync(path);
  return parseChecksums((path.endsWith(".gz") ? gunzipSync(bytes) : bytes).toString("utf8"));
}

/** The replay file's own checksums and end, unpacked. */
export function expectedOf(replay: string, name = ""): ExpectedRun {
  return expectedFromDemo(gunzipSync(readFileSync(replay)), name);
}

// The recorder's line at the game's end, with the frame the engine puts before every line. A
// player's chat line starts with the player's name, so it is never taken for it.
const GAME_END = /^\[t=[^\]]*\]\[f=(\d+)\] \[Recorder\] game over, recording ends/m;

/** The frame at which the game of a run ended, from its engine.log; Infinity when the log names
 * none, so that no frame counts as after it. */
export function gameEnd(runDir: string): number {
  const log = join(runDir, "engine.log");
  const found = existsSync(log) ? GAME_END.exec(readFileSync(log, "utf8")) : null;
  return found ? Number(found[1]) : Number.POSITIVE_INFINITY;
}

/** The first frame at which a run is not the recorded game, with both checksums (hex). */
export interface Desync {
  frame: number;
  recorded: string;
  computed: string;
}

export interface Verdict {
  ok: boolean;
  lines: string[];
  desync?: Desync;
}

const hex = (checksum: number | undefined) => (checksum ?? 0).toString(16).padStart(8, "0");

function firstDesync(ours: Map<number, number>, demo: ExpectedRun["demo"], frames: number[]) {
  const frame = Math.min(...frames);
  const reported = demo.find(([at, , checksum]) => at === frame && checksum !== ours.get(frame));
  return { frame, recorded: hex(reported?.[2]), computed: hex(ours.get(frame)) };
}

// The players whose own game was out of sync, each with its reports most of the others outvote.
function ownDesyncs(outvoted: DemoComparison["outvoted"]): string[] {
  return [...Map.groupBy(outvoted, ([, player]) => player)].map(([player, reports]) => {
    const frames = reports.map(([frame]) => frame);
    return `player ${player} was out of sync in the game itself: ${frames.length} checksums, frames ${Math.min(...frames)} to ${Math.max(...frames)}`;
  });
}

/** The run's checksum must be the one the replay's players reported for the same frame, or the
 * one most of them did where a player's own game was out of sync. Frames after the game's end
 * (`end`) may be missing: the engine quits 12 seconds after it by the clock, however few frames a
 * busy machine has played by then, and the recording has ended. Those it did play must match. */
export function againstDemo(
  ours: Map<number, number>,
  expected: ExpectedRun,
  end = Number.POSITIVE_INFINITY,
): Verdict {
  const due = expected.demo.filter(([frame]) => frame <= end || ours.has(frame));
  const c: DemoComparison = compareWithDemo(ours, due);
  const lines = [
    `demo checksums: ${c.total}, matched: ${c.matched}, missing: ${c.missing.length}, mismatched: ${c.mismatched.length}`,
  ];
  const late = expected.demo.length - due.length;
  if (late > 0) lines.push(`not played after the game's end at frame ${end}: ${late} checksums`);
  lines.push(...ownDesyncs(c.outvoted));
  if (c.mismatched.length === 0) return { ok: reproduces(c), lines };
  const desync = firstDesync(ours, due, c.mismatched);
  const { frame, recorded, computed } = desync;
  lines.push(`first mismatch at frame ${frame}: recorded ${recorded}, computed ${computed}`);
  return { ok: false, lines, desync };
}

/** The last frame two runs of a replay are compared at: a game that ends itself, as a benchmark
 * battle does, may quit before a run has written the checksum of the replay's last frame. */
export const lastSharedFrame = (expected: Pick<ExpectedRun, "lastFrame">): number =>
  expected.lastFrame - 1;

/** The run's checksums must equal a reference run's on every frame up to `until`. */
export function againstReference(
  ours: Map<number, number>,
  reference: Map<number, number>,
  until: number,
): Verdict {
  const frame = firstDifference(ours, reference, until);
  if (frame === null) return { ok: true, lines: [`IDENTICAL up to frame ${until}`] };
  return {
    ok: false,
    lines: [`DIFFER at frame ${frame}: ${ours.get(frame)} against ${reference.get(frame)}`],
  };
}
