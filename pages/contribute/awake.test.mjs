import assert from "node:assert/strict";
import { test } from "node:test";
import { keepAwake } from "./awake.mjs";

const settled = () => new Promise((resolve) => setTimeout(resolve));

function screen() {
  const doc = Object.assign(new EventTarget(), { visibilityState: "visible" });
  let held = 0;
  const wakeLock = {
    async request() {
      held++;
      return { release: async () => held-- };
    },
  };
  const show = (visibilityState) => {
    doc.visibilityState = visibilityState;
    if (visibilityState === "hidden") held = 0; // as the browser does
    doc.dispatchEvent(new Event("visibilitychange"));
    return settled();
  };
  return { doc, wakeLock, show, held: () => held };
}

test("the screen stays on while the page is in sight, and no longer than the work", async () => {
  const { held, show, ...env } = screen();
  const end = keepAwake(env);
  await settled();
  assert.equal(held(), 1);
  await show("hidden");
  assert.equal(held(), 0);
  await show("visible");
  assert.equal(held(), 1);
  end();
  await settled();
  assert.equal(held(), 0);
});

test("a browser without it, or that refuses, is left alone", async () => {
  const { doc } = screen();
  keepAwake({ doc, wakeLock: undefined })();
  const refusing = { request: async () => Promise.reject(new Error("battery")) };
  keepAwake({ doc, wakeLock: refusing })();
  await settled();
});
