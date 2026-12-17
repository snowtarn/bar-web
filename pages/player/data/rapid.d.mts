// Types of rapid.mjs, for TypeScript code that reuses it (tools/replay/src/encode).
export const VERSIONS_PATH: string;
export function packageOf(versionsText: string, name: string): string;
export function packagePath(md5: string): string;
export function poolPath(md5: string): string;
export function parseSdp(
  bytes: Uint8Array,
): { name: string; md5: string; crc32: number; size: number }[];
export function poolFiles(sdpFiles: { name: string; md5: string }[]): unknown;
