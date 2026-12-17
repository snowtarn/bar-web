import assert from "node:assert/strict";
import { createServer, type IncomingMessage } from "node:http";
import { test } from "node:test";
import { asyncScript, call, errorOf, isPaired, safariUrl } from "./safari.ts";

// A stand-in WebDriver server answering every request with `value`; resolves with its address
// and the requests it saw.
async function standIn(value: unknown) {
  const seen: IncomingMessage[] = [];
  const server = createServer((req, res) => {
    seen.push(req);
    res.end(JSON.stringify({ value }));
  }).listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const { port } = server.address() as { port: number };
  return { url: new URL(`http://127.0.0.1:${port}`), seen, close: () => server.close() };
}

test("every request names localhost and the port as its Host, as safaridriver demands", async () => {
  const server = await standIn({ ready: true });
  try {
    const reply = await call(server.url, "GET", "/status");
    assert.deepEqual(reply.value, { ready: true });
    assert.equal(server.seen[0]?.headers.host, `localhost:${server.url.port}`);
  } finally {
    server.close();
  }
});

test("a WebDriver error is told apart from a value", () => {
  assert.deepEqual(errorOf({ error: "invalid session id", message: "" }), {
    error: "invalid session id",
    message: "",
  });
  assert.equal(errorOf({ sessionId: "x" }), null);
  assert.equal(errorOf(null), null);
});

test("a session refused because another one drives Safari is recognised", () => {
  assert.ok(isPaired({ error: "session not created", message: "Safari is already paired" }));
  assert.ok(!isPaired({ error: "unknown error", message: "something else" }));
});

test("the address comes from the environment, else a message naming the variable", () => {
  assert.equal(
    safariUrl(undefined, { BAR_WEB_SAFARI_WEBDRIVER: "http://10.0.0.2:4444" }).port,
    "4444",
  );
  assert.throws(() => safariUrl(undefined, {}), /BAR_WEB_SAFARI_WEBDRIVER/);
});

test("an evaluated expression hands back its value or its error", async () => {
  const run = (expression: string) =>
    new Promise((done) => new Function(asyncScript(expression))(done));
  assert.deepEqual(await run("1 + 2"), { v: 3 });
  assert.match(String(((await run("Promise.reject(new Error('no'))")) as { e: string }).e), /no/);
});
