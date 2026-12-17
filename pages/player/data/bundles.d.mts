// Types of bundles.mjs, for TypeScript code that reuses it (the bucket's ops).
export const BUNDLE_FORMAT: string;
export const BUNDLE_GROUPS: string[];
export function bundleListPath(packageMd5: string): string;
export function bundlePath(sha256: string): string;
export function parseBundleList(text: string): {
  ahead: { sha256: string; size: number; members: [string, number, number][] }[];
  background: { sha256: string; size: number; members: [string, number, number][] }[];
} | null;
