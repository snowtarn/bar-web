// The decoder's worker: new Worker(new URL("./player-worker.js", import.meta.url), {type: "module"}).
// Recordings are fetched from the URL the page opens (FetchSource), when the
// playback buffer decides (buffered-source.ts).
import { BufferedSource } from "../fetch/buffered-source.ts";
import { FetchSource } from "../fetch/fetch-source.ts";
import { FetchNetwork, systemClock } from "../fetch/network.ts";
import type { BufferOptions } from "../fetch/playback-buffer.ts";
import { portFetch } from "../fetch/port-fetch.ts";
import { DecoderHost } from "./decoder-host.ts";
import type { FromDecoder, OpenOptions, Port, ToDecoder } from "./protocol.ts";
import { type LogScope, reportWorkerLogs } from "./worker-log.ts";

const scope = globalThis as unknown as {
  postMessage(message: unknown, transfer?: Transferable[]): void;
  onmessage: ((event: MessageEvent) => void) | null;
};

const port: Port<ToDecoder, FromDecoder> = {
  post: (message, transfer = []) => scope.postMessage(message, transfer),
  onmessage: null,
  close: () => {},
};
scope.onmessage = (event) => port.onmessage?.(event.data as ToDecoder);
// Of the buffer's own defaults, those that the page says otherwise.
function bufferOptions({ budgetBytes, firstByteTimeoutMs }: OpenOptions): Partial<BufferOptions> {
  return {
    ...(budgetBytes === undefined ? {} : { budgetBytes }),
    ...(firstByteTimeoutMs === undefined ? {} : { firstByteTimeoutMs }),
  };
}
const sourceOf = (recording: string, options: OpenOptions) => {
  const fetchFn = options.files ? portFetch(options.files) : undefined;
  return new BufferedSource(
    new FetchSource(recording, fetchFn),
    new FetchNetwork(fetchFn),
    systemClock,
    bufferOptions(options),
  );
};
new DecoderHost(port, sourceOf, { heartbeat: true });
reportWorkerLogs(globalThis as unknown as LogScope, (log) => port.post({ type: "log", ...log }));
