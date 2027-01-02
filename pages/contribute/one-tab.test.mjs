import assert from "node:assert/strict";
import { test } from "node:test";
import { becomeTheOne } from "./one-tab.mjs";

// The browser's locks, for one name.
function fakeLocks() {
  let held = false;
  return {
    async request(_name, _options, use) {
      if (held) return use(null);
      held = true;
      await use({});
      held = false;
    },
  };
}

const settled = () => new Promise((resolve) => setTimeout(resolve));

test("a second tab is turned away until the first lets go", async () => {
  const locks = fakeLocks();
  const release = await becomeTheOne(locks);
  assert.equal(await becomeTheOne(locks), null);
  release();
  await settled();
  assert.notEqual(await becomeTheOne(locks), null);
});
