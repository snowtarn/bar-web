// The asset channel through the interface: the bytes of a file in the engine's
// archives, asked for and answered one request at a time.
import type { AssetAnswer, InterfaceReader } from "./interface-reader.ts";
import { AssetStatus } from "./layout.ts";

// Fails when the engine side has not answered within this time: counted in time, not animation
// frames, which a loaded machine draws slowly and a hidden tab not at all (an engine that has
// ended never answers). The answer is looked for every POLL_MS.
export const ASSET_TIMEOUT_MS = 30_000;
const POLL_MS = 16;

/** The time and the wait between looks (tests give their own). */
export interface PollClock {
  now(): number;
  wait(ms: number): Promise<void>;
}

const realClock: PollClock = {
  now: () => performance.now(),
  wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
};

type AssetReader = Pick<InterfaceReader, "requestAsset" | "readAssetAnswer" | "assetBytes">;

export class AssetChannel {
  private readonly reader: AssetReader;
  private readonly clock: PollClock;
  private chain: Promise<unknown> = Promise.resolve();

  constructor(reader: AssetReader, clock: PollClock = realClock) {
    this.reader = reader;
    this.clock = clock;
  }

  // The bytes of a file in the engine's archives.
  async fetch(path: string): Promise<Uint8Array> {
    const bytes = await this.find(path);
    if (!bytes) throw new Error(`asset ${path}: not found by the engine side`);
    return bytes;
  }

  // The bytes of a file in the engine's archives, or null if there is none.
  // Requests are queued: the channel carries one at a time.
  find(path: string): Promise<Uint8Array | null> {
    const answer = this.chain.then(() => this.ask(path));
    this.chain = answer.catch(() => undefined);
    return answer;
  }

  private async ask(path: string): Promise<Uint8Array | null> {
    const sequence = this.reader.requestAsset(path);
    const deadline = this.clock.now() + ASSET_TIMEOUT_MS;
    for (;;) {
      const answer = this.reader.readAssetAnswer();
      if (answer && answer.requestSequence === sequence) return this.bytesOf(path, answer);
      if (this.clock.now() >= deadline)
        throw new Error(`no answer for asset ${path} within ${ASSET_TIMEOUT_MS / 1000} s`);
      await this.clock.wait(POLL_MS);
    }
  }

  private bytesOf(path: string, answer: AssetAnswer): Uint8Array | null {
    if (answer.status === AssetStatus.NotFound) return null;
    if (answer.status !== AssetStatus.Ok)
      throw new Error(`asset ${path}: status ${answer.status} from the engine side`);
    return this.reader.assetBytes(answer);
  }
}
