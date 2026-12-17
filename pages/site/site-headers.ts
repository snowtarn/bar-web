// Reads a _headers file as Cloudflare's static assets do, so the dev server answers a built site
// with the host's headers. Every matching rule applies in order. A header set twice gets both
// values joined by ", ", and "! Name" removes what an earlier rule set.

export interface HeaderRule {
  pattern: RegExp;
  set: [string, string][];
  remove: string[];
}

export const matches = (pattern: string, path: string) => patternOf(pattern).test(path);

function patternOf(path: string): RegExp {
  const escaped = path.split("*").map((part) => part.replace(/[.+?^${}()|[\]\\]/g, "\\$&"));
  return new RegExp(`^${escaped.join(".*")}$`);
}

export function parseHeaders(text: string): HeaderRule[] {
  const rules: HeaderRule[] = [];
  for (const line of text.split("\n")) {
    if (line.trim() === "" || line.trim().startsWith("#")) continue;
    if (!/^\s/.test(line)) {
      rules.push({ pattern: patternOf(line.trim()), set: [], remove: [] });
      continue;
    }
    const rule = rules.at(-1);
    if (!rule) throw new Error(`a header before any path: ${line.trim()}`);
    const entry = line.trim();
    if (entry.startsWith("!")) rule.remove.push(entry.slice(1).trim().toLowerCase());
    else {
      const colon = entry.indexOf(":");
      if (colon < 1) throw new Error(`not a header: ${entry}`);
      rule.set.push([entry.slice(0, colon).trim().toLowerCase(), entry.slice(colon + 1).trim()]);
    }
  }
  return rules;
}

// Header names in lower case.
export function headersFor(rules: HeaderRule[], path: string): Record<string, string> {
  const headers: Record<string, string> = {};
  for (const rule of rules.filter((r) => r.pattern.test(path))) {
    for (const name of rule.remove) delete headers[name];
    for (const [name, value] of rule.set)
      headers[name] = headers[name] === undefined ? value : `${headers[name]}, ${value}`;
  }
  return headers;
}
