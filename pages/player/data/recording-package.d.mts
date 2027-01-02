export const MAGIC: string;
export const CHECKSUMS: string;
export const MAX_HEAD_BYTES: number;
export interface PackagedFile {
  path: string;
  at: number; // where its bytes begin in the package
  size: number;
}
export function packageParts<T extends Uint8Array | Blob>(
  files: Iterable<[string, T]>,
): (Uint8Array<ArrayBuffer> | T)[];
export function readHead(bytes: Uint8Array): PackagedFile[];
export function checksumsUpTo(text: string, lastFrame: number): string;
