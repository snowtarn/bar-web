import assert from "node:assert/strict";
import { test } from "node:test";
import { AskedFiles, OuterPage } from "./outer-page.mjs";

test("each answer goes to the question it belongs to, once", async () => {
  const sent = [];
  const files = new AskedFiles((type, fields) => sent.push({ type, ...fields }));
  const [a, b] = [files.ask("a"), files.ask("b")];
  assert.deepEqual(sent, [
    { type: "file", id: 1, name: "a" },
    { type: "file", id: 2, name: "b" },
  ]);
  const bytes = new ArrayBuffer(2);
  files.answered({ id: 2, bytes });
  files.answered({ id: 2, bytes: null });
  files.answered({ id: 9, bytes });
  files.answered({ id: 1, bytes: null });
  assert.equal(await a, null);
  assert.equal(await b, bytes);
});

test("a file the page could not get, and one it never answers, fail", async () => {
  const files = new AskedFiles(() => {}, { patience: 5 });
  const failed = files.ask("a");
  files.answered({ id: 1, bytes: null, failed: true });
  await assert.rejects(failed, /could not get/);
  await assert.rejects(files.ask("b"), /no answer/);
});

test("the player says that it is there until the page opens it", async () => {
  const own = new EventTarget();
  const sent = [];
  const other = { postMessage: (data) => sent.push(data.type) };
  const outer = new OuterPage({}, { own, other });
  const met = outer.meet();
  const say = (data) =>
    own.dispatchEvent(Object.assign(new Event("message"), { source: other, origin: "null", data }));
  say({ type: "open", protocol: 1, seconds: 5 });
  assert.equal((await met).seconds, 5);
  say({ type: "ping", id: 4 });
  say({ type: "seek" });
  assert.deepEqual(sent, ["ready", "pong", "error"]);
});
