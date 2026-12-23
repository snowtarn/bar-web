// The games kept in this browser, in a real IndexedDB: written, found again, the oldest dropped,
// and a write made while the page goes away kept.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { launchHeadless, type Session } from "../src/browser.ts";
import { startServer } from "../src/static-server.ts";
import { REPO } from "./ui-demo.ts";

const STORE = "/pages/player/history/game-store.mjs";

let server: Awaited<ReturnType<typeof startServer>>;
let session: Session;

before(async () => {
  server = await startServer(REPO, 0);
  session = await launchHeadless({});
  await open();
});

after(async () => {
  await session.close();
  await server.close();
});

async function open(): Promise<void> {
  const { page } = session;
  await page.route("**/games.html", (route) =>
    route.fulfill({ contentType: "text/html", body: "<!doctype html>" }),
  );
  await page.goto(`http://localhost:${server.port}/games.html`);
}

test("a game is found by its id, and written again it is replaced", async () => {
  const found = await session.page.evaluate(async (module) => {
    const { gameStore } = await import(module);
    const store = gameStore({ name: "replace" });
    await store.put({ id: "a", started: 1, result: null });
    await store.put({ id: "a", started: 1, result: "won" });
    return [await store.get("a"), await store.get("b"), (await store.all()).length];
  }, STORE);
  assert.deepEqual(found, [{ id: "a", started: 1, result: "won" }, null, 1]);
});

test("the oldest games beyond the limit are dropped", async () => {
  const ids = await session.page.evaluate(async (module) => {
    const { gameStore } = await import(module);
    const store = gameStore({ name: "trim", keep: 2 });
    for (const [id, started] of Object.entries({ a: 3, b: 1, c: 2, d: 4 }))
      await store.put({ id, started });
    await store.trim();
    return (await store.all()).map((game: { id: string }) => game.id);
  }, STORE);
  assert.deepEqual(ids, ["a", "d"]);
});

test("a game written as the page is left is kept", async () => {
  await session.page.evaluate(async (module) => {
    const { gameStore } = await import(module);
    const store = gameStore({ name: "leave" });
    await store.put({ id: "a", started: 1, result: null });
    addEventListener("pagehide", () => store.put({ id: "a", started: 1, result: "quit" }));
  }, STORE);
  await open();
  const result = await session.page.evaluate(async (module) => {
    const { gameStore } = await import(module);
    return (await gameStore({ name: "leave" }).get("a")).result;
  }, STORE);
  assert.equal(result, "quit");
});
