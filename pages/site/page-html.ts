// What a site page's HTML loads, and the page with those references replaced. The pages are our
// own and written plainly, so patterns over the tags suffice. Anything unexpected is refused.

import { createHash } from "node:crypto";

export interface ModuleScript {
  tag: string; // the whole <script ...>...</script> as written
  src?: string;
  code?: string; // the inline script's text, when there is no src
  async: boolean;
  renderBlocking: boolean; // blocking="render": the page is not drawn before it has run
  inline: boolean; // data-inline: the built page carries it, for a script that must run at once
}

export interface InlineStyle {
  tag: string; // the whole <style>...</style> as written
  css: string;
}

export interface Link {
  tag: string;
  rel: string;
  href: string;
}

const SCRIPT = /<script\b([^>]*)>([\s\S]*?)<\/script>/g;
const LINK = /<link\b([^>]*)>/g;
const ANCHOR = /<a\b([^>]*)>/g;
const STYLE = /<style\b([^>]*)>([\s\S]*?)<\/style>/g;

function attribute(attributes: string, name: string): string | undefined {
  return new RegExp(`\\b${name}="([^"]*)"`).exec(attributes)?.[1];
}

const hasFlag = (attributes: string, name: string) =>
  new RegExp(`(^|\\s)${name}(\\s|=|$)`).test(attributes);

// A block of data (the built pages' configuration, site-hints.ts): no script, so nothing loads.
const isData = (attributes: string) => attribute(attributes, "type") === "application/json";

// A classic script would not be bundled, so it is refused.
export function moduleScripts(html: string): ModuleScript[] {
  const scripts = [...html.matchAll(SCRIPT)].filter(([, attributes = ""]) => !isData(attributes));
  return scripts.map(([tag, attributes = "", body = ""]) => {
    if (attribute(attributes, "type") !== "module") throw new Error(`not a module script: ${tag}`);
    const src = attribute(attributes, "src");
    const flags = {
      async: hasFlag(attributes, "async"),
      renderBlocking: attribute(attributes, "blocking") === "render",
      inline: hasFlag(attributes, "data-inline"),
    };
    return src === undefined ? { tag, code: body, ...flags } : { tag, src, ...flags };
  });
}

// A style element with attributes (a media query) is refused.
export function inlineStyles(html: string): InlineStyle[] {
  return [...html.matchAll(STYLE)].map(([tag, attributes = "", css = ""]) => {
    if (attributes.trim() !== "") throw new Error(`a style element with attributes: ${tag}`);
    return { tag, css };
  });
}

export function stylesheetTag(href: string): string {
  return `<link rel="stylesheet" href="${href}">`;
}

// Links to the site's own files. A preload with as="fetch" is an answer of the site's Worker or
// the data host (site-hints.ts), no file.
export function localLinks(html: string): Link[] {
  return [...html.matchAll(LINK)]
    .filter(([, attributes = ""]) => attribute(attributes, "as") !== "fetch")
    .map(([tag, attributes = ""]) => ({
      tag,
      rel: attribute(attributes, "rel") ?? "",
      href: attribute(attributes, "href") ?? "",
    }))
    .filter((link) => link.href !== "" && !/^([a-z][a-z0-9+.-]*:|\/\/)/i.test(link.href));
}

export function pageLinks(html: string): Link[] {
  return [...html.matchAll(ANCHOR)]
    .map(([tag, attributes = ""]) => ({ tag, rel: "", href: attribute(attributes, "href") ?? "" }))
    .filter((link) => !/^(#|$|[a-z][a-z0-9+.-]*:|\/\/)/i.test(link.href));
}

// A web manifest is asked for without credentials unless its link says so.
export function asksWithCredentials(link: Link): boolean {
  return /\bcrossorigin="use-credentials"/.test(link.tag);
}

export function scriptTag(
  src: string,
  { async = false, renderBlocking = false }: { async?: boolean; renderBlocking?: boolean } = {},
): string {
  const flags = `${async ? " async" : ""}${renderBlocking ? ' blocking="render"' : ""}`;
  return `<script type="module"${flags} src="${src}"></script>`;
}

export function inlineScriptTag(code: string, { async = false }: { async?: boolean } = {}): string {
  if (/<\/script|<!--/i.test(code)) throw new Error("a script that would end its own tag");
  return `<script type="module"${async ? " async" : ""}>${code}</script>`;
}

// What the content security policy names a page's inline scripts by.
export function inlineScriptHashes(html: string): string[] {
  const codes = moduleScripts(html).flatMap(({ code }) => (code === undefined ? [] : [code]));
  return codes.map((code) => `'sha256-${createHash("sha256").update(code).digest("base64")}'`);
}

export function replaceTags(html: string, replacements: Map<string, string>): string {
  let out = html;
  for (const [tag, replacement] of replacements) {
    if (!out.includes(tag)) throw new Error(`not in the page: ${tag}`);
    out = out.replace(tag, () => replacement);
  }
  return out;
}

export function relinked(link: Link, href: string): string {
  return link.tag.replace(`href="${link.href}"`, `href="${href}"`);
}
