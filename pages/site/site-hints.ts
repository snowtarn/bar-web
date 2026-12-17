// What a built page carries in its head so the browser starts work with the HTML: the site's
// configuration as a JSON data block, which the content security policy does not govern, and for
// the landing page hints for what it would otherwise find one round trip later.
import { dirname, resolve } from "node:path/posix";
import { INLINE_CONFIG_ID, type SiteConfig } from "../shared/site-config.mjs";
import { relativeUrl } from "./site-bundle.ts";

// As the landing page asks for it by default (shared/page-addresses.mjs pagesOf).
export const LIST_HEAD = "replays/list.json";

// A static import in minified code: `from"./a.mjs"` or `import"./a.mjs"`. Dynamic imports are
// not preloaded.
const STATIC_IMPORT = /(?:\bfrom|\bimport)\s*(["'])(\.{1,2}\/[^"']+\.m?js)\1/g;

export function staticImports(files: Map<string, Uint8Array>, entry: string): string[] {
  const found = new Set<string>();
  const visit = (path: string) => {
    const bytes = files.get(path);
    if (bytes === undefined) return;
    const code = new TextDecoder().decode(bytes);
    for (const match of code.matchAll(STATIC_IMPORT)) {
      const target = resolve("/", dirname(path), match[2] as string).slice(1);
      if (target === entry || found.has(target) || !files.has(target)) continue;
      found.add(target);
      visit(target);
    }
  };
  visit(entry);
  return [...found];
}

// "<" is escaped so that nothing in a value can end the block.
export function configBlock(config: string): string {
  const json = JSON.stringify(JSON.parse(config)).replaceAll("<", "\\u003c");
  return `<script type="application/json" id="${INLINE_CONFIG_ID}">${json}</script>`;
}

// Two preconnects because a browser keeps a connection per kind of request: one for CORS
// fetches, one for pictures. The list's head is preloaded with CORS as the page fetches it.
export function landingHints(page: string, chunks: string[], config: SiteConfig): string[] {
  const modules = chunks.map(
    (chunk) => `<link rel="modulepreload" href="${relativeUrl(page, chunk)}">`,
  );
  if (config.data === undefined) return modules;
  const head = new URL(LIST_HEAD, config.data).href;
  const origin = new URL(config.data).origin;
  return [
    `<link rel="preconnect" href="${origin}" crossorigin>`,
    `<link rel="preconnect" href="${origin}">`,
    `<link rel="preload" as="fetch" href="${head}" crossorigin>`,
    ...modules,
  ];
}

// Right after the title, so the browser reads them before the styles and scripts below.
export function withHead(html: string, tags: string[]): string {
  if (!html.includes("</title>")) throw new Error("a page without a title");
  return html.replace("</title>", () => `</title>\n${tags.join("\n")}`);
}
