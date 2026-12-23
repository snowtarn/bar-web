// A recording on a web server, read through the playback buffer: the
// decoder asks for a file as from any source (source.ts), and gets it once the buffer
// holds it (fetched to its end, at the buffer's choice of time and priority): the
// buffer's bytes, or when they were handed over or let go already, the inner
// source's read of the browser's HTTP cache. The buffer comes with the manifest (it needs the chunks' sizes).
import type { Manifest } from "../format/manifest.ts";
import { collect, piecesOf } from "./body.ts";
import type { Clock, Network } from "./network.ts";
import { type Kept, unpack } from "./packed.ts";
import { type BufferOptions, PlaybackBuffer } from "./playback-buffer.ts";
import type { FetchReport, Source } from "./source.ts";

// The inner source: a FetchSource (or a test's), which knows each file's URL.
export interface UrlSource extends Source {
  url(name: string): URL;
  report(): FetchReport;
}

export class BufferedSource implements Source {
  private readonly inner: UrlSource;
  private readonly network: Network;
  private readonly clock: Clock;
  private readonly options: Partial<BufferOptions>;
  private bufferValue: PlaybackBuffer | null = null;

  constructor(
    inner: UrlSource,
    network: Network,
    clock: Clock,
    options: Partial<BufferOptions> = {},
  ) {
    this.inner = inner;
    this.network = network;
    this.clock = clock;
    this.options = options;
  }

  // The buffer, once the manifest is read.
  get buffer(): PlaybackBuffer | null {
    return this.bufferValue;
  }

  async manifest(): Promise<Manifest> {
    const m = await this.inner.manifest();
    this.bufferValue?.close();
    this.bufferValue = new PlaybackBuffer(
      m,
      this.network,
      this.clock,
      (name) => this.inner.url(name).href,
      this.options,
    );
    return m;
  }

  async file(name: string): Promise<Uint8Array> {
    const kept = await this.required().take(name);
    return kept ? bytesOf(kept) : this.inner.file(name);
  }

  stream(name: string): AsyncIterator<Uint8Array> {
    let body: AsyncIterator<Uint8Array> | null = null;
    return {
      next: async () => {
        if (!body) {
          const kept = await this.required().take(name);
          body = kept ? piecesIn(kept) : this.inner.stream(name);
        }
        return body.next();
      },
      return: async () => {
        await body?.return?.();
        return { done: true, value: undefined };
      },
    };
  }

  report(): FetchReport {
    return this.inner.report();
  }

  private required(): PlaybackBuffer {
    if (!this.bufferValue) throw new Error("the manifest is read first");
    return this.bufferValue;
  }
}

const bytesOf = async (kept: Kept) => (kept.packed ? collect(unpack(kept.bytes)) : kept.bytes);

// A packed file is unpacked piece by piece as it is read, so it is never in memory whole.
function piecesIn({ bytes, packed }: Kept): AsyncIterator<Uint8Array> {
  const read = packed ? piecesOf(unpack(bytes)) : once(bytes);
  return {
    next: async () => {
      const value = await read();
      return value ? { done: false, value } : { done: true, value: undefined };
    },
  };
}

function once(bytes: Uint8Array): () => Promise<Uint8Array | null> {
  let left: Uint8Array | null = bytes;
  return async () => {
    const value = left;
    left = null;
    return value;
  };
}
