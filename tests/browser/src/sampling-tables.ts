// What a sampling heap profile (V8's, over the DevTools protocol or Node's
// inspector) and a buffer tally (buffer-tally.ts) say, as rates by owner and by
// call site. No browser here: the recorder, the report and the Node probe use it.
import type { TallyRow } from "./buffer-tally.ts";

export interface SamplingNode {
  callFrame: { functionName: string; url: string; lineNumber: number; columnNumber: number };
  selfSize: number;
  id: number;
  children: SamplingNode[];
}

export interface SamplingProfile {
  head: SamplingNode;
  samples: { size: number; nodeId: number; ordinal: number }[];
}

export const SAMPLING_INTERVAL_BYTES = 4096;

export interface Row {
  key: string;
  bytes: number;
  objects: number;
}

const OURS =
  /(?:^|[/(])(renderer\/ts\/[a-z0-9]+\/(?:dist|src)(?:\/[a-z0-9-]+)*|(?:tests\/browser\/)?pages(?:\/[a-z]+)+)\/[A-Za-z0-9_.-]+/;

// Which part of the system a source file belongs to.
export function ownerOf(url: string): string {
  const m = OURS.exec(url);
  if (!m) return "(browser)";
  const path = m[0].replace(/^[/(]/, "");
  const file =
    path
      .split("/")
      .pop()
      ?.replace(/\.(m?js|ts)$/, "") ?? path;
  if (path.startsWith("renderer/ts/stream/")) return `player: ${file}`;
  if (path.startsWith("renderer/ts/scene/")) return `renderer: ${file}`;
  if (path.startsWith("renderer/ts/webgpu/")) return `renderer: ${file}`;
  if (path.startsWith("renderer/ts/webgl2/")) return `renderer (webgl2): ${file}`;
  if (path.startsWith("renderer/ts/assets/")) return `assets: ${file}`;
  if (path.includes("/watch/")) return `page: ${file}`;
  return `page (viewer): ${file}`;
}

// V8 samples an allocation of `size` bytes with probability 1 - exp(-size / interval):
// each sample stands for 1 / that many allocations.
export function scale(size: number, interval = SAMPLING_INTERVAL_BYTES): number {
  return 1 / (1 - Math.exp(-size / interval));
}

function site(n: SamplingNode): string {
  const f = n.callFrame;
  const where = f.url
    ? `${f.url.replace(/^.*?\/(renderer|tests|pages)\//, "$1/")}:${f.lineNumber + 1}`
    : "";
  return `${f.functionName || "(anonymous)"} ${where}`.trim();
}

// The owner of a node: the deepest of our files on its stack.
function ownerAlong(stack: SamplingNode[]): string {
  for (let i = stack.length - 1; i >= 0; i--) {
    const owner = ownerOf((stack[i] as SamplingNode).callFrame.url);
    if (owner !== "(browser)") return owner;
  }
  return "(browser)";
}

export interface Tables {
  owners: Row[];
  sites: Row[];
  totalBytes: number;
  totalObjects: number;
}

const byBytes = (a: Row, b: Row) => b.bytes - a.bytes;

function add(rows: Map<string, Row>, key: string, bytes: number, objects: number): void {
  const row = rows.get(key) ?? { key, bytes: 0, objects: 0 };
  row.bytes += bytes;
  row.objects += objects;
  rows.set(key, row);
}

// A sampling profile by owner and by the call site that allocated.
export function samplingTables(
  profile: SamplingProfile,
  interval = SAMPLING_INTERVAL_BYTES,
): Tables {
  const objectsOf = new Map<number, number>();
  for (const s of profile.samples)
    objectsOf.set(s.nodeId, (objectsOf.get(s.nodeId) ?? 0) + scale(s.size, interval));
  const owners = new Map<string, Row>();
  const sites = new Map<string, Row>();
  let totalBytes = 0;
  let totalObjects = 0;
  const visit = (n: SamplingNode, stack: SamplingNode[]) => {
    stack.push(n);
    const objects = objectsOf.get(n.id) ?? 0;
    if (n.selfSize > 0 || objects > 0) {
      const owner = ownerAlong(stack);
      add(owners, owner, n.selfSize, objects);
      add(sites, `${owner} / ${site(n)}`, n.selfSize, objects);
      totalBytes += n.selfSize;
      totalObjects += objects;
    }
    for (const c of n.children) visit(c, stack);
    stack.pop();
  };
  visit(profile.head, []);
  return {
    owners: [...owners.values()].sort(byBytes),
    sites: [...sites.values()].sort(byBytes),
    totalBytes,
    totalObjects,
  };
}

// The buffers tally by call site (the innermost frame that is ours names the owner).
export function tallyTables(rows: TallyRow[]): Tables {
  const owners = new Map<string, Row>();
  const sites = new Map<string, Row>();
  let totalBytes = 0;
  let totalObjects = 0;
  for (const r of rows) {
    const owner = ownerOf(r.site.split(" < ").find((f) => OURS.test(f)) ?? "");
    add(owners, owner, r.bytes, r.objects);
    add(sites, `${r.kind} ${r.site.split(" < ").slice(0, 2).join(" < ")}`, r.bytes, r.objects);
    totalBytes += r.bytes;
    totalObjects += r.objects;
  }
  return {
    owners: [...owners.values()].sort(byBytes),
    sites: [...sites.values()].sort(byBytes),
    totalBytes,
    totalObjects,
  };
}
