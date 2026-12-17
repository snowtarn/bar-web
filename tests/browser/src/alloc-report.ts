// Turns what the allocation recorder kept (alloc-recorder.ts) and the page's
// own account of each phase (tests/browser/pages/watch/alloc.mjs) into rates: bytes and
// objects per second and per drawn frame, by owner and by call site.
import { readFileSync } from "node:fs";
import type { MemoryPoint, PhaseAlloc } from "./alloc-recorder.ts";
import { type Row, samplingTables, tallyTables } from "./sampling-tables.ts";

interface PhaseFacts {
  name: string;
  seconds: number;
  framesDrawn: number;
  simulationFrames: number;
  animationFrames: number;
}

const mb = (n: number) => (n / 1e6).toFixed(2);
const per = (n: number, d: number) => (d > 0 ? n / d : 0);

function rowLine(r: Row, f: PhaseFacts): string {
  const frames = f.framesDrawn || f.animationFrames;
  return `| ${r.key} | ${mb(per(r.bytes, f.seconds))} | ${per(r.objects, f.seconds).toFixed(0)} | ${per(r.objects, frames).toFixed(1)} | ${per(r.bytes, frames).toFixed(0)} |`;
}

const HEAD =
  "| | MB/s | objects/s | objects per frame | bytes per frame |\n| --- | ---: | ---: | ---: | ---: |";

export interface Held {
  phase: string;
  type: string; // page, worker or both
  min: number;
  max: number;
  mean: number;
  collections: number; // drops of more than DROP bytes between two readings
}

const DROP = 4e6;

// What the targets held in each phase (JavaScript heap plus ArrayBuffers' bytes), from the
// timeline: the page's and the worker's (the latest reading of each) and both together.
function heldByPhase(points: MemoryPoint[]): Held[] {
  const latest = new Map<string, number>();
  const series = new Map<string, number[]>(); // `${phase}|${type}`
  const push = (phase: string, type: string, v: number) => {
    const key = `${phase}|${type}`;
    series.set(key, [...(series.get(key) ?? []), v]);
  };
  for (const p of points) {
    const v = p.heapUsed + p.backingStores;
    latest.set(p.type, v);
    const phase = p.phase ?? "(before)";
    push(phase, p.type, v);
    push(
      phase,
      "both",
      [...latest.values()].reduce((a, b) => a + b, 0),
    );
  }
  return [...series].map(([key, values]) => {
    const [phase = "", type = ""] = key.split("|");
    const drops = values.filter((v, i) => i > 0 && (values[i - 1] as number) - v > DROP).length;
    return {
      phase,
      type,
      min: Math.min(...values),
      max: Math.max(...values),
      mean: values.reduce((a, b) => a + b, 0) / values.length,
      collections: drops,
    };
  });
}

function heldTable(points: MemoryPoint[]): string {
  const rows = heldByPhase(points).filter((h) => h.phase !== "gap");
  return [
    "| phase | target | min MB | mean MB | max MB | drops over 4 MB |",
    "| --- | --- | ---: | ---: | ---: | ---: |",
    ...rows.map(
      (h) =>
        `| ${h.phase} | ${h.type} | ${mb(h.min)} | ${mb(h.mean)} | ${mb(h.max)} | ${h.collections} |`,
    ),
  ].join("\n");
}

// A markdown report of every phase and target (the first `top` call sites of each).
export function report(
  alloc: PhaseAlloc[],
  facts: PhaseFacts[],
  top = 12,
  title = "",
  timeline: MemoryPoint[] = [],
): string {
  const out: string[] = title ? [`## ${title}`] : [];
  if (timeline.length > 0)
    out.push(`### memory held (heap + ArrayBuffers, as found)\n\n${heldTable(timeline)}\n`);
  for (const f of facts) {
    const phase = alloc.find((p) => p.phase === f.name);
    if (!phase) continue;
    const frames = f.framesDrawn || f.animationFrames;
    out.push(
      `### ${f.name}: ${f.seconds.toFixed(1)} s, ${f.framesDrawn} drawn, ${f.animationFrames} animation, ${f.simulationFrames} simulation frames`,
    );
    for (const t of phase.targets) {
      const tables = t.profile ? samplingTables(t.profile) : tallyTables(t.tally ?? []);
      out.push(
        `\n**${t.type}** ${t.url.split("/").pop()}: ${mb(per(tables.totalBytes, f.seconds))} MB/s, ${per(tables.totalObjects, f.seconds).toFixed(0)} objects/s, ${per(tables.totalObjects, frames).toFixed(1)} objects per frame\n`,
      );
      out.push(HEAD.replace("| |", "| owner |"));
      for (const r of tables.owners.slice(0, top)) out.push(rowLine(r, f));
      out.push(`\n${HEAD.replace("| |", "| call site |")}`);
      for (const r of tables.sites.slice(0, top)) out.push(rowLine(r, f));
    }
    out.push("");
  }
  return out.join("\n");
}

// The runner's JSON report: its alloc phases and the page's result.
function reportFile(path: string, top?: number): string {
  const json = JSON.parse(readFileSync(path, "utf8"));
  const facts = (json.result?.phases ?? []) as PhaseFacts[];
  return report(
    json.alloc ?? [],
    facts,
    top,
    `${json.result?.draw ? "full page" : "player alone"}: ${path.split("/").slice(-3, -2)[0] ?? path}`,
    json.timeline ?? [],
  );
}

if (import.meta.main) {
  const [path, top] = process.argv.slice(2);
  if (!path) throw new Error("usage: alloc-report.ts REPORT.json [TOP]");
  console.log(reportFile(path, top ? Number(top) : undefined));
}
