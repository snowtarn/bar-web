// Makes a report from a built site readable: every place in it that names a bundle
// ("https://host/pages/player/watch/watch-2-HASH.mjs:1:5187", as in a stack or a
// debug log line) gets the source file, line, column and name it came from, read from
// the source maps the build kept beside the site (build-site.ts --maps).
// Usage: node src/symbolicate.ts <maps dir> [report file]   (the report on stdin without one)
import { existsSync, readFileSync } from "node:fs";
import { SourceMap } from "node:module";
import { join } from "node:path";

// A bundle's place: its site path, line and column (1-based), with any origin before it.
const PLACE = /(?:https?:\/\/[^/\s"')]+)?\/((?:[\w.-]+\/)*[\w.-]+-[A-Z2-7]{8}\.m?js):(\d+):(\d+)/g;

export type MapOf = (path: string) => SourceMap | null;

// The source maps under `dir`, each read once.
function mapsIn(dir: string): MapOf {
  const read = new Map<string, SourceMap | null>();
  return (path) => {
    if (!read.has(path)) {
      const file = join(dir, `${path}.map`);
      read.set(
        path,
        existsSync(file) ? new SourceMap(JSON.parse(readFileSync(file, "utf8"))) : null,
      );
    }
    return read.get(path) ?? null;
  };
}

// Where a bundle's line and column came from, in words, or null.
export function origin(map: SourceMap, line: number, column: number): string | null {
  const found = map.findOrigin(line, column) as {
    fileName?: string;
    lineNumber?: number;
    columnNumber?: number;
    name?: string;
  };
  if (!found.fileName) return null;
  const where = `${found.fileName.replace(/^(\.\.\/)+/, "")}:${found.lineNumber}:${found.columnNumber}`;
  return found.name ? `${where} ${found.name}` : where;
}

// `text` with each bundle place followed by its source place in brackets.
export function symbolicate(text: string, mapOf: MapOf): string {
  return text.replace(PLACE, (place, path: string, line: string, column: string) => {
    const map = mapOf(path);
    const from = map ? origin(map, Number(line), Number(column)) : null;
    return from ? `${place} [${from}]` : place;
  });
}

if (import.meta.main) {
  const [maps, report] = process.argv.slice(2);
  if (!maps) throw new Error("usage: symbolicate.ts <maps dir> [report file]");
  const text = readFileSync(report ?? 0, "utf8");
  process.stdout.write(symbolicate(text, mapsIn(maps)));
}
