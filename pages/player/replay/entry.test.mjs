import assert from "node:assert/strict";
import { test } from "node:test";
import { replayRequest as requestAt } from "./entry.mjs";

const HERE = "https://site.example/viewer/";
const ORIGINS = ["https://site.example", "https://data.example"];
const replayRequest = (params, elements, here = HERE) =>
  requestAt(params, elements, { here, origins: ORIGINS });

function elements() {
  return {
    form: { hidden: true, elements: {} },
    pick: { hidden: true },
    status: { textContent: "" },
  };
}

test("without replay= the page plays the manifest's replay", async () => {
  assert.deepEqual(await replayRequest(new URLSearchParams(""), elements()), { origins: ORIGINS });
});

test("a replay link plays from the dev source by default", async () => {
  const request = await replayRequest(new URLSearchParams("replay=abc"), elements());
  assert.deepEqual(request, {
    replay: "abc",
    source: { kind: "http", base: "https://site.example/content" },
    origins: ORIGINS,
  });
});

test("an empty replay= shows the link form and waits", async () => {
  const shown = elements();
  assert.equal(await replayRequest(new URLSearchParams("replay="), shown), null);
  assert.equal(shown.form.hidden, false);
  assert.match(shown.status.textContent, /paste/);
});

test("api= moves the replay API, for a test with a recorded answer", async () => {
  const request = await replayRequest(new URLSearchParams("replay=abc&api=/api/"), elements());
  assert.equal(request.api, "https://site.example/api/");
});

test("the address's thread count goes into the request, with or without a replay", async () => {
  assert.deepEqual(await replayRequest(new URLSearchParams("workers=2"), elements()), {
    origins: ORIGINS,
    workers: 2,
  });
  const request = await replayRequest(new URLSearchParams("replay=abc&workers=4"), elements());
  assert.equal(request.workers, 4);
});

test("index= looks the replay up in an engine index, resolved against the page", async () => {
  const params = new URLSearchParams("replay=abc&index=/replays/engine.json");
  const request = await replayRequest(params, elements(), "https://site.example/viewer/");
  assert.equal(request.index, "https://site.example/replays/engine.json");
});

test("frames= plays only that many frames; anything but a whole number is refused", async () => {
  assert.deepEqual(await replayRequest(new URLSearchParams("frames=3000"), elements()), {
    origins: ORIGINS,
    frames: 3000,
  });
  await assert.rejects(replayRequest(new URLSearchParams("frames=0"), elements()), /frames=0/);
});

test("the site's content store and engine index are the request's defaults", async () => {
  const site = { content: "https://data.example/content/", index: "https://data.example/e.json" };
  const request = await requestAt(new URLSearchParams("replay=abc"), elements(), {
    ...site,
    here: HERE,
    origins: ORIGINS,
  });
  assert.equal(request.source.base, "https://data.example/content");
  assert.equal(request.index, site.index);
});

test("the other sources' engine indexes go along, unless the address names an index", async () => {
  const site = {
    content: "https://data.example/content/",
    index: "https://data.example/e.json",
    indexFallbacks: ["https://data.example/other.json"],
    here: HERE,
    origins: ORIGINS,
  };
  const request = await requestAt(new URLSearchParams("replay=abc"), elements(), site);
  assert.deepEqual(request.indexFallbacks, site.indexFallbacks);
  const named = new URLSearchParams("replay=abc&index=https://data.example/e.json");
  assert.equal((await requestAt(named, elements(), site)).indexFallbacks, undefined);
});

for (const query of [
  "index=https://evil.example/engine.json",
  "api=//evil.example/replays/",
  "index=javascript:alert(1)//.json",
  "index=data:text/plain,x",
])
  test(`refused before anything is fetched: ${query}`, async () => {
    const params = new URLSearchParams(`replay=abc&${query}`);
    await assert.rejects(replayRequest(params, elements()), /refused/);
  });

// The online page's hand-over, as a frame of it reads it (spectate/handover.mjs), for `run`.
async function inOnlineFrame(game, run) {
  globalThis.parent = { barOnline: { game } };
  try {
    return await run();
  } finally {
    delete globalThis.parent;
  }
}

const HANDED = {
  socket: "wss://relay.example/game?host=1.2.3.4&port=8452",
  script: "[GAME]{}",
  battle: { game: "g", map: "m" },
  content: "https://live.example/content/",
};

test("a game the online page hands over takes its content from the relay's store", async () => {
  const request = await inOnlineFrame(HANDED, () =>
    replayRequest(new URLSearchParams("net=parent&play=1"), elements()),
  );
  assert.deepEqual(request, {
    origins: ORIGINS,
    spectate: HANDED.socket,
    handover: { script: "[GAME]{}", battle: { game: "g", map: "m" } },
    source: { kind: "http", base: "https://live.example/content" },
    play: true,
  });
});

test("a game handed over asks the site's stores for what the relay's lacks", async () => {
  const { source } = await inOnlineFrame(HANDED, () =>
    requestAt(new URLSearchParams("net=parent"), elements(), {
      here: HERE,
      origins: ORIGINS,
      content: "https://site.example/content",
      fallbacks: ["https://data.example/content/"],
    }),
  );
  assert.equal(source.base, "https://live.example/content");
  assert.deepEqual(source.fallbacks, [
    "https://site.example/content",
    "https://data.example/content",
  ]);
});

test("the content stores of the site's other data sources go with the source, by the site's rule", async () => {
  const content = "https://site.example/content/";
  const request = (fallbacks) =>
    requestAt(new URLSearchParams("replay=abc"), elements(), {
      here: HERE,
      origins: ORIGINS,
      content,
      fallbacks,
    });
  const { source } = await request(["https://data.example/content/"]);
  assert.deepEqual(source.fallbacks, ["https://data.example/content"]);
  await assert.rejects(request(["https://evil.example/content/"]), /refused/);
});
