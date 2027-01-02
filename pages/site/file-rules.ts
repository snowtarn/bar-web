// What the host does with each kind of file: content type, compression and cache class.
// build-site.ts refuses a site with a file that breaks its rule. The hosted checks compare the
// host's answers with this table (tests/browser/src/site-references.ts).

import { basename, extname } from "node:path/posix";
import { isHashed } from "./site-hash.ts";
import { EMBED_MODULE } from "./site-layout.ts";

export type CacheClass = "hashed" | "revalidated";

export interface FileRule {
  type: string;
  compressible: boolean;
  cache: CacheClass;
}

const script = { type: "text/javascript; charset=utf-8", compressible: true } as const;

export const FILE_RULES: Record<string, FileRule> = {
  ".html": { type: "text/html; charset=utf-8", compressible: true, cache: "revalidated" },
  ".mjs": { ...script, cache: "hashed" },
  ".js": { ...script, cache: "hashed" }, // the engine's script and esbuild's chunks
  ".css": { type: "text/css; charset=utf-8", compressible: true, cache: "hashed" },
  ".svg": { type: "image/svg+xml", compressible: true, cache: "hashed" },
  ".jpg": { type: "image/jpeg", compressible: false, cache: "hashed" }, // the link preview's card
  ".wasm": { type: "application/wasm", compressible: true, cache: "hashed" }, // the brotli encoder
  // the UI bridge's files: as text/x-lua the host would leave them uncompressed
  ".lua": { type: "text/plain; charset=utf-8", compressible: true, cache: "hashed" },
  // the engine's small files end to end: plain text too, only so that the host compresses them
  ".pack": { type: "text/plain", compressible: true, cache: "hashed" },
  ".json": { type: "application/json", compressible: true, cache: "revalidated" },
  ".webmanifest": { type: "application/manifest+json", compressible: true, cache: "revalidated" },
  ".txt": { type: "text/plain; charset=utf-8", compressible: true, cache: "revalidated" },
  ".xml": { type: "application/xml", compressible: true, cache: "revalidated" },
};

// Files the host reads and never serves.
const HOST_FILES = new Set(["_headers", "_redirects"]);

// Cloudflare's "Content compression" list: a compressible rule must name one of these.
const HOST_COMPRESSED_TYPES = new Set([
  "text/html",
  "text/plain",
  "text/css",
  "text/javascript",
  "application/javascript",
  "application/json",
  "application/manifest+json",
  "application/xml",
  "text/xml",
  "image/svg+xml",
  "application/wasm",
]);

export const mediaType = (type: string) => type.split(";")[0]?.trim().toLowerCase() ?? "";

export function ruleOf(path: string): FileRule | undefined {
  if (path === EMBED_MODULE.file) return { ...script, cache: "revalidated" };
  return FILE_RULES[extname(path).toLowerCase()];
}

export function tableProblems(rules: Record<string, FileRule> = FILE_RULES): string[] {
  return Object.entries(rules)
    .filter(([, rule]) => rule.compressible && !HOST_COMPRESSED_TYPES.has(mediaType(rule.type)))
    .map(([ext, rule]) => `${ext}: the host does not compress ${rule.type}`);
}

export function fileProblem(path: string): string | null {
  if (HOST_FILES.has(path)) return null;
  const rule = ruleOf(path);
  if (!rule)
    return `no rule for ${extname(basename(path)) || "a file without extension"}: /${path}`;
  if (rule.cache === "hashed" && !isHashed(path))
    return `kept for good by its rule, but its name has no hash: /${path}`;
  if (rule.cache === "revalidated" && isHashed(path))
    return `asked again by its rule, but its name has a hash: /${path}`;
  return null;
}

export function siteFileProblems(paths: Iterable<string>): string[] {
  const problems = [...paths].map(fileProblem).filter((p): p is string => p !== null);
  return [...tableProblems(), ...problems];
}
