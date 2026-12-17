import assert from "node:assert/strict";
import { test } from "node:test";
import { withLogin } from "./login-headers.ts";

test("the login's headers join the request's, and win over them", () => {
  assert.deepEqual(withLogin({ accept: "*/*", "x-a": "old" }, { "x-a": "new", "x-b": "b" }), [
    { name: "accept", value: "*/*" },
    { name: "x-a", value: "new" },
    { name: "x-b", value: "b" },
  ]);
});
