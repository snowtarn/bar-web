// Starting the page's player, with its decoder in a worker.

import { StreamPlayer } from "../player/stream-player.ts";
import type { FromDecoder, OpenOptions, Port, ToDecoder } from "./protocol.ts";

// The page's player: the decoder runs in player-worker.js beside this module.
export function openInWorker(
  recording: string | URL,
  options: OpenOptions = {},
): Promise<StreamPlayer> {
  const worker = new Worker(new URL("./player-worker.js", import.meta.url), {
    type: "module",
    name: "stream-decoder",
  });
  const port: Port<FromDecoder, ToDecoder> = {
    post: (message, transfer = []) => worker.postMessage(message, transfer),
    onmessage: null,
    close: () => worker.terminate(),
  };
  worker.onmessage = (event) => port.onmessage?.(event.data as FromDecoder);
  worker.onerror = (event) =>
    port.onmessage?.({ type: "error", message: `decoder worker: ${event.message}` });
  return StreamPlayer.open(port, new URL(recording, globalThis.location?.href).href, options);
}
