// Types of prefetch.mjs, for TypeScript code that reuses it (the bucket's ops).
type PackageFile = { name: string; md5: string; size: number };
export const MODINFO: string;
export function kindOf(name: string): string;
export function isFetched(name: string): boolean;
export function isTexture(name: string): boolean;
export function fetchPlan<T extends PackageFile>(sdpFiles: T[]): { ahead: T[]; background: T[] };
