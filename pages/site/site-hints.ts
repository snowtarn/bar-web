// What a built page carries in its head so the browser starts work with the HTML: the site's
// configuration as a JSON data block, which the content security policy does not govern, and for
// the landing and watch pages hints for what they would otherwise find one round trip later.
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

// `crossorigin` so that the page's own fetch takes the preloaded answer.
const preload = (address: string) =>
  `<link rel="preload" as="fetch" href="${address}" crossorigin>`;

// From the page's own origin. Safari takes such an answer only without `crossorigin` and for a
// "no-cors" fetch with credentials (landing/views.mjs), and otherwise asks twice.
const preloadOwn = (address: string) => `<link rel="preload" as="fetch" href="${address}">`;

// Two preconnects because a browser keeps a connection per kind of request: one for CORS
// fetches, one for pictures. The list's head and the
// view counts are preloaded: the default order's first cards wait for both.
export function landingHints(page: string, chunks: string[], config: SiteConfig): string[] {
  const modules = chunks.map(
    (chunk) => `<link rel="modulepreload" href="${relativeUrl(page, chunk)}">`,
  );
  const views = config.usage?.views ? [preloadOwn(config.usage.views)] : [];
  if (config.data === undefined) return [...views, ...modules];
  const head = new URL(LIST_HEAD, config.data).href;
  const origin = new URL(config.data).origin;
  return [
    `<link rel="preconnect" href="${origin}" crossorigin>`,
    `<link rel="preconnect" href="${origin}">`,
    preload(head),
    ...views,
    ...modules,
  ];
}

// The watch page asks each data source in turn for a replay's details, all of them with CORS.
export function watchHints({ data, fallbackData = [] }: SiteConfig): string[] {
  const sources = data === undefined ? [] : [data, ...fallbackData];
  const origins = new Set(sources.map((source) => new URL(source).origin));
  return [...origins].map((origin) => `<link rel="preconnect" href="${origin}" crossorigin>`);
}

// Right after the title, so the browser reads them before the styles and scripts below.
export function withHead(html: string, tags: string[]): string {
  if (!html.includes("</title>")) throw new Error("a page without a title");
  return html.replace("</title>", () => `</title>\n${tags.join("\n")}`);
}
