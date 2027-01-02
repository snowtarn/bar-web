import assert from "node:assert/strict";
import { test } from "node:test";
import { Refused } from "./api.mjs";
import { keepClaim } from "./claim-kept.mjs";

function kept(renew) {
  let tick;
  let now = 0;
  const lost = [];
  const clock = {
    now: () => now,
    set(fn) {
      tick = fn;
    },
    clear() {},
  };
  keepClaim(renew, { renewSeconds: 120, lose: (error) => lost.push(error), clock });
  const after = (minutes) => {
    now += minutes * 60_000;
    return tick();
  };
  return { after, lost };
}

const offline = async () => {
  throw new TypeError("Failed to fetch");
};

test("a lost call is borne while the claim lasts", async () => {
  const { after, lost } = kept(offline);
  await after(2);
  await after(2);
  assert.equal(lost.length, 0);
  await after(3);
  assert.equal(lost.length, 1);
});

test("a game the site took back is lost at once", async () => {
  const { after, lost } = kept(async () => {
    throw new Refused(409, { error: "gone" });
  });
  await after(2);
  assert.equal(lost[0].code, "gone");
});
