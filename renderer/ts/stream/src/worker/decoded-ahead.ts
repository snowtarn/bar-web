// How many bytes of decoded frames the decoder (decoder-host.ts) holds ahead of what the page
// has drawn, at most. An 8v8's frame is about 260 KB: 8 MiB is about 30 frames, 60 ms at x16,
// and the play head often waited for a frame there; 64 MiB is about 250 frames, half a second
// at x16. A phone keeps the smaller bound (its memory).
export const MAX_BUFFERED_BYTES = 8 << 20;
const COMPUTER_DECODED_AHEAD_BYTES = 64 << 20;

// The bound a page asks for: more on a computer than on a phone.
export function decodedAheadBudget(phone: boolean): number {
  return phone ? MAX_BUFFERED_BYTES : COMPUTER_DECODED_AHEAD_BYTES;
}
