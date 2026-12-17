// The answer ring: LuaUI's data source's answers to requests of the command channel (the
// ring lies beside the block, the locator's `answersAddress`; live version only). An answer
// comes in chunks, written in order by the engine side; this puts them together by request
// and gives each answer once it is whole. The renderer never writes the ring but `taken`.
import {
  ANSWER_SLOTS,
  AnswerChunk,
  AnswerRing,
  AnswerStatus,
} from "./render-interface.generated.ts";

export { AnswerStatus };

export interface Answer {
  /** The request's number, as the page gave it to `CommandChannel.luaRequest`. */
  requestId: number;
  status: (typeof AnswerStatus)[keyof typeof AnswerStatus];
  text: string;
}

interface Partial {
  status: number;
  parts: Uint8Array[];
}

export class AnswerChannel {
  private readonly u8: Uint8Array;
  private readonly u32: Uint32Array;
  private readonly partial = new Map<number, Partial>();

  // ringOffset: where the ring starts in `buffer` (4-byte aligned).
  constructor(buffer: ArrayBufferLike, ringOffset: number) {
    this.u8 = new Uint8Array(buffer, ringOffset, AnswerRing.bytes);
    this.u32 = new Uint32Array(buffer, ringOffset, AnswerRing.bytes / 4);
  }

  /** The answers that became whole since the last call, in the order they were. */
  take(): Answer[] {
    const written = Atomics.load(this.u32, AnswerRing.written / 4);
    let taken = this.u32[AnswerRing.taken / 4] as number;
    const answers: Answer[] = [];
    for (; taken !== written; taken = (taken + 1) >>> 0) {
      const answer = this.add(AnswerRing.chunks + (taken % ANSWER_SLOTS) * AnswerChunk.bytes);
      if (answer) answers.push(answer);
    }
    Atomics.store(this.u32, AnswerRing.taken / 4, taken);
    return answers;
  }

  // Adds the chunk at byte `at`; the answer it completes, if it does.
  private add(at: number): Answer | null {
    const word = (field: number) => this.u32[(at + field) / 4] as number;
    const requestId = word(AnswerChunk.requestId);
    const entry = this.partial.get(requestId) ?? { status: word(AnswerChunk.status), parts: [] };
    const from = at + AnswerChunk.data;
    entry.parts.push(this.u8.slice(from, from + word(AnswerChunk.length)));
    if (word(AnswerChunk.index) + 1 < word(AnswerChunk.count)) {
      this.partial.set(requestId, entry);
      return null;
    }
    this.partial.delete(requestId);
    return { requestId, status: entry.status as Answer["status"], text: decode(entry.parts) };
  }
}

// The parts put together, then read as UTF-8 (a part may end inside a character).
function decode(parts: readonly Uint8Array[]): string {
  const bytes = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) {
    bytes.set(part, at);
    at += part.length;
  }
  return new TextDecoder().decode(bytes);
}
