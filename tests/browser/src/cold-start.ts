// A first visit in a browser that has been on the site before (Chrome on the host, whose
// profile is kept): the site's origin loses what it stored (the game files in OPFS among
// them) and the browser its HTTP cache, so that everything is downloaded again.
import type { Page } from "playwright-core";

export async function coldStart(page: Page, origin: string): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Storage.clearDataForOrigin", { origin, storageTypes: "all" });
  await cdp.send("Network.clearBrowserCache");
  await cdp.detach();
}
