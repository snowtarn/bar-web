import assert from "node:assert/strict";
import { test } from "node:test";
import { withoutAccount } from "./account-env.ts";

test("the account's variables are left out, the others kept", () => {
  const env = { BAR_LOBBY_PASSWORD: "p", BAR_LOBBY_NAME: "n", PATH: "/bin", OUT: "/o" };
  assert.deepEqual(withoutAccount(env), { PATH: "/bin", OUT: "/o" });
});
