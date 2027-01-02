// What the graphs over the playback bar show, from a replay's stats.json, as plain values for any
// number of columns; draw.mjs draws them.

export const MARKER_LABELS = {
  "commander-died": "Commander destroyed",
  tier2: "First tier 2 unit",
  tier3: "First tier 3 unit",
  nuke: "Nuclear launch",
  "team-died": "Player out",
  "ally-eliminated": "Team eliminated",
};
// Markers only a replay with an events file has (events/marks.mjs).
const EVENT_MARKER_LABELS = {
  "dear-loss": "Expensive loss",
  "commander-flown": "Commander flown",
  "large-gift": "Large gift or capture",
};
const LABELS = { ...MARKER_LABELS, ...EVENT_MARKER_LABELS };
// A mark may bring its own words (own-marks.mjs): `label` for itself, `kindLabel` for several.
const kindLabel = (e) => e.kindLabel ?? LABELS[e.kind] ?? e.kind;
const labelOf = (e) => e.label ?? kindLabel(e);

/** The kinds the legend names, [kind, label]: every replay's, and those of its events it has. */
export function legendKinds(stats) {
  const there = new Set((stats?.events ?? []).map((e) => e.kind));
  const ofEvents = Object.entries(EVENT_MARKER_LABELS).filter(([kind]) => there.has(kind));
  return [...Object.entries(MARKER_LABELS), ...ofEvents];
}

// At least one bin per column.
export function binsOf(i, columns, bins) {
  const from = Math.floor((i * bins) / columns);
  const to = Math.max(from + 1, Math.floor(((i + 1) * bins) / columns));
  return [Math.min(from, bins - 1), Math.min(to, bins)];
}

// A series may be shorter while the engine viewer is still simulating the game.
export function gameBins(stats) {
  const { first, last } = stats.frames;
  return Math.max(1, Math.floor((last - first) / stats.binFrames) + 1);
}

// A column wholly after the series' end is `empty`.
function columnMax(series, columns, bins = series.length, empty = 0) {
  const out = new Float64Array(columns).fill(empty);
  if (series.length === 0 || bins === 0) return out;
  for (let i = 0; i < columns; i++) {
    const [from, to] = binsOf(i, columns, bins);
    for (let b = from; b < Math.min(to, series.length); b++)
      out[i] = Math.max(b === from ? 0 : out[i], series[b]);
  }
  return out;
}

function addInto(sum, series) {
  for (let b = 0; b < series.length; b++) sum[b] += series[b];
}

export function totalDamage(stats) {
  const bins = Math.max(0, ...stats.damageTaken.map((s) => s.length));
  const sum = new Float64Array(bins);
  for (const series of stats.damageTaken) addInto(sum, series);
  return sum;
}

export function linearHeights(values) {
  const max = Math.max(0, ...values);
  if (max <= 0) return Array.from(values, () => 0);
  return Array.from(values, (v) => Math.max(0, v) / max);
}

export function intensity(stats, columns) {
  return linearHeights(columnMax(totalDamage(stats), columns, gameBins(stats)));
}

// Markers of one kind closer than `mergeWithin` merge into one with a count: a long game can have
// a hundred nuclear launches. Shown whether or not spoilers are: the project owner's decision.
export function markers(stats, { mergeWithin = 0 } = {}) {
  const { first, last } = stats.frames;
  const span = Math.max(1, last - first);
  const out = [];
  const lastOfKind = new Map();
  for (const e of [...stats.events].sort((a, b) => a.frame - b.frame)) {
    const at = Math.min(1, Math.max(0, (e.frame - first) / span));
    const previous = lastOfKind.get(e.kind);
    if (previous && at - previous.lastAt <= mergeWithin) {
      previous.count++;
      previous.lastAt = at;
      previous.events.push(e);
      previous.label = `${kindLabel(e)} ×${previous.count}`;
      continue;
    }
    const marker = {
      ...e,
      at,
      lastAt: at,
      count: 1,
      label: labelOf(e),
      events: [e],
    };
    lastOfKind.set(e.kind, marker);
    out.push(marker);
  }
  return out;
}

// The markers whose count is written: one that a later marker's count within `room` would be printed
// over leaves its own out, as the later marker lies on top.
export function writtenCounts(marks, room) {
  const written = new Set();
  let next = Number.POSITIVE_INFINITY;
  for (const mark of [...marks].reverse()) {
    if (mark.count < 2 || next - mark.at < room) continue;
    written.add(mark);
    next = mark.at;
  }
  return written;
}

// Fighting: summed damage above `share` of the game's largest bin.
export function nextFight(stats, frame, share = 0.15) {
  const sum = totalDamage(stats);
  const max = Math.max(0, ...sum);
  if (max <= 0) return null;
  const from = Math.floor((frame - stats.frames.first) / stats.binFrames) + 1;
  const quietBefore = (b) => b === 0 || sum[b - 1] < share * max;
  for (let b = Math.max(0, from); b < sum.length; b++)
    if (sum[b] >= share * max && quietBefore(b)) return stats.frames.first + b * stats.binFrames;
  return null;
}

function whoOf(e, { teamName, allyName }) {
  if (e.team !== undefined) return teamName(e.team);
  return e.allyTeam === undefined ? null : allyName(e.allyTeam);
}

export function eventText(e, { clock, ...names }) {
  const what = [labelOf(e), e.what].filter(Boolean).join(", ");
  return [what, whoOf(e, names), clock(e.frame)].filter(Boolean).join(" · ");
}
