// The online page's lists on a phone held sideways, in a real browser: the running battles (what a
// phone is for here: watching) come before Play and the open rooms; on a computer the order stays.
import assert from "node:assert/strict";
import { test } from "node:test";
import { chromium } from "playwright-core";
import { startServer } from "../src/static-server.ts";
import { REPO } from "./ui-demo.ts";

// The page's own stylesheets around its list sections, without its script (no lobby needed).
const PAGE = `<!doctype html><meta charset="utf-8">
<link rel="stylesheet" href="/pages/ui/ui.css">
<link rel="stylesheet" href="/pages/player/ui/interface.css">
<link rel="stylesheet" href="/pages/player/spectate/spectate.css">
<main>
  <header><h1>BAR online</h1></header>
  <section id="play"><h2>Play <span>a private game</span></h2></section>
  <section id="lists">
    <div id="list-tools"><input id="search"></div>
    <h2 id="rooms-heading">Open rooms <span>join one</span></h2>
    <ul id="rooms" class="battles"><li>room</li></ul>
    <h2 id="list-heading">Running battles <span>spectate one live</span></h2>
    <ul id="battles" class="battles"><li>battle</li></ul>
  </section>
</main>`;

const PHONE = { viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true };
const LAPTOP = { viewport: { width: 1440, height: 900 } };

// The top of each part of the page, in CSS pixels.
async function topsOn(screen: typeof PHONE | typeof LAPTOP): Promise<Record<string, number>> {
  const server = await startServer(REPO, 0);
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage(screen);
    await page.route("**/online-phone.html", (route) =>
      route.fulfill({ contentType: "text/html", body: PAGE }),
    );
    await page.goto(`http://localhost:${server.port}/online-phone.html`);
    return await page.evaluate(() =>
      Object.fromEntries(
        ["play", "rooms", "battles", "list-heading"].map((id) => [
          id,
          document.getElementById(id)?.getBoundingClientRect().top ?? -1,
        ]),
      ),
    );
  } finally {
    await browser.close();
    await server.close();
  }
}

test("on a phone held sideways the running battles come first, Play last", async () => {
  const tops = await topsOn(PHONE);
  assert.ok(tops.battles < tops.rooms, JSON.stringify(tops));
  assert.ok(tops.rooms < tops.play, JSON.stringify(tops));
});

test("on a computer Play, the open rooms and then the running battles", async () => {
  const tops = await topsOn(LAPTOP);
  assert.ok(tops.play < tops.rooms && tops.rooms < tops.battles, JSON.stringify(tops));
});
