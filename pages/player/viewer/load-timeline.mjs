// How long each part of a game's load took, from the run's phases ({phase, atMs} on the page's
// clock): the stretch from one milestone to the next one present. A milestone that never came
// leaves its stretch out, and its time counts in the next stretch that is there.

// [field, the phase that ends the stretch before it]: in the order a load goes through them.
const MILESTONES = [
  ["files", "load-engine"], // the files: looked up, checked against the stored ones, downloaded
  ["program", "prepared"], // the engine's script and program fetched, compiled and started
  ["boot", "engine-archive"], // the engine's own start until it opens the game's archives
  ["archive", "engine-map"], // the archives checked
  ["map", "engine-game"], // the map loaded
  ["game", "start"], // the game loaded, until its first frame
  ["shown", "shown"], // the interface made: the map shows, the player can place a start
  ["ready", "first-picture"], // until a frame after the start is drawn: placing included
];

// A wall-clock time (a worker's timeOrigin + now) on this page's clock.
export const pageMs = (wallMs, origin = performance.timeOrigin) => Math.round(wallMs - origin);

// Adds {phase, atMs} to `phases` unless it is there already. Whether it was added.
export function markOnce(phases, phase, atMs = performance.now()) {
  if (phases.some((p) => p.phase === phase)) return false;
  phases.push({ phase, atMs: Math.round(atMs) });
  return true;
}

const firstAt = (phases, name) => phases.find((p) => p.phase === name)?.atMs;

// {files_ms, program_ms, ...}: each stretch's milliseconds, from the first phase on.
export function loadTimeline(phases) {
  let from = phases[0]?.atMs;
  const spans = {};
  for (const [field, phase] of MILESTONES) {
    const at = firstAt(phases, phase);
    if (at === undefined || from === undefined) continue;
    spans[`${field}_ms`] = Math.max(0, Math.round(at - from));
    from = at;
  }
  return spans;
}
