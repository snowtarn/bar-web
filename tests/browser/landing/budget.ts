// The first-picture budget: what a visit downloads, by kind, up to the
// watch page's first picture and up to its complete picture, from the server's
// log of every answer (the decoder's worker fetches too, which the page's own
// resource timing does not see).
import { SITE_PAGES } from "../../../pages/site/site-layout.ts";
import type { Served } from "../src/storage-like.ts";

// The pages' own addresses (site-layout.ts).
const PAGE_ADDRESSES = new Set(Object.values(SITE_PAGES).map((page) => page.address));

export const KINDS = ["page", "renderer", "recording", "side", "assets", "index", "other"] as const;
export type Kind = (typeof KINDS)[number];

export function kindOf(path: string): Kind {
  const p = path.split("?")[0] ?? path;
  if (p.startsWith("/renderer/")) return "renderer";
  if (p.startsWith("/recordings/"))
    return /\/(stats|cameras)\.json$/.test(p) ? "side" : "recording";
  if (p.startsWith("/content/")) return "assets";
  if (p.startsWith("/code/") || PAGE_ADDRESSES.has(p)) return "page";
  if (p.startsWith("/replays/maps/")) return "assets"; // a map's minimap (tools/replay/src/index)
  if (p.startsWith("/replays/")) return "index";
  return "other";
}

export interface Share {
  requests: number;
  bytes: number;
}

export type Tally = Record<Kind | "total", Share>;

const empty = (): Share => ({ requests: 0, bytes: 0 });

// Requests and bytes of the answers sent by `until` (ms since the epoch), by kind.
export function tally(log: readonly Served[], until = Number.POSITIVE_INFINITY): Tally {
  const out = Object.fromEntries([...KINDS, "total"].map((k) => [k, empty()])) as Tally;
  for (const s of log) {
    if (s.end > until) continue;
    for (const k of [kindOf(s.path), "total"] as const) {
      out[k].requests++;
      out[k].bytes += s.bytes;
    }
  }
  return out;
}

// The answers still under way at `at`: what competed with the first picture.
export function inFlight(log: readonly Served[], at: number): Served[] {
  return log.filter((s) => s.start <= at && s.end > at);
}

// One visit as the table shows it.
interface VisitRow {
  recording: string;
  speed: string;
  via: string;
  firstPictureMs: number;
  completeMs: number | null;
  toPicture: Tally;
}

const kb = (bytes: number) => (bytes / 1000).toFixed(0);
const share = (s: Share) => `${kb(s.bytes)} / ${s.requests}`;
const code = (t: Tally): Share => ({
  requests: t.page.requests + t.renderer.requests,
  bytes: t.page.bytes + t.renderer.bytes,
});

// A Markdown table: time to the first picture and to the complete one, and what
// was downloaded before the first picture (kB / requests), by kind.
export function budgetTable(rows: readonly VisitRow[]): string {
  const head = [
    "| Recording | Link | Via | First picture | Complete | Total kB / req. | Page and renderer | Recording | Assets | Index and side files |",
    "| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |",
  ];
  const lines = rows.map((r) => {
    const t = r.toPicture;
    const other = {
      requests: t.index.requests + t.side.requests + t.other.requests,
      bytes: t.index.bytes + t.side.bytes + t.other.bytes,
    };
    const link = r.speed === "fast" ? "unlimited" : `${r.speed} Mbit/s`;
    return `| ${r.recording} | ${link} | ${r.via} | ${r.firstPictureMs} ms | ${r.completeMs ?? "-"} ms | ${share(t.total)} | ${share(code(t))} | ${share(t.recording)} | ${share(t.assets)} | ${share(other)} |`;
  });
  return [...head, ...lines].join("\n");
}
