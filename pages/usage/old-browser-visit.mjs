// The one event of a visit by a browser too old for the pages' bundles, where the reporter cannot
// run (docs/telemetry.md). Sent at once, without retries. Bundled into ui/old-browser.mjs, which
// is built for old browsers: only library functions of 2017 here and in what it imports.

import { stored } from "../shared/settings-store.mjs";
import { SETTING, sessionId, switchedOff, usageConfig } from "./config.mjs";
import { browserMajor, drivenByTool } from "./events.mjs";
import { logRecord, logsRequest } from "./otlp.mjs";

const CONFIG_BLOCK = "site-config"; // site-config.mjs INLINE_CONFIG_ID

// The configuration a built page carries, or null.
function siteOf(document) {
  try {
    return JSON.parse(document.getElementById(CONFIG_BLOCK).textContent);
  } catch {
    return null;
  }
}

function pageOf(site, path) {
  if (path === "/" || path === site.home) return "landing";
  const watch = site.pages?.watch;
  return watch !== undefined && path.indexOf(watch) === 0 ? "watch" : "engine";
}

export function visitRequest(site, { location, navigator, crypto }, now) {
  const { userAgent } = navigator;
  const context = {
    page: pageOf(site, location.pathname),
    release: site.release,
    automated: drivenByTool(navigator) || undefined,
  };
  const event = { name: "old_browser", browser_major: browserMajor(userAgent) };
  return logsRequest(sessionId(crypto), context, [logRecord(event, now)], { seq: 0 });
}

// Nothing when the site has no statistics or they are switched off.
export function tellOldBrowser(window, storage, now = Date.now()) {
  const site = siteOf(window.document);
  const events = usageConfig(site, window.location.origin)?.events;
  if (!events || switchedOff(stored(SETTING, storage))) return;
  const sent = window.fetch(events, {
    method: "POST",
    body: JSON.stringify(visitRequest(site, window, now)),
    headers: { "content-type": "application/json" },
    keepalive: true,
    credentials: "same-origin",
  });
  sent.catch(() => {}); // statistics never disturb the page
}
