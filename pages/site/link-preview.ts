// The tags a link preview is made from (Open Graph and Twitter card), for a site with a public
// origin. Discord, Slack, X and iMessage read the page's HTML and run no script. A page's preview
// is its own title and description over the site's card, a picture the build carries (LINK_CARD).
// The watch page is left out: the site's Worker gives each replay its own tags.

export const SITE_NAME = "BAR web";
export const CARD_SIZE = { width: 1200, height: 630 };
export const DEFAULT_DESCRIPTION =
  "Watch recorded games, play a skirmish against AI or a multiplayer game with friends. No install, any device.";

export interface PagePreview {
  title: string;
  description: string;
}

const TITLE = /<title>([^<]*)<\/title>/;
const DESCRIPTION = /<meta name="description" content="([^"]*)">/;

// The texts are taken as written in the page, so they are already escaped for HTML but for `"`.
export function pagePreview(html: string): PagePreview {
  const title = TITLE.exec(html)?.[1];
  if (title === undefined) throw new Error("a page without a title");
  return { title, description: DESCRIPTION.exec(html)?.[1] ?? DEFAULT_DESCRIPTION };
}

const tag = (attribute: string, name: string, content: string | number) =>
  `<meta ${attribute}="${name}" content="${String(content).replaceAll('"', "&quot;")}">`;

export function previewTags({ title, description }: PagePreview, image: string): string[] {
  return [
    tag("property", "og:type", "website"),
    tag("property", "og:site_name", SITE_NAME),
    tag("property", "og:title", title),
    tag("property", "og:description", description),
    tag("property", "og:image", image),
    tag("property", "og:image:width", CARD_SIZE.width),
    tag("property", "og:image:height", CARD_SIZE.height),
    tag("name", "twitter:card", "summary_large_image"),
    tag("name", "twitter:image", image),
  ];
}

// The card's address: the build's path for it under the site's origin.
export const cardAddress = (origin: string, card: string) => new URL(card, `${origin}/`).href;
