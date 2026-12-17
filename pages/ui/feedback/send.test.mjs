import assert from "node:assert/strict";
import { test } from "node:test";
import { sendReport } from "./send.mjs";

const REPORT = { format: "bar-feedback", version: 1, kind: "bug", text: "x" };

function answering(status, { body = {}, headers = {} } = {}) {
  const calls = [];
  const net = {
    calls,
    fetch: async (url, init) => {
      calls.push({ url, init });
      return {
        ok: status >= 200 && status < 300,
        status,
        headers: { get: (name) => headers[name] ?? null },
        json: async () => body,
      };
    },
  };
  return net;
}

test("the report is posted as JSON, with cookies for this site's own origin only", async () => {
  const net = answering(201, { body: { ok: true, id: "abc" } });
  const result = await sendReport(REPORT, "https://x/feedback", net);
  assert.deepEqual(result, { ok: true, id: "abc" });
  const { url, init } = net.calls[0];
  assert.equal(url, "https://x/feedback");
  assert.equal(init.method, "POST");
  assert.equal(init.headers["content-type"], "application/json");
  assert.equal(init.credentials, "same-origin");
  assert.deepEqual(JSON.parse(init.body), REPORT);
});

test("a refusal says why, in words", async () => {
  const words = async (status, headers) =>
    (await sendReport(REPORT, "/f", answering(status, { headers }))).message;
  assert.match(await words(429, { "retry-after": "42" }), /42 seconds/);
  assert.match(await words(429, {}), /later/);
  assert.match(await words(413, {}), /too large/);
  assert.match(await words(404, {}), /no feedback address/);
  assert.match(await words(500, {}), /kept; try again/);
  assert.match(await words(503, {}), /kept; try again/);
  assert.match(await words(418, {}), /418/);
});

test("a network failure says the text is kept", async () => {
  const net = { fetch: async () => Promise.reject(new TypeError("offline")) };
  const result = await sendReport(REPORT, "/f", net);
  assert.equal(result.ok, false);
  assert.match(result.message, /kept/);
});
