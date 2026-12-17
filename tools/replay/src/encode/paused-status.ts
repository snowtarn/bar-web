// A dumped block's playback status as the viewer's capture has it:
// paused at the block's frame, at speed 1, in the first seek epoch. The
// recorder does not record the playback channel, so a block made from a raw
// recording has no status at all; a renderer drawing such a block as a single
// frame does not take it as paused, and units in motion and effects come out
// differently from a capture of the same frame (the conformance suite's
// pieces, battle and damaged views).
import {
  HeaderField,
  PlaybackStatusWord,
} from "../../../../renderer/ts/stream/src/block/block-layout.ts";

const COMPLETE = 2; // an even sequence: the status is written whole

export function writePausedStatus(block: Uint8Array, frame: number): void {
  const view = new DataView(block.buffer, block.byteOffset, block.byteLength);
  const at = view.getUint32(HeaderField.playbackStatusOffset, true);
  if (at === 0) throw new Error("the block has no playback status");
  const word = (w: number, value: number) => view.setUint32(at + w * 4, value >>> 0, true);
  const W = PlaybackStatusWord;
  word(W.sequence, COMPLETE);
  word(W.frame, frame);
  view.setFloat32(at + W.speedFactor * 4, 1, true);
  view.setFloat32(at + W.wantedSpeed * 4, 1, true);
  word(W.paused, 1);
  word(W.requestSequence, 0);
  word(W.epoch, 1);
  word(W.epochPublish, 1);
}
