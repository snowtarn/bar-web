import assert from "node:assert/strict";
import { test } from "node:test";
import { listenTo } from "../../usage/track.mjs";
import { PageProblem } from "../ui/page-problem.mjs";
import { GraphicsRecovery, RecoveryStore, WITHIN_MS } from "./graphics-recovery.mjs";

const REPLAY = "replay:a";
const MOMENT = { frame: 900, paused: false, speed: 2 };

const memory = () => {
  const items = new Map();
  return { getItem: (k) => items.get(k) ?? null, setItem: (k, v) => items.set(k, v) };
};

// One tab: its storage and clock last over the pages it loads.
function tab({ storage = memory() } = {}) {
  const t = { now: 1_000_000, did: [], tryAgain: null };
  t.store = new RecoveryStore({ storage, now: () => t.now });
  t.page = (options = {}) =>
    new GraphicsRecovery(null, {
      replay: REPLAY,
      store: t.store,
      start: (moment) => moment ?? MOMENT,
      reload: () => t.did.push("reload"),
      shown: () => Promise.resolve(),
      note: () => t.did.push("note"),
      card: (reload) => {
        t.did.push("card");
        t.tryAgain = reload;
      },
      ...options,
    });
  return t;
}

function told(run) {
  const events = [];
  listenTo(() => {}); // takes what earlier tests said
  listenTo((name, fields) => events.push([name, fields]));
  return Promise.resolve(run()).then(() => {
    listenTo(null);
    return events;
  });
}

test("a loss reloads the page, which starts at the same moment", async () => {
  const t = tab();
  await t.page().lost();
  assert.deepEqual(t.did, ["note", "reload"]);
  assert.deepEqual(t.page().moment, MOMENT);
});

test("the moment is the one of the loss, and playback rests from then on", async () => {
  const t = tab();
  const page = t.page();
  const live = { frame: 30 };
  page.follow({ capture: () => ({ ...live }), rest: () => (live.frame = 99) });
  await page.lost();
  assert.equal(live.frame, 99);
  assert.equal(t.page().moment.frame, 30);
});

test("a hidden page waits until it is shown, and recovers once", async () => {
  const t = tab();
  const { promise, resolve } = Promise.withResolvers();
  const page = t.page({ shown: () => promise });
  const recovered = Promise.all([page.lost(), page.lost()]);
  assert.deepEqual(t.did, []);
  resolve();
  await recovered;
  assert.deepEqual(t.did, ["note", "reload"]);
});

test("the third loss within minutes shows the card, whose button keeps the moment", async () => {
  const t = tab();
  await t.page().lost();
  await t.page().lost();
  t.did.length = 0;
  await t.page({ start: () => ({ frame: 1234 }) }).lost();
  assert.deepEqual(t.did, ["card"]);
  t.tryAgain();
  assert.deepEqual(t.did, ["card", "reload"]);
  assert.equal(t.page().moment.frame, 1234);
  assert.equal(t.store.mayTry, false); // the button gives no new automatic tries
});

test("tries long ago do not count", async () => {
  const t = tab();
  await t.page().lost();
  await t.page().lost();
  t.now += WITHIN_MS;
  assert.equal(t.store.mayTry, true);
});

test("a tab that keeps nothing cannot count its tries, so it shows the card at once", async () => {
  const t = tab({ storage: null });
  await t.page().lost();
  assert.deepEqual(t.did, ["card"]);
});

test("a moment is for its own replay, for some minutes, and until the picture is there", async () => {
  const t = tab();
  await t.page().lost();
  assert.equal(t.page({ replay: "replay:b" }).moment, null);
  t.page().pictured();
  assert.equal(t.page().moment, null);
  assert.equal(t.store.tries.length, 1);
  await t.page().lost();
  t.now += WITHIN_MS;
  assert.equal(t.page().moment, null);
});

test("a load without graphics is a loss only after one", async () => {
  const t = tab();
  const [lost, none] = ["gpuLost", "noDrawing"].map((kind) => new PageProblem(kind));
  assert.equal(t.page().explains(lost), true);
  assert.equal(t.page().explains(none), false);
  await t.page().lost();
  assert.equal(t.page().explains(none), true);
  assert.equal(t.page().explains(new Error("other")), false);
});

test("the usage statistics hear whether it worked", async () => {
  const t = tab();
  const recovered = await told(async () => {
    t.page().pictured();
    await t.page().lost();
    t.page().pictured();
  });
  assert.deepEqual(recovered, [["graphics_recovery", { outcome: "recovered", tries: 1 }]]);
  await t.page().lost();
  const gaveUp = await told(() => t.page().lost());
  assert.deepEqual(gaveUp, [["graphics_recovery", { outcome: "gave_up", tries: 2 }]]);
});
