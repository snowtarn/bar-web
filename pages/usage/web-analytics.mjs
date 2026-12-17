// Cloudflare Web Analytics' beacon, added only while usage statistics are on and the site names
// its token. It keeps no state on the device, as Cloudflare describes it.

export const BEACON = "https://static.cloudflareinsights.com/beacon.min.js";
// Where the beacon reports (POST /cdn-cgi/rum).
export const BEACON_REPORTS = "https://cloudflareinsights.com";
export const WEB_ANALYTICS_ORIGINS = [new URL(BEACON).origin, BEACON_REPORTS];

export function loadWebAnalytics(document, token) {
  const existing = document.querySelector?.("script[data-cf-beacon]");
  if (existing) return existing;
  const script = document.createElement("script");
  script.defer = true;
  script.src = BEACON;
  script.setAttribute("data-cf-beacon", JSON.stringify({ token, spa: false }));
  document.head.append(script);
  return script;
}
