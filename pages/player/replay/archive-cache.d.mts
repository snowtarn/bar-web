// Types of archive-cache.mjs, for TypeScript code that reuses it (tools/replay/src/packs).
export const CACHE_PATH: string;
export const ARCHIVE_MTIME: number;
export const STAND_IN_CHECKSUM: string;
export function packageCache(game: { sdpName: string; modinfo: string }): string;
