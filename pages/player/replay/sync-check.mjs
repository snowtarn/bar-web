// Checks a replay run against what it must reproduce (expected.json from
// `replay expect`): the checksums the original players reported, and a
// reference run's per-frame checksums up to the end of the recorded game.
// The replay tool checks its recordings with the same functions (tools/replay record).

// "<frame> <hex>" lines, as the logger widget (sync_logger.lua) writes them, to frame -> checksum.
export function parseChecksums(text) {
  const checksums = new Map();
  for (const line of text.split("\n")) {
    const [frame, hex] = line.trim().split(/\s+/);
    if (frame && hex) checksums.set(Number(frame), Number.parseInt(hex, 16));
  }
  return checksums;
}

// Map.groupBy, which the oldest browsers the site supports do not have.
function groupBy(items, keyOf) {
  const groups = new Map();
  for (const item of items) {
    const key = keyOf(item);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(item);
  }
  return groups;
}

// frame -> the checksum more than half of its reports give; no entry where there is none.
function agreedChecksums(demo) {
  const agreed = new Map();
  for (const [frame, reports] of groupBy(demo, ([frame]) => frame)) {
    for (const [checksum, same] of groupBy(reports, ([, , checksum]) => checksum))
      if (same.length > reports.length / 2) agreed.set(frame, checksum);
  }
  return agreed;
}

// demo: [frame, player, checksum] triples. Counts each player's report. A player whose own game
// went out of sync reports other checksums than the rest: a report that differs from ours is
// `outvoted` ([frame, player]) where ours is the one most of the players agree on.
export function compareWithDemo(ours, demo) {
  const agreed = agreedChecksums(demo);
  const missing = [];
  const mismatched = [];
  const outvoted = [];
  for (const [frame, player, checksum] of demo) {
    if (!ours.has(frame)) missing.push(frame);
    else if (ours.get(frame) === checksum) continue;
    else if (ours.get(frame) === agreed.get(frame)) outvoted.push([frame, player]);
    else mismatched.push(frame);
  }
  const matched = demo.length - missing.length - mismatched.length - outvoted.length;
  return { total: demo.length, matched, missing, mismatched, outvoted };
}

// The recorder's line at the game's end, with the frame the engine puts before every line. A
// player's chat line starts with the player's name, so it is never taken for it.
const GAME_END = /^\[t=[^\]]*\]\[f=(\d+)\] \[Recorder\] game over, recording ends/m;

/** The frame at which a recording run's log says that the game ended; Infinity when it names
 * none, so that no frame counts as after it. */
export function gameEndIn(log) {
  const found = GAME_END.exec(log);
  return found ? Number(found[1]) : Number.POSITIVE_INFINITY;
}

/** Of the players' reports those a recording run must reproduce. Frames after the game's end
 * (`end`) may be missing: the engine quits 12 seconds after it by the clock, however few frames a
 * busy machine has played by then, and the recording has ended. Those it did play must match. */
export const dueReports = (demo, ours, end) =>
  demo.filter(([frame]) => frame <= end || ours.has(frame));

// Whether a run with this comparison played the recorded game.
export function reproduces({ total, missing, mismatched }) {
  return total > 0 && missing.length === 0 && mismatched.length === 0;
}

// Follows our checksum log as the engine writes it against the players' reports in the demo
// (`demo`: [frame, player, checksum] triples): feed(text) takes what was added to the log since
// (a line may be cut, the rest comes next time) and returns the first frame whose checksum none
// of the players reported, or null while there is none.
export class LiveSync {
  constructor(demo) {
    this.reported = new Map();
    for (const [frame, , checksum] of demo) {
      if (!this.reported.has(frame)) this.reported.set(frame, new Set());
      this.reported.get(frame).add(checksum);
    }
    this.partial = "";
    this.first = null;
  }

  feed(text) {
    if (this.first !== null) return this.first;
    const lines = (this.partial + text).split("\n");
    this.partial = lines.pop();
    for (const [frame, checksum] of parseChecksums(lines.join("\n"))) {
      const reported = this.reported.get(frame);
      if (reported && !reported.has(checksum)) {
        this.first = frame;
        break;
      }
    }
    return this.first;
  }
}

// The lowest frame up to `until` whose checksum differs or exists in only one of the two.
export function firstDifference(a, b, until) {
  let first = null;
  for (const frame of new Set([...a.keys(), ...b.keys()])) {
    if (frame > until || a.get(frame) === b.get(frame)) continue;
    if (first === null || frame < first) first = frame;
  }
  return first;
}

function compareWithReference(ours, frames, until) {
  const reference = new Map(frames);
  const compared = [...reference.keys()].filter((f) => f <= until).length;
  return { compared, firstDifference: firstDifference(ours, reference, until) };
}

// Nearest-rank percentile, fraction in (0, 1].
export function percentile(values, fraction) {
  const ordered = [...values].sort((x, y) => x - y);
  return ordered[Math.max(Math.ceil(fraction * ordered.length) - 1, 0)];
}

// Sim milliseconds of frames 1 to `until` from timing.csv ("frame,sim_ms" with a header).
function simTimes(csv, until) {
  return csv
    .split("\n")
    .slice(1)
    .map((line) => line.split(","))
    .filter(([frame, ms]) => ms !== undefined && Number(frame) > 0 && Number(frame) <= until)
    .map(([, ms]) => Number(ms));
}

export function simSummary(csv, until) {
  const times = simTimes(csv, until);
  if (times.length === 0) return { frames: 0 };
  const mean = times.reduce((sum, t) => sum + t, 0) / times.length;
  return { frames: times.length, meanMs: round3(mean), p99Ms: round3(percentile(times, 0.99)) };
}

function round3(x) {
  return Math.round(x * 1000) / 1000;
}

// What a run of the first `frames` frames must reproduce (frames=N): the checksums of the
// frames before the one it ends at.
export function expectedUntil(expected, frames) {
  if (frames === undefined) return expected;
  const before = ([frame]) => frame < frames;
  const reference = expected.reference && {
    ...expected.reference,
    frames: expected.reference.frames.filter(before),
  };
  return {
    ...expected,
    demo: expected.demo.filter(before),
    lastFrame: Math.min(expected.lastFrame, frames - 1),
    ...(reference ? { reference } : {}),
  };
}

// The verdict the page reports: everything the run must reproduce, and an error if it did not.
// `end`: the game's end in a recording run (dueReports).
export function verify(checksumText, expected, end = Number.POSITIVE_INFINITY) {
  const ours = parseChecksums(checksumText);
  const demo = compareWithDemo(ours, dueReports(expected.demo, ours, end));
  const reference = expected.reference
    ? compareWithReference(ours, expected.reference.frames, expected.lastFrame)
    : null;
  const problems = [];
  if (!reproduces(demo)) {
    problems.push(`demo checksums matched ${demo.matched} of ${demo.total}`);
  }
  if (reference && reference.firstDifference !== null) {
    problems.push(`differs from the reference run at frame ${reference.firstDifference}`);
  }
  return {
    framesLogged: ours.size,
    lastFrame: expected.lastFrame,
    demo: {
      ...demo,
      missing: demo.missing.slice(0, 10),
      mismatched: demo.mismatched.slice(0, 10),
      outvoted: demo.outvoted.slice(0, 10),
    },
    reference,
    ok: problems.length === 0,
    problems,
  };
}
