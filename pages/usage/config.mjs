// Whether usage statistics are on for this page load, and where they go: site.json's
// {"usage": {"events": URL, "webAnalytics": TOKEN}}, either alone, off when switched off in the
// settings. Do Not Track and Global Privacy Control do not turn them off (docs/telemetry.md).

export const SETTING = "usage"; // the settings' choice on this device: "on", "off"

// {events, webAnalytics}, either may be null but not both, or null for statistics off.
export function usageConfig(site, origin) {
  const { events, webAnalytics } = site?.usage ?? {};
  if (events === undefined && webAnalytics === undefined) return null;
  return {
    events: events === undefined ? null : new URL(events, origin).href,
    webAnalytics: webAnalytics ?? null,
  };
}

export function switchedOff(remembered) {
  return remembered === "off";
}

// For this page load only, never stored on the device.
export function sessionId(crypto = globalThis.crypto) {
  return [...crypto.getRandomValues(new Uint8Array(8))]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}
