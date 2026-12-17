import assert from "node:assert/strict";
import { appendFileSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { followFile, markersOf } from "./follow.ts";

const POLL_MS = 5;

async function readAll(path: string): Promise<string> {
  let text = "";
  for await (const piece of followFile(path, markersOf(path), POLL_MS))
    text += Buffer.from(piece).toString();
  return text;
}

async function inTemp(body: (path: string) => Promise<void>): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), "follow-"));
  try {
    await body(join(dir, "raw"));
  } finally {
    rmSync(dir, { recursive: true });
  }
}

test("bytes written while reading are read, up to the end the writer marks", async () => {
  await inTemp(async (path) => {
    const reading = readAll(path);
    await sleep(20);
    writeFileSync(path, "ab");
    await sleep(20);
    appendFileSync(path, "cd");
    writeFileSync(`${path}.complete`, "");
    assert.equal(await reading, "abcd");
  });
});

test("a finished file is read at once", async () => {
  await inTemp(async (path) => {
    writeFileSync(path, "abc");
    writeFileSync(`${path}.complete`, "");
    assert.equal(await readAll(path), "abc");
  });
});

test("a failed writer ends the reading with an error", async () => {
  await inTemp(async (path) => {
    writeFileSync(path, "ab");
    const reading = readAll(path);
    await sleep(20);
    writeFileSync(`${path}.failed`, "");
    await assert.rejects(reading, /failed/);
  });
});
