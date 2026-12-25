// The lobby page's login form when a login fails, with a stand-in for BAR's lobby.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Page } from "playwright-core";
import { launchHeadless } from "../src/browser.ts";
import { startServer } from "../src/static-server.ts";
import { REPO } from "./ui-demo.ts";

const LOBBY = "/pages/player/spectate/index.html";

// A lobby that refuses every login for `reason`, with a server's text that must not be shown.
const refusing = (reason: string) => `
export const passwordHash = () => "hash";
export const newClientId = () => "id";
export const openRelayLink = async () => ({});
export const logIn = async () => {
  throw Object.assign(new Error("login failed: DENIED the server's text"), { reason: "${reason}" });
};`;

async function openLogin(page: Page, origin: string, reason: string): Promise<void> {
  await page.route("**/tools/bar-net/dist/web/index.js", (route) =>
    route.fulfill({ contentType: "text/javascript", body: refusing(reason) }),
  );
  await page.route("**/manifest.json", (route) =>
    route.fulfill({ json: { engineVersion: "2026.09.03" } }),
  );
  await page.goto(`${origin}${LOBBY}`);
}

async function logIn(page: Page, user: string): Promise<string> {
  await page.fill("#login-name", user);
  await page.fill("#login-password", "made up");
  await page.click("#login-submit");
  const problem = page.locator("#login-problem:not([hidden])");
  await problem.waitFor();
  return (await problem.textContent()) ?? "";
}

// What the form says after a login as `user` that the lobby refuses for `reason`.
async function problemOf(user: string, reason: string): Promise<string> {
  const server = await startServer(REPO, 0);
  const session = await launchHeadless({});
  try {
    await openLogin(session.page, `http://localhost:${server.port}`, reason);
    return await logIn(session.page, user);
  } finally {
    await session.close();
    await server.close();
  }
}

test("a refused login says what is wrong, without the server's text", async () => {
  assert.match(await problemOf("tester", "wrong_details"), /^The account name or the password is/);
});

test("an email address is told before the lobby is asked", async () => {
  assert.match(await problemOf("ann@example.com", "full"), /^Use your name in the game/);
});
