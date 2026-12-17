import assert from "node:assert/strict";
import { test } from "node:test";
import { ask, type Session, targetsOf } from "./heap-usage.ts";

test("a page's targets are the page and the workers of its origin", () => {
  const targets = [
    { targetId: "1", type: "page", url: "http://localhost:8000/a/index.html" },
    { targetId: "2", type: "worker", url: "http://localhost:8000/x/player-worker.js" },
    { targetId: "3", type: "worker", url: "blob:http://localhost:8000/123" },
    { targetId: "4", type: "page", url: "https://example.org/" },
    { targetId: "5", type: "service_worker", url: "http://localhost:8000/sw.js" },
  ];
  assert.deepEqual(
    targetsOf(targets, "http://localhost:8000/a/index.html?x=1").map((t) => t.targetId),
    ["1", "2", "3"],
  );
});

// A session whose target answers every call with its method's name, for target "s".
function echoSession(): Session {
  const listeners: ((e: { sessionId: string; message: string }) => void)[] = [];
  return {
    on: (_event, listener) => listeners.push(listener),
    send: async (_method, params) => {
      const { message } = params as { message: string };
      const { id, method } = JSON.parse(message);
      const reply = (sessionId: string, replyId: number) =>
        JSON.stringify({ id: replyId, result: { method, sessionId } });
      setTimeout(() => {
        for (const l of listeners) l({ sessionId: "other", message: reply("other", id) });
        for (const l of listeners) l({ sessionId: "s", message: reply("s", id + 100) });
        for (const l of listeners) l({ sessionId: "s", message: reply("s", id) });
      });
      return {};
    },
  };
}

test("a call in a target resolves with its own answer, not another id's or target's", async () => {
  const result = await ask(echoSession(), "s", 2, "HeapProfiler.collectGarbage");
  assert.deepEqual(result, { method: "HeapProfiler.collectGarbage", sessionId: "s" });
});
