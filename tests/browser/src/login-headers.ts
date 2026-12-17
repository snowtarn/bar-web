// A host's login for automated checks (CHECK_SITE_HEADERS: Access's service token headers)
// on every request to the page's own origin, and to no other. Playwright's routes do not
// reach the requests of a worker's own workers (the engine's threads, started by the
// simulation worker), and Access gives a service token no cookie, so the headers are
// added by the browser itself: DevTools' Fetch interception on the browser's own session,
// which sees every target's requests. Requests to the data origin stay a visitor's (extra
// headers there would make them CORS preflights the bucket refuses).
import type { Browser } from "playwright-core";

interface HeaderEntry {
  name: string;
  value: string;
}

// The request's headers with the login's, as DevTools' Fetch.continueRequest takes them.
export function withLogin(
  headers: Record<string, string>,
  login: Record<string, string>,
): HeaderEntry[] {
  return Object.entries({ ...headers, ...login }).map(([name, value]) => ({ name, value }));
}

interface Paused {
  requestId: string;
  request: { headers: Record<string, string> };
}

// Adds `login` to every request to `origin` from any page or worker of `browser`.
export async function sendLogin(browser: Browser, origin: string, login: Record<string, string>) {
  const cdp = await browser.newBrowserCDPSession();
  cdp.on("Fetch.requestPaused", (event: Paused) => {
    const headers = withLogin(event.request.headers, login);
    void cdp.send("Fetch.continueRequest", { requestId: event.requestId, headers }).catch(() => {});
  });
  await cdp.send("Fetch.enable", {
    patterns: [{ urlPattern: `${origin}/*`, requestStage: "Request" }],
  });
}
