import assert from "node:assert/strict";
import { test } from "node:test";
import { portPair } from "../testing/local-player.ts";
import { recording } from "../testing/recording.ts";
import { DecoderHost, fetchedByKind, fileKind } from "./decoder-host.ts";
import type { FromDecoder, ToDecoder } from "./protocol.ts";

test("a recording's files are told apart by name: chunks, their tracks, the rest", () => {
  assert.equal(fileKind("https://x/rec/chunks/000003.bin.br"), "chunk");
  assert.equal(fileKind("https://x/rec/chunks/000003.sound.bin.br"), "sound");
  assert.equal(fileKind("https://x/rec/chunks/000003.view.bin.br"), "view");
  assert.equal(fileKind("https://x/rec/header.bin.br"), "other");
});

test("requests and bytes are summed by kind of file", () => {
  const entries = [
    { name: "/chunks/000001.bin.br", transferSize: 100 },
    { name: "/chunks/000001.sound.bin.br", transferSize: 7 },
    { name: "/chunks/000002.bin.br", transferSize: 50 },
  ];
  assert.deepEqual(fetchedByKind(entries), {
    chunk: { requests: 2, bytes: 150 },
    sound: { requests: 1, bytes: 7 },
  });
});

test("full heights that do not load are a warning: the coarse ones stay", async () => {
  const source = recording(4, 4, undefined, undefined, undefined, { heightFiles: true });
  source.files.delete("heights.bin");
  const [page, decoder] = portPair<FromDecoder, ToDecoder>();
  const told: FromDecoder[] = [];
  page.onmessage = (m) => told.push(m);
  new DecoderHost(decoder, () => source);
  page.post({ type: "open", recording: "local" });
  for (let i = 0; i < 50 && !told.some((m) => m.type === "log"); i++)
    await new Promise((resolve) => setTimeout(resolve, 2));
  assert.deepEqual(
    told.map((m) => m.type),
    ["opened", "log"],
  );
  assert.match((told[1] as { text: string }).text, /full heights did not load/);
});
