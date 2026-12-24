// The places a test page can run: a background window of Chrome on the host, or a headless
// Chromium, Firefox or WebKit launched on this machine.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import {
  type Browser,
  type BrowserContext,
  type BrowserType,
  type CDPSession,
  chromium,
  firefox,
  type Page,
  webkit,
} from "playwright-core";
import { HEADLESS_CHROMIUM_ARGS, hostBrowserOriginsPath } from "./config.ts";
import { cleanIfOver, recordOrigin } from "./host-profile.ts";

export interface Session {
  page: Page;
  // Not with a kept profile (a persistent context has no browser session).
  browser?: Browser;
  browserVersion: string;
  // Host only: a DevTools session on the tab.
  cdp?: CDPSession;
  // Leaves the browser as it was found: our window closed, Chrome running.
  close(): Promise<void>;
}

// The mark our tools add to the browser's user agent: the site's usage statistics count such a
// page as a test tool's (pages/usage/events.mjs, TEST_AGENT), also where navigator.webdriver is
// false (a page driven over DevTools).
export const TEST_AGENT = "bar-web-test";

const markedAgent = (userAgent: string): string =>
  userAgent.includes(TEST_AGENT) ? userAgent : `${userAgent} ${TEST_AGENT}`;

// The page's user agent with the mark, for this DevTools session's page.
async function markPage(cdp: CDPSession): Promise<void> {
  const { userAgent } = (await cdp.send("Browser.getVersion")) as { userAgent: string };
  await cdp.send("Emulation.setUserAgentOverride", { userAgent: markedAgent(userAgent) });
}

// Opens a window of our own in the background and runs in that: it is not shown in front of
// what is being used (Target.createTarget with background and newWindow: no window activation;
// a background tab would be hidden, and a hidden page draws no frames), and it is closed again
// at the end. No other tab is touched, and nothing here fronts a page.
// Callers hold the host-browser lock. Unless autoClean is false, our site data is cleared
// first when it exceeds the limit (host-profile.ts), and the origins the tab opens are recorded.
export async function connectHost(
  cdpUrl: string,
  { autoClean = true }: { autoClean?: boolean } = {},
): Promise<Session & { browser: Browser }> {
  const browser = await chromium.connectOverCDP(cdpUrl);
  const context = browser.contexts()[0];
  if (!context) {
    await browser.close();
    throw new Error("host Chrome has no default browser context");
  }
  const { page, targetId, browserCdp } = await openBackgroundWindow(browser, context);
  const cdp = await context.newCDPSession(page); // Storage commands need a page's session
  // navigator.webdriver, as in a browser Playwright launches: the site's usage statistics mark
  // such sessions as a test tool's (pages/usage/events.mjs)
  await cdp.send("Emulation.setAutomationOverride", { enabled: true });
  await markPage(cdp);
  if (autoClean) {
    const logged = await cleanIfOver(cdp, hostBrowserOriginsPath());
    if (logged) console.log(logged);
  }
  page.on("framenavigated", (frame) => {
    if (frame === page.mainFrame()) recordOrigin(hostBrowserOriginsPath(), originOf(frame.url()));
  });
  return {
    page,
    browser,
    cdp,
    browserVersion: browser.version(),
    close: () => closeHost(browser, browserCdp, targetId),
  };
}

const CLOSE_MS = 30_000;

// Closes the session. A browser that does not close is left to the end of this process, which
// ends the ones it started.
export async function closeSession(session: Session): Promise<void> {
  const closed = session.close().then(() => true);
  if (await Promise.race([closed, sleep(CLOSE_MS, false, { ref: false })])) return;
  console.error(`the browser did not close within ${CLOSE_MS / 1000} s`);
}

// The arguments of the Target.createTarget that makes our window.
export const BACKGROUND_WINDOW = { url: "about:blank", background: true, newWindow: true } as const;

async function openBackgroundWindow(browser: Browser, context: BrowserContext) {
  const browserCdp = await browser.newBrowserCDPSession();
  const created = browserCdp.send("Target.createTarget", BACKGROUND_WINDOW) as Promise<{
    targetId: string;
  }>;
  const [page, { targetId }] = await Promise.all([
    context.waitForEvent("page", async (opened) => isTarget(opened, (await created).targetId)),
    created,
  ]);
  return { page, targetId, browserCdp };
}

// Whether `page` is the window we made: other programs open tabs in the same browser meanwhile.
export async function isTarget(page: Page, targetId: string): Promise<boolean> {
  try {
    const cdp = await page.context().newCDPSession(page);
    const { targetInfo } = await cdp.send("Target.getTargetInfo");
    await cdp.detach();
    return targetInfo.targetId === targetId;
  } catch {
    return false; // closed meanwhile
  }
}

function originOf(url: string): string {
  try {
    return new URL(url).origin;
  } catch {
    return "";
  }
}

// Closes our window and disconnects (the browser keeps running, as it was found).
async function closeHost(
  browser: Browser,
  browserCdp: CDPSession,
  targetId: string,
): Promise<void> {
  try {
    await browserCdp.send("Target.closeTarget", { targetId });
  } finally {
    await browser.close(); // only disconnects from a browser we connected to over CDP
  }
}

// The engines Playwright can launch headless on this machine. Playwright's WebKit is its own
// build of the WebKit port for Linux (WPE/GTK libraries), not Safari.
export const ENGINES = ["chromium", "firefox", "webkit"] as const;
export type Engine = (typeof ENGINES)[number];

function browserType(engine: Engine): BrowserType {
  return { chromium, firefox, webkit }[engine];
}

export interface HeadlessOptions {
  engine?: Engine;
  executablePath?: string;
  args?: string[];
  ignoreDefaultArgs?: string[];
  // A user data directory kept between runs (its OPFS with it); default: a fresh one.
  profile?: string;
}

export async function launchHeadless(options: HeadlessOptions = {}): Promise<Session> {
  const { profile, engine = "chromium", ...launch } = options;
  if (engine !== "chromium") return launchOther(engine, profile, launch);
  if (profile) return launchWithProfile(profile, launch);
  const browser = await chromium.launch({ args: HEADLESS_CHROMIUM_ARGS, ...launch });
  const versionCdp = await browser.newBrowserCDPSession();
  const { userAgent } = (await versionCdp.send("Browser.getVersion")) as { userAgent: string };
  await versionCdp.detach();
  const page = await browser.newPage({ userAgent: markedAgent(userAgent) });
  return { page, browser, browserVersion: browser.version(), close: () => browser.close() };
}

// Firefox and WebKit: no Chromium flags. Always a persistent context (a scratch profile
// unless one is given): WebKit's default context is ephemeral and refuses OPFS ("The
// operation failed for an unknown transient reason"), which the replay page needs.
async function launchOther(
  engine: Exclude<Engine, "chromium">,
  profile: string | undefined,
  launch: Omit<HeadlessOptions, "profile" | "engine">,
): Promise<Session> {
  const dir = profile ?? mkdtempSync(join(tmpdir(), `bar-web-${engine}-`));
  const context = await browserType(engine).launchPersistentContext(dir, launch);
  const page = context.pages()[0] ?? (await context.newPage());
  const version = context.browser()?.version() ?? "unknown";
  return {
    page,
    browserVersion: `${engine} ${version}`,
    close: async () => {
      await context.close();
      if (!profile) rmSync(dir, { recursive: true, force: true });
    },
  };
}

async function launchWithProfile(
  profile: string,
  launch: Omit<HeadlessOptions, "profile" | "engine">,
): Promise<Session> {
  const context = await chromium.launchPersistentContext(profile, {
    args: HEADLESS_CHROMIUM_ARGS,
    ...launch,
  });
  const page = context.pages()[0] ?? (await context.newPage());
  const cdp = await context.newCDPSession(page);
  const { product } = await cdp.send("Browser.getVersion");
  await markPage(cdp); // kept attached: the override lasts as long as the session
  return { page, browserVersion: product, close: () => context.close() };
}
