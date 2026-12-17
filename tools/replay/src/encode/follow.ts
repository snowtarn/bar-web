// A file read while another process is still writing it (the encoder
// and the asset list read the raw recording as the engine records it). The
// writer says it is finished by creating <file>.complete, or that it failed
// by creating <file>.failed; until one exists, the reader waits for more bytes
// at the end of the file. A reader that stops early aborts its signal, which
// ends the waiting and closes the file.
import { existsSync } from "node:fs";
import { open } from "node:fs/promises";
import { setTimeout as sleep } from "node:timers/promises";

const READ_BYTES = 1 << 22;

export interface Markers {
  complete: string;
  failed: string;
}

export const markersOf = (path: string): Markers => ({
  complete: `${path}.complete`,
  failed: `${path}.failed`,
});

function checkNotFailed(path: string, markers: Markers): void {
  if (existsSync(markers.failed)) throw new Error(`the writer of ${path} failed`);
}

async function appeared(
  path: string,
  markers: Markers,
  pollMs: number,
  signal?: AbortSignal,
): Promise<void> {
  while (!existsSync(path)) {
    checkNotFailed(path, markers);
    await sleep(pollMs, undefined, { signal });
  }
}

/** The file's bytes as they are written, to its end once the writer has finished. */
export async function* followFile(
  path: string,
  markers: Markers = markersOf(path),
  pollMs = 200,
  signal?: AbortSignal,
): AsyncGenerator<Uint8Array> {
  await appeared(path, markers, pollMs, signal);
  const handle = await open(path, "r");
  try {
    let position = 0;
    for (;;) {
      // seen before the read: a read that then finds nothing has seen every byte
      const complete = existsSync(markers.complete);
      const buffer = Buffer.allocUnsafe(READ_BYTES);
      const { bytesRead } = await handle.read(buffer, 0, READ_BYTES, position);
      if (bytesRead > 0) {
        position += bytesRead;
        yield buffer.subarray(0, bytesRead);
      } else if (complete) {
        return;
      } else {
        checkNotFailed(path, markers);
        await sleep(pollMs, undefined, { signal });
      }
    }
  } finally {
    await handle.close();
  }
}
