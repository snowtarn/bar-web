// Shared helpers for the unit tests.
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { PassThrough } from "./pass-through.ts";
import { type ServeOptions, startServer } from "./static-server.ts";

export function tempDir(files: Record<string, string> = {}): string {
  const dir = mkdtempSync(join(tmpdir(), "browser-test-"));
  for (const [name, content] of Object.entries(files)) writeFileSync(join(dir, name), content);
  return dir;
}

// A temporary directory with files at nested paths ("a/b/c.mjs").
export function tempTree(files: Record<string, string>): string {
  const dir = mkdtempSync(join(tmpdir(), "browser-test-"));
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), content);
  }
  return dir;
}

// Serves a folder, or files in a new one, while fn runs with the server's address.
export async function withServer(
  files: Record<string, string> | string,
  fn: (base: string) => Promise<void>,
  options: ServeOptions = {},
  passThrough?: PassThrough,
): Promise<void> {
  const root = typeof files === "string" ? files : tempDir(files);
  const server = await startServer(root, 0, passThrough, options);
  try {
    await fn(`http://127.0.0.1:${server.port}`);
  } finally {
    await server.close();
  }
}

// A port that nothing listens on (bound once, then released).
export function closedPort(): Promise<number> {
  return new Promise((resolve) => {
    const server = createServer().listen(0, "127.0.0.1", () => {
      const { port } = server.address() as { port: number };
      server.close(() => resolve(port));
    });
  });
}
