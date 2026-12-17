import assert from "node:assert/strict";
import { test } from "node:test";
import { checkedSiteConfig } from "../shared/site-config.mjs";
import { headersFile } from "./build-site.ts";
import { headersFor, parseHeaders } from "./site-headers.ts";
import { checkedOrigin, robotsTxt, sitemapXml, withCanonical } from "./site-indexing.ts";

const ORIGIN = "https://site.example";
const SITE = checkedSiteConfig({ data: "https://data.example/", home: "/replays" });
const robotsAt = (path: string, indexable: boolean) =>
  headersFor(parseHeaders(headersFile(["code/a-ABCDEFGH.mjs"], SITE, indexable)), path)[
    "x-robots-tag"
  ];

test("a site not built to be indexed says noindex on every response", () => {
  for (const path of ["/replays", "/replays/watch", "/site.json", "/code/a-ABCDEFGH.mjs"])
    assert.equal(robotsAt(path, false), "noindex, nofollow", path);
});

test("an indexable site says nothing against indexing, and keeps its other headers", () => {
  assert.equal(robotsAt("/replays", true), undefined);
  const headers = headersFor(parseHeaders(headersFile([], SITE, true)), "/replays");
  assert.equal(headers["x-content-type-options"], "nosniff");
  assert.equal(headers["cache-control"], "no-cache");
  assert.match(headers["content-security-policy"] ?? "", /^default-src 'none'/);
});

test("robots.txt disallows everything, or allows crawling and names the sitemap", () => {
  assert.equal(robotsTxt(), "User-agent: *\nDisallow: /\n");
  assert.equal(
    robotsTxt(ORIGIN),
    `User-agent: *\nDisallow: /room\nAllow: /\n\nSitemap: ${ORIGIN}/sitemap.xml\n`,
  );
});

test("the sitemap lists the landing page only", () => {
  const urls = [...sitemapXml(ORIGIN).matchAll(/<loc>(.*?)<\/loc>/g)].map((m) => m[1]);
  assert.deepEqual(urls, [`${ORIGIN}/replays`]);
});

test("the canonical link follows the title", () => {
  const html = withCanonical("<title>T</title><p>x", ORIGIN);
  assert.equal(html, `<title>T</title>\n<link rel="canonical" href="${ORIGIN}/replays"><p>x`);
  assert.throws(() => withCanonical("<p>x", ORIGIN), /title/);
});

test("the public origin is https with no path", () => {
  assert.equal(checkedOrigin(ORIGIN), ORIGIN);
  for (const bad of ["http://site.example", `${ORIGIN}/`, `${ORIGIN}/replays`, "site.example"])
    assert.throws(() => checkedOrigin(bad), /--indexable/, bad);
});
