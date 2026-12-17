import assert from "node:assert/strict";
import { createServer } from "node:http";
import { test } from "node:test";
import { probeCdp } from "./cdp-probe.ts";
import { closedPort } from "./testing.ts";

test("a refused port means Chrome is not running", async () => {
  assert.equal(await probeCdp(`http://127.0.0.1:${await closedPort()}`), "refused");
});

test("an answering endpoint is up", async () => {
  const server = createServer((_, res) => res.end("{}")).listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const { port } = server.address() as { port: number };
  try {
    assert.equal(await probeCdp(`http://127.0.0.1:${port}`), "up");
  } finally {
    server.close();
  }
});
