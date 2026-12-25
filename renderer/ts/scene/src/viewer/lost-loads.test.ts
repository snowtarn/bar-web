import assert from "node:assert/strict";
import { test } from "node:test";
import { Unread } from "../models/unread.ts";
import { LostLoads } from "./lost-loads.ts";

// Loads that note their names, on a host that can be out of reach.
function setUp() {
  const host = { reached: false, asked: [] as string[] };
  const lost = new LostLoads();
  const load =
    (name: string, failure: unknown = null) =>
    async () => {
      host.asked.push(name);
      if (!host.reached) throw new Unread("no connection");
      if (failure) throw failure;
    };
  const run = (name: string, failure?: unknown) => lost.run(load(name, failure)).catch(() => {});
  return { host, lost, run };
}

const askedBy = async (host: { asked: string[] }, act: () => Promise<void>) => {
  host.asked = [];
  await act();
  return host.asked;
};

test("while the host is out of reach one load is tried at a time", async () => {
  const { host, lost, run } = setUp();
  await Promise.all(["a", "b", "c"].map((name) => run(name)));
  assert.deepEqual(await askedBy(host, () => lost.retry()), ["a"]);
  assert.deepEqual(await askedBy(host, () => lost.retry()), ["b"]);
  const twice = async () => void (await Promise.all([lost.retry(), lost.retry()]));
  assert.deepEqual(await askedBy(host, twice), ["c"]);
});

test("once the host answers all are loaded, each once", async () => {
  const { host, lost, run } = setUp();
  await Promise.all(["a", "b", "c"].map((name) => run(name)));
  host.reached = true;
  assert.deepEqual(await askedBy(host, () => lost.retry()), ["a", "b", "c"]);
  assert.deepEqual(await askedBy(host, () => lost.retry()), []);
});

test("a file that turns out to be missing is an answer, and not asked for again", async () => {
  const { host, lost, run } = setUp();
  await run("a", new Error("not found"));
  await run("b");
  host.reached = true;
  assert.deepEqual(await askedBy(host, () => lost.retry()), ["a", "b"]);
  assert.deepEqual(await askedBy(host, () => lost.retry()), []);
});

test("a failure is passed on, one that is final is not kept", async () => {
  const { host, lost } = setUp();
  const missing = () => Promise.reject(new Error("not found"));
  await assert.rejects(lost.run(missing), /not found/);
  assert.deepEqual(await askedBy(host, () => lost.retry()), []);
});
