import assert from "node:assert/strict";
import { test } from "node:test";
import { cardAddress, DEFAULT_DESCRIPTION, pagePreview, previewTags } from "./link-preview.ts";

const page = (head: string) => `<!doctype html>\n<meta charset="utf-8">\n${head}\n<body>`;
const content = (tags: string[], name: string) =>
  tags.find((t) => t.includes(`"${name}"`))?.match(/content="([^"]*)"/)?.[1];

test("a page's preview is its title and description", () => {
  const html = page('<title>Play | BAR</title>\n<meta name="description" content="Play it.">');
  assert.deepEqual(pagePreview(html), { title: "Play | BAR", description: "Play it." });
});

test("a page without a description gets the site's", () => {
  assert.equal(pagePreview(page("<title>Lobby</title>")).description, DEFAULT_DESCRIPTION);
});

test("a page without a title is refused", () => {
  assert.throws(() => pagePreview(page("")), /without a title/);
});

test("the tags carry the texts and the card as a large picture", () => {
  const tags = previewTags({ title: "T", description: "D" }, "https://x.example/c.jpg");
  assert.equal(content(tags, "og:title"), "T");
  assert.equal(content(tags, "og:description"), "D");
  assert.equal(content(tags, "og:image"), "https://x.example/c.jpg");
  assert.equal(content(tags, "twitter:image"), "https://x.example/c.jpg");
  assert.equal(content(tags, "twitter:card"), "summary_large_image");
});

test("a quote in a text cannot end its attribute", () => {
  const tags = previewTags({ title: 'say "hi"', description: "D" }, "https://x.example/c.jpg");
  assert.equal(content(tags, "og:title"), "say &quot;hi&quot;");
});

test("the card's address is its path under the origin", () => {
  assert.equal(
    cardAddress("https://x.example", "code/ui/card-ab.jpg"),
    "https://x.example/code/ui/card-ab.jpg",
  );
});
