import assert from "node:assert/strict";
import { test } from "node:test";
import { failureOf } from "./game-failed.mjs";

for (const [message, reason] of [
  [{ error: "QuotaExceededError: the recording does not fit" }, "storage"],
  [{ error: "no space", reason: "storage" }, "storage"],
  [{ error: "RangeError: WebAssembly.Memory(): could not allocate memory" }, "memory"],
  [{ error: "HTTP 503", reason: "server" }, "download"],
  [{ error: "unreachable" }, "engine"],
])
  test(`"${message.error}" is told as ${reason}`, () =>
    assert.equal(failureOf(message).reason, reason));
