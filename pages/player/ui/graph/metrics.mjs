// The metrics of the graph over the playback bar, from stats.json: summed over all teams without
// spoilers, one line per ally team with them. A linear scale from 0, so twice as high is twice
// as much.

import { binsOf, gameBins } from "./model.mjs";

// values: per ally team per bin, an amount per one-second bin or a level such as units alive.
const METRICS = [
  {
    id: "damage",
    short: "Damage",
    per: "per second",
    label: "Damage taken",
    unit: "/s",
    reduce: "max", // a column shows its fiercest second, so short fights stand out
    values: (stats) => stats.damageTaken,
  },
  {
    id: "units",
    short: "Units",
    per: "",
    label: "Units alive",
    unit: "",
    values: unitsPerAlly,
  },
  {
    id: "metal",
    short: "Metal",
    per: "per second",
    label: "Metal income",
    unit: "/s",
    values: (stats) => stats.series?.metalProduced,
  },
  {
    id: "energy",
    short: "Energy",
    per: "per second",
    label: "Energy income",
    unit: "/s",
    values: (stats) => stats.series?.energyProduced,
  },
  {
    id: "kills",
    short: "Kills",
    per: "per minute",
    label: "Units killed",
    unit: "/min",
    perMinute: true,
    values: (stats) => stats.series?.unitsKilled,
  },
  {
    id: "built",
    short: "Built",
    per: "per minute",
    label: "Units built",
    unit: "/min",
    perMinute: true,
    values: (stats) => stats.series?.unitsProduced,
  },
];

export const DEFAULT_METRIC = "damage";

function unitsPerAlly(stats) {
  const out = [];
  stats.teams.forEach(({ team, allyTeam }) => {
    const series = stats.unitsAlive[team] ?? [];
    out[allyTeam] ??= [];
    series.forEach((v, b) => {
      out[allyTeam][b] = (out[allyTeam][b] ?? 0) + v;
    });
  });
  return Array.from(out, (s) => s ?? []);
}

// A stats.json may have no series.
export function availableMetrics(stats) {
  if (!stats) return [];
  return METRICS.filter((m) => {
    const v = m.values(stats);
    return Array.isArray(v) && v.some((s) => s.length > 0);
  });
}

export function metricById(id) {
  return METRICS.find((m) => m.id === id) ?? null;
}

export function nextMetric(stats, id) {
  const list = availableMetrics(stats);
  const at = list.findIndex((m) => m.id === id);
  return list[(at + 1) % list.length]?.id ?? id;
}

export function allyTeamsOf(stats) {
  return [...new Set(stats.teams.map((t) => t.allyTeam))].sort((a, b) => a - b);
}

export function totalSeries(lists) {
  const length = Math.max(0, ...lists.map((s) => s?.length ?? 0));
  const sum = new Float64Array(length);
  for (const s of lists) for (let b = 0; b < (s?.length ?? 0); b++) sum[b] += s[b];
  return sum;
}

// NaN after the series' end: not simulated yet.
export function columnValues(series, columns, bins, { factor = 1, reduce = "mean" } = {}) {
  const out = new Float64Array(columns).fill(Number.NaN);
  for (let i = 0; i < columns; i++) {
    const [from, to] = binsOf(i, columns, bins);
    let sum = 0;
    let top = 0;
    let n = 0;
    for (let b = from; b < Math.min(to, series.length); b++) {
      sum += series[b];
      top = Math.max(top, series[b]);
      n++;
    }
    if (n > 0) out[i] = (reduce === "max" ? top : sum / n) * factor;
  }
  return out;
}

export function scaled(lines) {
  const finite = lines.flatMap((l) => [...l].filter(Number.isFinite));
  const max = Math.max(0, ...finite);
  const f = (v) => (max > 0 ? Math.max(0, v) / max : 0);
  return { max, heights: lines.map((l) => Array.from(l, (v) => (Number.isFinite(v) ? f(v) : v))) };
}

function factorOf(metric, stats) {
  return metric.perMinute ? (60 * stats.frames.perSecond) / stats.binFrames : 1;
}

export function graphLines(stats, metricId, columns, { spoilers }) {
  const metric = metricById(metricId);
  const lists = metric?.values(stats);
  if (!lists) return { metric, max: 0, lines: [] };
  const bins = gameBins(stats);
  const factor = factorOf(metric, stats);
  const raw = spoilers
    ? allyTeamsOf(stats).map((allyTeam) => ({ allyTeam, series: lists[allyTeam] ?? [] }))
    : [{ allyTeam: null, series: totalSeries(lists) }];
  const means = raw.map((r) =>
    columnValues(r.series, columns, bins, { factor, reduce: metric.reduce }),
  );
  const { max, heights } = scaled(means);
  return {
    metric,
    max,
    lines: raw.map((r, i) => ({ allyTeam: r.allyTeam, heights: heights[i] })),
  };
}

export function valuesAt(stats, metricId, frame) {
  const metric = metricById(metricId);
  const lists = metric?.values(stats) ?? [];
  const bin = Math.floor((frame - stats.frames.first) / stats.binFrames);
  const factor = metric ? factorOf(metric, stats) : 1;
  const at = (s) => (s && bin >= 0 && bin < s.length ? s[bin] * factor : null);
  const perAlly = allyTeamsOf(stats).map((allyTeam) => ({ allyTeam, value: at(lists[allyTeam]) }));
  const known = perAlly.filter((p) => p.value !== null);
  return {
    total: known.length > 0 ? known.reduce((s, p) => s + p.value, 0) : null,
    perAlly,
  };
}
