import assert from "node:assert/strict";
import { test } from "node:test";
import { keepStorage } from "./keep-storage.mjs";

const CHROME = "Mozilla/5.0 (X11) AppleWebKit/537.36 Chrome/150.0 Safari/537.36";
const FIREFOX = "Mozilla/5.0 (X11; rv:150.0) Gecko/20100101 Firefox/150.0";

test("a browser that answers by itself is asked to keep the storage", async () => {
  assert.equal(
    await keepStorage({ storage: { persist: async () => true }, userAgent: CHROME }),
    true,
  );
});

test("Firefox, which would ask the person, is not asked", async () => {
  const storage = { persist: () => assert.fail("asked") };
  assert.equal(await keepStorage({ storage, userAgent: FIREFOX }), false);
});

test("a browser without the call, or one that refuses it, changes nothing", async () => {
  assert.equal(await keepStorage({ userAgent: CHROME }), false);
  const storage = { persist: () => Promise.reject(new TypeError("no")) };
  assert.equal(await keepStorage({ storage, userAgent: CHROME }), false);
});
