// Which origins a page may reach (its own and its data's), and headers for its own.

// A request to an origin not named, as a problem; data: and blob: addresses are local.
export function elsewhere(url: string, origins: string[]): string | null {
  const { protocol, origin } = new URL(url);
  if (protocol === "data:" || protocol === "blob:") return null;
  return origins.includes(origin) ? null : `request to another origin: ${url}`;
}

// Headers given as a JSON object of strings, or null when none are given.
export function extraHeaders(json: string | undefined): Record<string, string> | null {
  if (!json) return null;
  const parsed: unknown = JSON.parse(json);
  const entries = parsed && typeof parsed === "object" ? Object.entries(parsed) : [];
  if (entries.length === 0 || !entries.every(([, v]) => typeof v === "string"))
    throw new Error("the headers are a JSON object of strings");
  return Object.fromEntries(entries) as Record<string, string>;
}

// A request to an address that holds one of the forbidden parts, as a problem (a page that must
// not touch a given engine package).
export function forbiddenRequest(url: string, forbidden: string[]): string | null {
  const part = forbidden.find((p) => url.includes(p));
  return part ? `request for ${part}, which this page must not touch: ${url}` : null;
}
