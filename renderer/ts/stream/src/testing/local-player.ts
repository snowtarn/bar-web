// A player whose decoder runs on this thread, over two ports joined in-process.
import type { Source } from "../fetch/source.ts";
import { StreamPlayer } from "../player/stream-player.ts";
import { DecoderHost } from "../worker/decoder-host.ts";
import type { FromDecoder, OpenOptions, Port, ToDecoder } from "../worker/protocol.ts";

// Two ports joined in-process, each message delivered on a later task.
export function portPair<A, B>(): [Port<A, B>, Port<B, A>] {
  const a: Port<A, B> = {
    post: (m) => setTimeout(() => b.onmessage?.(m), 0),
    onmessage: null,
    close: () => {},
  };
  const b: Port<B, A> = {
    post: (m) => setTimeout(() => a.onmessage?.(m), 0),
    onmessage: null,
    close: () => {},
  };
  return [a, b];
}

// A player whose decoder runs on this thread, reading `source`.
export function openLocal(source: Source, options: OpenOptions = {}): Promise<StreamPlayer> {
  const [page, decoder] = portPair<FromDecoder, ToDecoder>();
  new DecoderHost(decoder, () => source);
  return StreamPlayer.open(page, "local", options);
}
