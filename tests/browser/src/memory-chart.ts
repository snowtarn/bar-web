// A small SVG line chart of a memory run's series over time (memory-run.ts): one panel, a line
// per series, the time in seconds across, the values up, each line labelled at its end.

export interface Series {
  name: string;
  points: [number, number][]; // [seconds, value]
}

const WIDTH = 760;
const HEIGHT = 320;
const PAD = { left: 56, right: 120, top: 24, bottom: 36 };
const COLOURS = ["#2a6fdb", "#d9480f", "#2b8a3e", "#ae3ec9", "#e67700", "#1098ad", "#5c5f66"];

const extent = (values: number[]) => [Math.min(0, ...values), Math.max(1, ...values)];

// A "nice" round step for about `ticks` ticks over `span`.
export function niceStep(span: number, ticks = 5): number {
  const raw = span / ticks;
  const power = 10 ** Math.floor(Math.log10(raw));
  return [1, 2, 5, 10].map((m) => m * power).find((s) => s >= raw) ?? raw;
}

const escapeXml = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

// The SVG document of `series` titled `title`, its values in `unit`.
export function chartSvg(title: string, unit: string, series: Series[]): string {
  const drawn = series.filter((s) => s.points.length > 0);
  const all = drawn.flatMap((s) => s.points);
  const [x0, x1] = extent(all.map(([t]) => t));
  const [y0, y1] = extent(all.map(([, v]) => v));
  const plotW = WIDTH - PAD.left - PAD.right;
  const plotH = HEIGHT - PAD.top - PAD.bottom;
  const x = (t: number) => PAD.left + ((t - x0) / (x1 - x0)) * plotW;
  const y = (v: number) => PAD.top + plotH - ((v - y0) / (y1 - y0)) * plotH;
  const parts = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}" font-family="system-ui, sans-serif" font-size="11">`,
    `<text x="${PAD.left}" y="14" font-size="13">${escapeXml(title)}</text>`,
    ...gridLines(y0, y1, y, plotW, unit),
    ...timeTicks(x0, x1, x, PAD.top + plotH),
  ];
  drawn.forEach((s, i) => {
    const colour = COLOURS[i % COLOURS.length];
    const path = s.points.map(([t, v]) => `${x(t).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
    const [lt, lv] = s.points[s.points.length - 1];
    parts.push(
      `<polyline fill="none" stroke="${colour}" stroke-width="2" points="${path}"/>`,
      `<text x="${(x(lt) + 6).toFixed(1)}" y="${(y(lv) + 4).toFixed(1)}" fill="${colour}">${escapeXml(s.name)} ${Math.round(lv)}</text>`,
    );
  });
  parts.push("</svg>");
  return parts.join("\n");
}

function gridLines(y0: number, y1: number, y: (v: number) => number, plotW: number, unit: string) {
  const step = niceStep(y1 - y0);
  const lines = [];
  for (let v = Math.ceil(y0 / step) * step; v <= y1; v += step) {
    lines.push(
      `<line x1="${PAD.left}" x2="${PAD.left + plotW}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}" stroke="#8884"/>`,
      `<text x="${PAD.left - 6}" y="${(y(v) + 4).toFixed(1)}" text-anchor="end">${v} ${escapeXml(unit)}</text>`,
    );
  }
  return lines;
}

function timeTicks(x0: number, x1: number, x: (t: number) => number, bottom: number) {
  const step = niceStep(x1 - x0);
  const ticks = [];
  for (let t = Math.ceil(x0 / step) * step; t <= x1; t += step)
    ticks.push(
      `<text x="${x(t).toFixed(1)}" y="${bottom + 16}" text-anchor="middle">${t} s</text>`,
    );
  return ticks;
}
