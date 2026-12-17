// Chrome's Local Network Access for a site in the host's Chrome: a public https page may reach
// a loopback address (a relay or bridge on this machine, forwarded to the host's localhost)
// only once the site holds the permission, which a visitor grants in a prompt. Automated walks
// grant it to the one site through DevTools instead, for as long as the connection to the
// browser lasts (Chrome forgets a DevTools session's grants when it ends). Chrome has used several names for it;
// each is tried, and what Chrome answered is returned.
import type { Browser } from "playwright-core";

const LOCAL_NETWORK_PERMISSIONS = ["loopback-network", "local-network-access", "local-network"];

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

// Whether an address is on this machine's loopback.
export function isLoopback(address: string): boolean {
  return LOOPBACK_HOSTS.has(new URL(address).hostname);
}

// Grants `origin` every name of the permission Chrome knows; per name, true or Chrome's refusal.
export async function allowLocalNetwork(
  browser: Browser,
  origin: string,
): Promise<Record<string, true | string>> {
  const cdp = await browser.newBrowserCDPSession();
  const granted: Record<string, true | string> = {};
  for (const name of LOCAL_NETWORK_PERMISSIONS) {
    granted[name] = await cdp
      .send("Browser.setPermission", { permission: { name }, setting: "granted", origin })
      .then(
        () => true as const,
        (error: Error) => error.message.slice(0, 80),
      );
  }
  return granted; // the session stays: Chrome drops a session's permission overrides with it
}
