import assert from "node:assert/strict";
import { test } from "node:test";
import { shareLink } from "./share.mjs";

const LINK = { url: "https://bar.example/w?rec=/r/&t=1:00", title: "Replay" };

// A stand-in for the browser: `share` (or none) and a clipboard that records what it got.
function browser({ share, copies = true } = {}) {
  const nav = {
    copied: null,
    clipboard: {
      writeText: async (text) => {
        if (!copies) throw new Error("denied");
        nav.copied = text;
      },
    },
  };
  if (share) nav.share = share;
  return nav;
}

const refusal = (name) => async () => {
  throw Object.assign(new Error(name), { name });
};

test("the share sheet is used where the browser has one", async () => {
  let given = null;
  const nav = browser({ share: async (data) => (given = data) });
  assert.equal(await shareLink(LINK, nav, true), "shared");
  assert.deepEqual(given, LINK);
  assert.equal(nav.copied, null);
});

test("closing the share sheet copies nothing", async () => {
  const nav = browser({ share: refusal("AbortError") });
  assert.equal(await shareLink(LINK, nav, true), "cancelled");
  assert.equal(nav.copied, null);
});

test("a refused share sheet falls back to copying", async () => {
  const nav = browser({ share: refusal("NotAllowedError") });
  assert.equal(await shareLink(LINK, nav, true), "copied");
  assert.equal(nav.copied, LINK.url);
});

test("without a share sheet the link is copied", async () => {
  const nav = browser();
  assert.equal(await shareLink(LINK, nav, true), "copied");
  assert.equal(nav.copied, LINK.url);
});

test("a link the sheet cannot take is copied", async () => {
  const nav = browser({ share: async () => {} });
  nav.canShare = () => false;
  assert.equal(await shareLink(LINK, nav, true), "copied");
});

test("when copying is refused too, it says so", async () => {
  assert.equal(await shareLink(LINK, browser({ copies: false }), true), "failed");
});

test("a computer copies the link even where the browser has a share sheet", async () => {
  let shared = false;
  const nav = browser({ share: async () => (shared = true) });
  assert.equal(await shareLink(LINK, nav, false), "copied");
  assert.equal(shared, false);
  assert.equal(nav.copied, LINK.url);
});
