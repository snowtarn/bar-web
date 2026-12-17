import assert from "node:assert/strict";
import { test } from "node:test";
import { isLoopback } from "./local-network.ts";

test("localhost and the loopback addresses are loopback", () => {
  assert.ok(isLoopback("http://localhost:8095"));
  assert.ok(isLoopback("http://127.0.0.1:8095"));
  assert.ok(isLoopback("http://[::1]:8095"));
});

test("a hosted relay is not loopback", () => {
  assert.equal(isLoopback("https://bar-relay.snowtarn.dev"), false);
  assert.equal(isLoopback("http://192.0.2.7:9222"), false);
});
