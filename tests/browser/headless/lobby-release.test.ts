// The lobby page left open across a deploy, with a stand-in for BAR's lobby: a room created there
// reloads the page first and is made once, by the new page.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Page } from "playwright-core";
import { launchHeadless } from "../src/browser.ts";
import { startServer } from "../src/static-server.ts";
import { REPO } from "./ui-demo.ts";

const LOBBY = "/pages/player/spectate/index.html";
// A lobby with no battles, whose rooms fail to open. It notes each room asked for.
const STAND_IN = `
export const passwordHash = () => "hash";
export const newClientId = () => "id";
export const openRelayLink = async () => ({});
const idle = async () => ({ phase: "idle" });
export const logIn = async () => ({
  user: "tester",
  ended: new Promise(() => {}),
  battles: async () => ({ battles: [] }),
  state: idle,
  room: () => undefined,
  leave: idle,
  logout: async () => {},
  create: async ({ public: open }) => {
    sessionStorage.setItem("made", (sessionStorage.getItem("made") ?? "") + (open ? "public " : "private "));
    return { phase: "failed", error: "no room here" };
  },
});`;

interface Site {
  release: string;
  answers: boolean; // to a page asking which release is out
}

async function openLobby(page: Page, origin: string, site: Site): Promise<void> {
  await page.route("**/tools/bar-net/dist/web/index.js", (route) =>
    route.fulfill({ contentType: "text/javascript", body: STAND_IN }),
  );
  await page.route("**/manifest.json", (route) =>
    route.fulfill({ json: { engineVersion: "2026.09.03" } }),
  );
  await page.route("**/site.json", (route) =>
    site.answers
      ? route.fulfill({ json: { version: 2, release: site.release } })
      : route.fulfill({ status: 503 }),
  );
  await page.addInitScript(() =>
    sessionStorage.setItem(
      "bar-online.session-login",
      JSON.stringify({ user: "tester", hash: "hash" }),
    ),
  );
  await page.goto(`${origin}${LOBBY}`);
  await page.locator("#create-public-room").waitFor();
}

// The rooms made and the page loads when a room is created after `change` to the site.
async function createAfter(change: Partial<Site>): Promise<{ made: string; loads: number }> {
  const server = await startServer(REPO, 0);
  const session = await launchHeadless({});
  try {
    const { page } = session;
    const site = { release: "AAAAAAAA", answers: true };
    let loads = 0;
    page.on("load", () => loads++);
    await openLobby(page, `http://localhost:${server.port}`, site);
    Object.assign(site, change);
    await page.locator("#create-public-room").click();
    await page.getByText("no room here").waitFor();
    const made = await page.evaluate(() => sessionStorage.getItem("made") ?? "");
    return { made, loads };
  } finally {
    await session.close();
    await server.close();
  }
}

test("after a deploy the page reloads once, then makes the room", async () => {
  assert.deepEqual(await createAfter({ release: "BBBBBBBB" }), { made: "public ", loads: 2 });
});

test("without a deploy, or a site.json that answers, the room is made at once", async () => {
  assert.deepEqual(await createAfter({}), { made: "public ", loads: 1 });
  assert.deepEqual(await createAfter({ answers: false }), { made: "public ", loads: 1 });
});
