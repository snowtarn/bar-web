// A run's per-frame checksums ("<frame> <hex>" lines, plain or gzipped: the recorder's
// checksum file or the logger widget's) against those the replay's original players
// reported, with the replay page's own rules (pages/player/replay/sync-check.mjs).
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { type ExpectedRun, expectedFromDemo } from "../../../../pages/player/data/demo.mjs";
import {
  compareWithDemo,
  type DemoComparison,
  firstDifference,
  parseChecksums,
} from "../../../../pages/player/replay/sync-check.mjs";

export function readChecksums(path: string): Map<number, number> {
  const bytes = readFileSync(path);
  return parseChecksums((path.endsWith(".gz") ? gunzipSync(bytes) : bytes).toString("utf8"));
}

/** The replay file's own checksums and end, unpacked. */
export function expectedOf(replay: string, name = ""): ExpectedRun {
  return expectedFromDemo(gunzipSync(readFileSync(replay)), name);
}

export interface Verdict {
  ok: boolean;
  lines: string[];
}

/** Every checksum the replay carries must be matched by the run's for the same frame. */
export function againstDemo(ours: Map<number, number>, expected: ExpectedRun): Verdict {
  const c: DemoComparison = compareWithDemo(ours, expected.demo);
  const lines = [
    `demo checksums: ${c.total}, matched: ${c.matched}, missing: ${c.missing.length}, mismatched: ${c.mismatched.length}`,
  ];
  if (c.mismatched.length > 0) lines.push(`first mismatch at frame ${Math.min(...c.mismatched)}`);
  return { ok: c.total > 0 && c.matched === c.total, lines };
}

/** The run's checksums must equal a reference run's on every frame up to `until`. */
export function againstReference(
  ours: Map<number, number>,
  reference: Map<number, number>,
  until: number,
): Verdict {
  const frame = firstDifference(ours, reference, until);
  if (frame === null) return { ok: true, lines: [`IDENTICAL up to frame ${until}`] };
  return {
    ok: false,
    lines: [`DIFFER at frame ${frame}: ${ours.get(frame)} against ${reference.get(frame)}`],
  };
}
