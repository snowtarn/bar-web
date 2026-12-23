// What the usage events' stand-in (src/events-stand-in.ts) wrote to its file, for the tests.
import { existsSync, readFileSync } from "node:fs";
import type { Batch } from "../src/events-stand-in.ts";

export function batchesIn(file: string): Batch[] {
  if (!existsSync(file)) return [];
  const lines = readFileSync(file, "utf8").split("\n").filter(Boolean);
  return lines.map((line) => JSON.parse(line));
}

export const namesOf = (batches: Batch[]) => batches.flatMap((b) => b.events.map((e) => e.name));

export async function waitFor(done: () => boolean, ms = 8000): Promise<void> {
  for (const start = Date.now(); !done() && Date.now() - start < ms; )
    await new Promise((resolve) => setTimeout(resolve, 100));
}
