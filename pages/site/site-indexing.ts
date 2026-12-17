// Whether search engines may index a built site (build-site.ts --indexable ORIGIN). Without its
// public origin a site says noindex everywhere. Cloudflare prepends its managed robots.txt
// (the zone's content signals) to whichever file the site serves.
import { SITE_PAGES, START_PAGE } from "./site-layout.ts";

export const NOINDEX = "noindex, nofollow";
const SITEMAP = "/sitemap.xml";

export function checkedOrigin(origin: string): string {
  const url = URL.canParse(origin) ? new URL(origin) : null;
  if (url?.protocol !== "https:" || url.origin !== origin)
    throw new Error(
      `--indexable needs an https origin with no path, such as https://example.org: ${origin}`,
    );
  return origin;
}

// A crawler never opens a room: /room makes one, and /room/<id> is someone's.
export function robotsTxt(origin?: string): string {
  if (origin === undefined) return "User-agent: *\nDisallow: /\n";
  return `User-agent: *\nDisallow: ${SITE_PAGES.room.address}\nAllow: /\n\nSitemap: ${origin}${SITEMAP}\n`;
}

// Only the landing page: the watch and engine pages take a replay by its address.
export function sitemapXml(origin: string): string {
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    `  <url><loc>${origin}${SITE_PAGES.landing.address}</loc></url>`,
    "</urlset>",
    "",
  ].join("\n");
}

export function withCanonical(html: string, origin: string): string {
  const link = `<link rel="canonical" href="${origin}${START_PAGE}">`;
  if (!html.includes("</title>")) throw new Error("a page without a title");
  return html.replace("</title>", `</title>\n${link}`);
}
