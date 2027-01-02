// Where a recording is written to, and what that place computes with: a folder under Node
// (folder-output.ts), or a page's memory (pages/contribute/encode-output.mjs). Both give the
// same bytes.

export interface Compressor {
  name: string;
  compress(bytes: Uint8Array): Promise<Uint8Array>;
}

export interface Output {
  write(file: string, bytes: Uint8Array): void; // `file`: its path in the recording's folder
  sha256(bytes: Uint8Array): Promise<string>; // lowercase hex
  compressorNamed(name: string): Compressor; // throws for an unknown name
}
