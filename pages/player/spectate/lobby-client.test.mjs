import assert from "node:assert/strict";
import { test } from "node:test";
import { checkedManager } from "./lobby-client.mjs";

test("a cluster manager's name is taken", () => {
  assert.equal(checkedManager("Host[NG1]"), "Host[NG1]");
});

test("anything else is refused", () => {
  for (const name of ["Host[]", "Host[EU1][006]", "ChanServ", "Host[a b]"])
    assert.throws(() => checkedManager(name), /not a cluster manager/);
});
