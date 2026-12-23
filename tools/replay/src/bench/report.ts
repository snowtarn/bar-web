// The benchmark's figures as text: a line per run, a line per engine with the spread, and with
// two engines the difference and whether it is more than the noise.
import { difference, type Figures, type Spread, spread } from "./figures.ts";
import type { Played } from "./play.ts";

const n = (value: number, digits = 1): string => value.toFixed(digits);

export const figuresLine = (f: Figures): string =>
  `${n(f.framesPerSecond)} frames/s, ` +
  `${n(f.meanMs, 2)} ms a frame (median ${n(f.medianMs, 2)}, 95 % under ${n(f.p95Ms, 2)}), ` +
  `up to ${f.units} units`;

export const runLine = ({ engine, figures: f, load }: Played): string =>
  `engine ${engine + 1}: ${figuresLine(f)}, load ${n(load)}`;

const spreadText = (s: Spread, digits: number): string =>
  `${n(s.mean, digits)} ± ${n(s.deviation, digits)} (${n(s.min, digits)} to ${n(s.max, digits)})`;

const valuesOf = (played: Played[], engine: number, value: (f: Figures) => number): number[] =>
  played.filter((p) => p.engine === engine).map((p) => value(p.figures));

function engineLine(played: Played[], engine: number): string {
  const fps = spread(valuesOf(played, engine, (f) => f.framesPerSecond));
  const ms = spread(valuesOf(played, engine, (f) => f.meanMs));
  return `engine ${engine + 1}: ${spreadText(fps, 1)} frames/s, ${spreadText(ms, 2)} ms a frame`;
}

function differenceLine(played: Played[], engine: number): string {
  const ms = (e: number) => valuesOf(played, e, (f) => f.meanMs);
  const { percent, margin } = difference(ms(0), ms(engine));
  const verdict = Math.abs(percent) > margin ? "" : ", within the noise";
  const sign = percent < 0 ? "" : "+";
  return `engine ${engine + 1} against 1: ${sign}${n(percent)} ± ${n(margin)} % time a frame${verdict}`;
}

/** The summary's lines: mean ± standard deviation (lowest to highest), and each engine's time per
 * frame against the first's with a 95 % interval, where there are pairs of runs to tell. */
export function summary(played: Played[]): string[] {
  const engines = [...new Set(played.map((p) => p.engine))];
  const lines = engines.map((e) => engineLine(played, e));
  if (played.length < 2 * engines.length) return lines;
  return [...lines, ...engines.slice(1).map((e) => differenceLine(played, e))];
}
