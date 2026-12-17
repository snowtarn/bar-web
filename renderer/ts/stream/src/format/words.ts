/** `bytes` copied as 32-bit words, aligned wherever `bytes` lies; a trailing partial word is dropped. */
export const wordsOf = (bytes: Uint8Array): Uint32Array =>
  new Uint32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + (bytes.length & ~3)));
