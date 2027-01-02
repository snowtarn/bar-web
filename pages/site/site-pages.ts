// A built site's pages: scripts and styles bundled under hashed names, inline ones too. Only a
// script marked data-inline stays in the page, and the policy allows it by its hash. The pages keep their addresses,
// since share links name them.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { basename, dirname } from "node:path/posix";
import { ownKeyName } from "../../tools/replay/src/publish/key.ts";
import {
  asksWithCredentials,
  inlineScriptTag,
  inlineStyles,
  type Link,
  localLinks,
  moduleScripts,
  pageLinks,
  relinked,
  replaceTags,
  scriptTag,
  stylesheetTag,
} from "./page-html.ts";
import { relativeUrl, type SiteBundler } from "./site-bundle.ts";
import { builtPath, pageAddressOf } from "./site-layout.ts";

// The landing page's fetch-ahead list (landing/landing.mjs).
export const WATCH_CODE_GLOBAL = "globalThis.SITE_WATCH_CODE";
export const RECORDING_KEY_GLOBAL = "globalThis.SITE_RECORDING_KEY";
const STYLE_RELS = new Set(["stylesheet"]);
const ICON_RELS = new Set(["icon", "apple-touch-icon"]);

export interface BuiltPage {
  path: string; // built path
  html: string;
  code: string[]; // its scripts, their workers and its stylesheets (built paths)
}

const at = (page: string, href: string) => join(dirname(page), href).split("\\").join("/");

// Absolute, so that the page works at any depth (/replays/watch/<id>).
const linkTo = (to: string) => `/${builtPath(to)}`;

const linkFrom = (from: string, to: string) => relativeUrl(from, builtPath(to));

// A link to another page's source becomes that page's address. Links to anything else are refused.
function pageLink(page: string, link: Link): string {
  const [, path = "", rest = ""] = /^([^?#]*)(.*)$/.exec(link.href) ?? [];
  const address = pageAddressOf(at(page, path));
  if (address === null) throw new Error(`a link to no page of the site: ${link.href} in ${page}`);
  return `${address}${rest}`;
}

const inlineName = (page: string, n: number, extension = ".mjs") =>
  `${dirname(page)}/${basename(dirname(page))}-${n}${extension}`;

export class PageBuilder {
  private readonly repo: string;
  private readonly bundler: SiteBundler;

  constructor(repo: string, bundler: SiteBundler) {
    this.repo = repo;
    this.bundler = bundler;
  }

  async page(page: string, define: Record<string, string> = {}): Promise<BuiltPage> {
    const html = readFileSync(join(this.repo, page), "utf8");
    const built = builtPath(page);
    const replacements = new Map<string, string>();
    const code: string[] = [];
    let inline = 0;
    for (const script of moduleScripts(html)) {
      if (script.inline) {
        const code = script.code ?? "";
        const n = script.first ? 0 : ++inline; // the page's files are numbered without it
        const entry = { out: inlineName(page, n), code, define, plain: script.first };
        const text = await this.bundler.inlineScript(entry);
        replacements.set(script.tag, inlineScriptTag(text, script));
        continue;
      }
      const entry =
        script.src === undefined
          ? { out: inlineName(page, ++inline), code: script.code ?? "", define }
          : { out: at(page, script.src), source: at(page, script.src), define };
      const hashed = await this.bundler.script(entry);
      code.push(hashed, ...(this.bundler.started.get(entry.out) ?? []));
      replacements.set(script.tag, scriptTag(linkTo(hashed), script));
    }
    let style = 0;
    for (const inlineStyle of inlineStyles(html)) {
      const hashed = await this.bundler.styleText(
        inlineName(page, ++style, ".css"),
        inlineStyle.css,
      );
      code.push(hashed);
      replacements.set(inlineStyle.tag, stylesheetTag(linkTo(hashed)));
    }
    for (const link of localLinks(html)) {
      if (link.rel === "manifest" && !asksWithCredentials(link))
        throw new Error(`a web manifest link without crossorigin="use-credentials": ${page}`);
      const hashed = await this.linked(page, link.rel, link.href);
      if (STYLE_RELS.has(link.rel)) code.push(hashed);
      replacements.set(link.tag, relinked(link, linkTo(hashed)));
    }
    for (const link of pageLinks(html))
      replacements.set(link.tag, relinked(link, pageLink(page, link)));
    return { path: built, html: replaceTags(html, replacements), code: code.map(builtPath) };
  }

  // The web manifest keeps its name because its address is the installed app's identity. It is
  // asked for with credentials, else a login in front of the site answers with a login page on
  // another origin.
  private async linked(page: string, rel: string, href: string): Promise<string> {
    const target = at(page, href);
    if (STYLE_RELS.has(rel)) return this.bundler.style(target);
    if (ICON_RELS.has(rel)) return this.bundler.asset(target);
    if (rel === "manifest") return this.webManifest(target);
    throw new Error(`a link the build does not know: rel="${rel}" in ${page}`);
  }

  private webManifest(path: string): string {
    const manifest = JSON.parse(readFileSync(join(this.repo, path), "utf8"));
    const built = builtPath(path);
    for (const icon of manifest.icons ?? [])
      icon.src = linkFrom(built, this.bundler.asset(at(path, icon.src)));
    const [start = "", query = ""] = String(manifest.start_url).split("?");
    const page = builtPath(at(path, start)).replace(/\.html$/, "");
    manifest.start_url = `${relativeUrl(built, page)}${query ? `?${query}` : ""}`;
    manifest.scope = relativeUrl(built, page);
    this.bundler.files.set(
      path,
      new TextEncoder().encode(`${JSON.stringify(manifest, null, 2)}\n`),
    );
    return path;
  }
}

// `imports`: the chunks its scripts import statically (built paths), which a module waits for.
export function watchCodeDefine(watch: BuiltPage, imports: string[] = []): Record<string, string> {
  const code = [...new Set([...watch.code, ...imports])];
  const relative = code.map((path) => relativeUrl(watch.path, path));
  return { [WATCH_CODE_GLOBAL]: JSON.stringify(relative) };
}

// What the contribute page's recordings are a function of, as the published ones are named by it.
export function recordingKeyDefine(): Record<string, string> {
  return { [RECORDING_KEY_GLOBAL]: JSON.stringify(ownKeyName()) };
}
