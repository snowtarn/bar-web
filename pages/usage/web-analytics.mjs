// Cloudflare Web Analytics' beacon, added only while usage statistics are on and the site names
// its token. It keeps no state on the device, as Cloudflare describes it.

export const BEACON = "https://static.cloudflareinsights.com/beacon.min.js";
// Where the beacon reports (POST /cdn-cgi/rum).
export const BEACON_REPORTS = "https://cloudflareinsights.com";
export const WEB_ANALYTICS_ORIGINS = [new URL(BEACON).origin, BEACON_REPORTS];

// The beacon at our address, or at the versioned one Cloudflare's own injection uses
// (beacon.min.js/v…), which comes first when the zone injects it.
export function isBeacon(url) {
  try {
    const { origin, pathname } = new URL(url);
    const path = new URL(BEACON).pathname;
    return (
      origin === new URL(BEACON).origin && (pathname === path || pathname.startsWith(`${path}/`))
    );
  } catch {
    return false;
  }
}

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
