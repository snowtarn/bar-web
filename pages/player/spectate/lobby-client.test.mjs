import assert from "node:assert/strict";
import { test } from "node:test";
import { refuseStorage } from "../../shared/fake-storage.mjs";
import { checkedManager, sessionKeeper } from "./lobby-client.mjs";

test("a cluster manager's name is taken", () => {
  assert.equal(checkedManager("Host[NG1]"), "Host[NG1]");
});

test("anything else is refused", () => {
  for (const name of ["Host[]", "Host[EU1][006]", "ChanServ", "Host[a b]"])
    assert.throws(() => checkedManager(name), /not a cluster manager/);
});

test("with blocked site data a private room's password is kept for the page", (t) => {
  refuseStorage(t);
  sessionKeeper().save({ instance: "Host[EU1]", password: "secret" });
  assert.equal(sessionKeeper().load().password, "secret");
});
