import assert from "node:assert/strict";
import { test } from "node:test";
import { fetchedByKind, fileKind } from "./decoder-host.ts";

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
