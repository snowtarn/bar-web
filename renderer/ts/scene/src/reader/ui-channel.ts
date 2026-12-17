// The UI channel: what BAR's admitted 2D panels in LuaUI draw (the grid build menu), as the UI
// bridge records it, live play only. It lies beside the block (the locator's `uiAddress`,
// interface-reader.ts `locate`) and belongs to the live version, never to recordings. On each
// draw tick the engine side writes the bridge's statistics and counts under a sequence lock,
// and the draw list when it changed; it also gives the command the engine's GUI has chosen for
// the next click. The page's input for the panels goes the other way through the command ring
// (`uiInput`).
import { UiChannel as Layout } from "./render-interface.generated.ts";

export interface UiStatus {
  /** Draw lists the bridge has published. */
  published: number;
  /** Draw lists too long for the channel. */
  truncated: number;
  /** Draw ticks the bridge has recorded, and its time in LuaUI for all of them (ms). */
  drawn: number;
  luaMsTotal: number;
  /** UI input lines the bridge has taken. */
  inputTaken: number;
  /** The command the GUI has chosen for the next click (a build: −its unit definition), 0: none. */
  activeCommand: number;
}

/** One consistent read: the counts, the last draw tick's statistics, and the list if it is new. */
export interface UiRead {
  status: UiStatus;
  /** The bridge's statistics text (docs/snapshot.md, "UI channel"). */
  stats: string;
  /** The draw list (a copy) when one was published since the last read, else null. */
  list: Uint8Array | null;
}

export class UiChannelReader {
  private readonly u8: Uint8Array;
  private readonly u32: Uint32Array;
  private readonly i32: Int32Array;
  private readonly f32: Float32Array;
  private copied = 0; // `published` of the last list copied

  // offset: where the channel starts in `buffer` (4-byte aligned).
  constructor(buffer: ArrayBufferLike, offset: number) {
    this.u8 = new Uint8Array(buffer, offset, Layout.bytes);
    this.u32 = new Uint32Array(buffer, offset, Layout.bytes / 4);
    this.i32 = new Int32Array(buffer, offset, Layout.bytes / 4);
    this.f32 = new Float32Array(buffer, offset, Layout.bytes / 4);
  }

  /** The channel now, or null while the engine side writes (or wrote during the copy). */
  read(): UiRead | null {
    const before = Atomics.load(this.u32, Layout.sequence / 4);
    if (before % 2 === 1) return null;
    const status = this.status();
    const stats = new TextDecoder().decode(this.bytes(Layout.stats, this.word(Layout.statsLength)));
    const fresh = status.published !== this.copied;
    const list = fresh ? this.bytes(Layout.list, this.word(Layout.listLength)) : null;
    if (Atomics.load(this.u32, Layout.sequence / 4) !== before) return null;
    if (fresh) this.copied = status.published;
    return { status, stats, list };
  }

  status(): UiStatus {
    return {
      published: this.word(Layout.published),
      truncated: this.word(Layout.truncated),
      drawn: this.word(Layout.drawn),
      luaMsTotal: this.f32[Layout.luaMsTotal / 4] as number,
      inputTaken: this.word(Layout.inputTaken),
      activeCommand: Atomics.load(this.i32, Layout.activeCommand / 4),
    };
  }

  private word(offset: number): number {
    return this.u32[offset / 4] as number;
  }

  private bytes(offset: number, length: number): Uint8Array {
    return this.u8.slice(offset, offset + length);
  }
}
