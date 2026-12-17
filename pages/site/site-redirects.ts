// Reads a _redirects file as Cloudflare's static assets do, so the dev server answers a built
// site's redirects as its host does. The first matching line counts. Code 200 is a rewrite.

export interface RedirectRule {
  source: string;
  destination: string;
  status: number;
}

export function parseRedirects(text: string): RedirectRule[] {
  const rules: RedirectRule[] = [];
  for (const line of text.split("\n")) {
    const words = line.trim().split(/\s+/);
    if (words[0] === "" || words[0]?.startsWith("#")) continue;
    const [source, destination, status = "302"] = words;
    if (!source || !destination) throw new Error(`not a redirect: ${line.trim()}`);
    rules.push({ source, destination, status: Number(status) });
  }
  return rules;
}

function matches(source: string, path: string): boolean {
  return source.endsWith("*") ? path.startsWith(source.slice(0, -1)) : path === source;
}

// The query goes along to a destination that has none, as the host's asset code does (Wrangler).
export function redirectFor(
  rules: RedirectRule[],
  path: string,
  search: string,
): { location: string; status: number } | null {
  const rule = rules.find((r) => matches(r.source, path));
  if (!rule) return null;
  const location = rule.destination.includes("?") ? rule.destination : rule.destination + search;
  return { location, status: rule.status };
}
