// The page's web manifest, asked for as the browser asks for it when it offers to install
// the page (headless Chromium does not ask by itself): a page that links one must get it.
// The request goes with the link's credentials mode, so behind a login a link without
// crossorigin="use-credentials" is sent to the login page (and the policy blocks that).
import type { Page } from "playwright-core";

interface AppManifest {
  url: string;
  errors: { message: string }[];
  data?: string;
}

// Why the manifest the page links did not load, or null (also when it links none).
export function manifestProblem(linked: boolean, manifest: AppManifest): string | null {
  if (!linked) return null;
  if (manifest.errors.length > 0)
    return `web manifest ${manifest.url}: ${manifest.errors.map((e) => e.message).join("; ")}`;
  if (!manifest.data) return `web manifest ${manifest.url || "(none)"} did not load`;
  return null;
}

// The page's manifest problem, asked of the browser now.
export async function checkManifest(page: Page): Promise<string | null> {
  const linked = await page.evaluate(() => document.querySelector('link[rel="manifest"]') !== null);
  const cdp = await page.context().newCDPSession(page);
  try {
    return manifestProblem(linked, (await cdp.send("Page.getAppManifest")) as AppManifest);
  } finally {
    await cdp.detach();
  }
}
