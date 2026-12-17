import assert from "node:assert/strict";
import { test } from "node:test";
import { UiChannel } from "./render-interface.generated.ts";
import { UiChannelReader } from "./ui-channel.ts";

const AT = 64; // the channel's offset in the test buffer

function channel(): { reader: UiChannelReader; view: DataView } {
  const buffer = new SharedArrayBuffer(AT + UiChannel.bytes);
  return { reader: new UiChannelReader(buffer, AT), view: new DataView(buffer, AT) };
}

function put(view: DataView, at: number, text: string): number {
  const bytes = new TextEncoder().encode(text);
  new Uint8Array(view.buffer, AT + at, bytes.length).set(bytes);
  return bytes.length;
}

// A draw tick as the engine side writes it: the sequence odd, the statistics (and the list, when
// one is given), the sequence even.
function drawTick(view: DataView, stats: string, list?: string): void {
  const sequence = view.getUint32(UiChannel.sequence, true);
  view.setUint32(UiChannel.sequence, sequence + 1, true);
  view.setUint32(UiChannel.statsLength, put(view, UiChannel.stats, stats), true);
  if (list !== undefined) {
    view.setUint32(UiChannel.listLength, put(view, UiChannel.list, list), true);
    view.setUint32(UiChannel.published, view.getUint32(UiChannel.published, true) + 1, true);
  }
  view.setUint32(UiChannel.sequence, sequence + 2, true);
}

const text = (bytes: Uint8Array | null | undefined) =>
  bytes ? new TextDecoder().decode(bytes) : bytes;

test("a published list is copied once; the statistics on every read", () => {
  const { reader, view } = channel();
  drawTick(view, "T grid 1", "U 1 100 50\n");
  const first = reader.read();
  assert.equal(text(first?.list), "U 1 100 50\n");
  assert.equal(first?.stats, "T grid 1");
  drawTick(view, "T grid 2");
  const second = reader.read();
  assert.equal(second?.list, null);
  assert.equal(second?.stats, "T grid 2");
});

test("nothing is read while the engine side writes", () => {
  const { reader, view } = channel();
  drawTick(view, "T grid 1", "U 1 100 50\n");
  view.setUint32(UiChannel.sequence, 3, true);
  assert.equal(reader.read(), null);
  view.setUint32(UiChannel.sequence, 4, true);
  assert.equal(text(reader.read()?.list), "U 1 100 50\n");
});

test("the status gives the counts, the bridge's time and the GUI's chosen command", () => {
  const { reader, view } = channel();
  view.setUint32(UiChannel.drawn, 10, true);
  view.setFloat32(UiChannel.luaMsTotal, 2.5, true);
  view.setInt32(UiChannel.activeCommand, -42, true);
  const status = reader.status();
  assert.deepEqual([status.drawn, status.luaMsTotal, status.activeCommand], [10, 2.5, -42]);
});
