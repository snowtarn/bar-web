// Types of bundles.mjs, for TypeScript code that reuses it (the bucket's ops).
export const BUNDLE_FORMAT: string;
export const BUNDLE_GROUPS: string[];
export function bundleListPath(packageMd5: string): string;
export function bundlePath(sha256: string): string;
export function parseBundleList(text: string): {
  ahead: { sha256: string; size: number; members: [string, number, number][] }[];
  background: { sha256: string; size: number; members: [string, number, number][] }[];
} | null;
export interface GamePack {
  sha256: string;
  size: number;
  packed: number;
  members: [md5: string, offset: number, length: number][];
}
export type PackGroup = "code" | "models" | "legion" | "rest" | "others";
export interface SmallerFile {
  md5: string;
  crc32: number;
  size: number;
}
export type PackList = Record<PackGroup, GamePack[]> & { smaller: Record<string, SmallerFile> };
export const PACKS_FORMAT: string;
export const PACK_GROUPS: PackGroup[];
export function packListPath(packageMd5: string): string;
export function packPath(sha256: string): string;
export function parsePackList(text: string): PackList | null;
