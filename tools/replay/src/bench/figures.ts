// A benchmark run's figures over its heavy part, the spread over several runs, and the difference
// between two engines played in turns. From the logger's files (engine/widgets/sync_logger.lua).

export interface Part {
  from: number; // the first frame
  to: number; // the frame it ends before
}

export interface Figures {
  framesPerSecond: number; // by the clock, what a viewer gets with nothing drawn
  meanMs: number; // the simulation's own time per frame
  medianMs: number;
  p95Ms: number;
  units: number; // the most units alive at a time
}

export interface Spread {
  mean: number;
  deviation: number; // the sample's standard deviation; 0 for one run
  min: number;
  max: number;
}

const rows = (csv: string): number[][] =>
  csv
    .trim()
    .split("\n")
    .slice(1)
    .map((line) => line.split(",").map(Number));

const mean = (values: number[]): number => values.reduce((sum, v) => sum + v, 0) / values.length;

function atFraction(sorted: number[], fraction: number): number {
  return sorted[Math.max(Math.ceil(fraction * sorted.length) - 1, 0)] as number;
}

/** The figures from timing.csv ("frame,sim_ms") and stats.csv ("frame,units,lua_heap_kib,wall_s"). */
export function figures(timing: string, stats: string, part: Part): Figures {
  const inside = (frame: number) => frame >= part.from && frame < part.to;
  const times = rows(timing)
    .filter(([frame]) => inside(frame as number))
    .map(([, ms]) => ms as number)
    .sort((a, b) => a - b);
  const marks = rows(stats).filter(([frame]) => inside(frame as number) || frame === part.to);
  const first = marks[0];
  const last = marks.at(-1);
  if (times.length === 0 || !first || !last || first === last)
    throw new Error(`the run logged no frames ${part.from} to ${part.to}`);
  return {
    framesPerSecond:
      ((last[0] as number) - (first[0] as number)) / ((last[3] as number) - (first[3] as number)),
    meanMs: mean(times),
    medianMs: atFraction(times, 0.5),
    p95Ms: atFraction(times, 0.95),
    units: Math.max(...marks.map(([, units]) => units as number)),
  };
}

export function spread(values: number[]): Spread {
  const middle = mean(values);
  const squares = values.reduce((sum, v) => sum + (v - middle) ** 2, 0);
  return {
    mean: middle,
    deviation: values.length > 1 ? Math.sqrt(squares / (values.length - 1)) : 0,
    min: Math.min(...values),
    max: Math.max(...values),
  };
}

// Student's t for a 95 % interval, by degrees of freedom from 1; 2 beyond the table.
const T95 = [
  12.71, 4.3, 3.18, 2.78, 2.57, 2.45, 2.36, 2.31, 2.26, 2.23, 2.2, 2.18, 2.16, 2.14, 2.13,
];

/** How much more `b` is than `a`, in percent, from runs in pairs (a[i] beside b[i]): the mean and
 * half the width of its 95 % interval. An interval that holds 0 shows no difference. */
export function difference(a: number[], b: number[]): { percent: number; margin: number } {
  const ratios = spread(b.map((value, i) => 100 * (value / (a[i] as number) - 1)));
  const t = T95[b.length - 2] ?? 2;
  return { percent: ratios.mean, margin: (t * ratios.deviation) / Math.sqrt(b.length) };
}
